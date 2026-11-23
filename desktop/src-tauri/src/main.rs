#![cfg_attr(all(not(debug_assertions), target_os = "windows"), windows_subsystem = "windows")]
mod config;
mod job;
mod origin;
mod status;

use status::{parse_status, Status};
use std::io::{BufRead, BufReader};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::webview::NewWindowResponse;
use tauri::{Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const STOP_WAIT: Duration = Duration::from_secs(30);

/// Keadaan peluncur yang dipakai saat jendela ditutup.
struct Launcher {
    child: Child,
    stdin: Option<ChildStdin>,
    job: job::Job,
    stop_file: PathBuf,
}

#[derive(Default, Clone)]
struct Ui {
    text: String,
    is_error: bool,
    detail: String,
    can_choose: bool,
    /// Splash menawarkan salin data lama (tombol Salin data / Mulai kosong).
    offer: bool,
}

struct Shared {
    launcher: Mutex<Option<Launcher>>,
    closing: AtomicBool,
    ui: Mutex<Ui>,
    local_url: Mutex<Option<tauri::Url>>,
    /// Origin yang sah untuk izin WebView2 dan navigasi (`origin::local_origin(port)` + origin `ready`).
    allowed: Arc<RwLock<Vec<String>>>,
    backend: Mutex<Option<PathBuf>>,
    /// Folder yang berisi log launcher dan file stop: `-DataDir` (bundel) atau `backend/data` (repo).
    data_dir: Mutex<Option<PathBuf>>,
    cfg_path: Mutex<Option<PathBuf>>,
    /// Naik tiap (re)start; pembaca stdout lama mengabaikan kejadian bila generasinya sudah lewat.
    generation: AtomicU64,
    /// Tawaran salin data lama (T15-2): (sumber backend lama, folder backend bundel, folder data baru).
    pending_import: Mutex<Option<(PathBuf, PathBuf, PathBuf)>>,
}

/// Halaman lokal aplikasi disajikan Tauri di host `tauri.localhost` (Windows).
fn is_local(u: &tauri::Url) -> bool {
    u.host_str() == Some(origin::LOCAL_HOST)
}

fn js_str(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into())
}

fn ui_script(ui: &Ui) -> String {
    format!(
        "window.__setStatus&&window.__setStatus({},{},{},{},{})",
        js_str(&ui.text),
        ui.is_error,
        js_str(&ui.detail),
        ui.can_choose,
        ui.offer
    )
}

fn err_ui(text: impl Into<String>, can_choose: bool) -> Ui {
    Ui { text: text.into(), is_error: true, detail: String::new(), can_choose, offer: false }
}

/// Tampilkan teks di halaman lokal. Bila jendela sedang di halaman remote, kembali ke halaman lokal dulu;
/// `on_page_load` mengisi ulang status setelah halaman lokal selesai dimuat.
fn show(app: &tauri::AppHandle, sh: &Arc<Shared>, text: &str, is_error: bool, detail: &str) {
    show_ui(app, sh, Ui { text: text.into(), is_error, detail: detail.into(), can_choose: false, offer: false });
}

fn show_ui(app: &tauri::AppHandle, sh: &Arc<Shared>, ui: Ui) {
    *sh.ui.lock().unwrap() = ui.clone();
    if let Some(w) = app.get_webview_window("main") {
        let local = sh.local_url.lock().unwrap().clone();
        let on_local = match w.url() {
            Ok(cur) => is_local(&cur),
            _ => true,
        };
        if on_local {
            let _ = w.eval(ui_script(&ui));
        } else if let Some(l) = local {
            let _ = w.navigate(l);
        }
    }
}

/// Log launcher ditulis `Tee-Object` Windows PowerShell 5.1: UTF-16LE ber-BOM; selain itu anggap UTF-8.
fn decode_log(b: &[u8]) -> String {
    if b.starts_with(&[0xFF, 0xFE]) {
        let u: Vec<u16> = b[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        String::from_utf16_lossy(&u)
    } else {
        String::from_utf8_lossy(b).into_owned()
    }
}

fn log_tail(data: &std::path::Path, port: u16, n: usize) -> String {
    let p = data.join(format!("launcher-server-{port}.log"));
    match std::fs::read(&p).map(|b| decode_log(&b)) {
        Ok(t) => {
            let lines: Vec<&str> = t.lines().collect();
            lines[lines.len().saturating_sub(n)..].join("\n")
        }
        Err(_) => "(log server belum ada)".into(),
    }
}

fn start(app: tauri::AppHandle, sh: Arc<Shared>) {
    let my_gen = sh.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let env_cfg = std::env::var("FORGE_DESKTOP_CONFIG").ok().or_else(|| std::env::var("TRADEDESK_DESKTOP_CONFIG").ok());
    let appdata = std::env::var("APPDATA").ok();
    let cfg_path = config::config_path(env_cfg.clone(), appdata.clone());
    // T16-1: desktop.json lama (%APPDATA%\TradeDesk) disalin ke Forge sekali; hanya untuk lokasi bawaan.
    if let (None, Some(p), Some(a)) = (env_cfg.as_ref().filter(|e| !e.is_empty()), cfg_path.as_deref(), appdata.as_deref()) {
        config::migrate_legacy_config(p, a);
    }
    *sh.cfg_path.lock().unwrap() = cfg_path.clone();
    let cfg = match config::load(cfg_path.as_deref()) {
        Ok(c) => c,
        Err(e) => return show(&app, &sh, &e, true, ""),
    };
    let port = cfg.port();
    *sh.allowed.write().unwrap() = vec![origin::local_origin(port)];
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf()));
    let resource_dir = app.path().resource_dir().ok().map(|p| config::strip_verbatim(&p));
    let (backend, mode) = match config::resolve_backend(&cfg, resource_dir.as_deref(), exe_dir.as_deref()) {
        Ok(b) => b,
        Err(e) => return show_ui(&app, &sh, err_ui(e, true)),
    };
    // Mode bundel: data di `<folder desktop.json>/data` dan dioper lewat -DataDir. Mode repo: perilaku lama (backend/data).
    let data_dir = match mode {
        config::Mode::Bundle => match config::data_dir(cfg_path.as_deref()) {
            Some(d) => d,
            None => return show(&app, &sh, "lokasi folder data tidak diketahui (APPDATA kosong)", true, ""),
        },
        config::Mode::Repo => backend.join("data"),
    };
    let data_line = format!("Data: {}", data_dir.display());
    // T15-2: data baru belum ada + data repo lama ada -> tanya dulu di splash (salin, bukan pindah).
    if mode == config::Mode::Bundle {
        if let config::ImportDecision::Offer(src) = config::import_decision(&data_dir, &cfg, config::legacy_appdata_data(appdata.as_deref())) {
            *sh.pending_import.lock().unwrap() = Some((src.clone(), backend.clone(), data_dir.clone()));
            let text = format!("Data lama ditemukan di:\n{}\n\nSalin ke folder data aplikasi? Folder lama tidak diubah.", src.display());
            return show_ui(&app, &sh, Ui { text, is_error: false, detail: data_line, can_choose: false, offer: true });
        }
    }
    *sh.backend.lock().unwrap() = Some(backend.clone());
    *sh.data_dir.lock().unwrap() = Some(data_dir.clone());
    let job = match job::Job::new_kill_on_close() {
        Ok(j) => j,
        Err(e) => return show(&app, &sh, &e, true, ""),
    };
    let script = backend.join(config::LAUNCHER);
    // Spawn lalu langsung assign ke job (bukan CREATE_SUSPENDED): std::process tidak memberi handle thread
    // untuk melanjutkan proses. PowerShell butuh waktu start jauh lebih lama daripada assign (milidetik) dan
    // server/worker baru dinyalakan beberapa detik kemudian, jadi semua keturunan mewarisi job.
    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]).arg(&script).args(["-Headless", "-Port", &port.to_string()]);
    if mode == config::Mode::Bundle {
        cmd.arg("-DataDir").arg(&data_dir);
    }
    // T16-2: server membaca/menulis Mode hemat di desktop.json yang sama; Mode hemat = jeda harga 250 ms.
    if let Some(p) = cfg_path.as_deref() {
        cmd.env("FORGE_DESKTOP_JSON", p);
    }
    if cfg.eco() {
        cmd.env("FORGE_ECO", "1").env("FORGE_POLL_MS", "250");
    } else {
        cmd.env_remove("FORGE_ECO");
    }
    let mut child = match cmd
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(c) => c,
        Err(e) => return show(&app, &sh, &format!("gagal menjalankan launcher: {e}"), true, ""),
    };
    if let Err(e) = job.assign(&child) {
        let _ = child.kill();
        return show(&app, &sh, &e, true, "");
    }
    let stdout = child.stdout.take().unwrap();
    let stdin = child.stdin.take();
    let stop_file = data_dir.join(format!("desktop-stop-{port}"));
    *sh.launcher.lock().unwrap() = Some(Launcher { child, stdin, job, stop_file });
    show(&app, &sh, "Menyalakan Forge…", false, &data_line);

    std::thread::spawn(move || {
        let mut ready = false;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if sh.generation.load(Ordering::SeqCst) != my_gen {
                return; // launcher lama (setelah "Coba lagi"): abaikan
            }
            match parse_status(&line) {
                Some(Status::Starting(mode)) => show(&app, &sh, &format!("Menyalakan Forge (mode {mode})…"), false, &data_line),
                Some(Status::Ready(url)) => {
                    // Hanya origin sah (127.0.0.1:port config, atau https Tailscale) yang dibuka dan diberi izin.
                    match origin::ready_origin(&url, port) {
                        Some(o) => {
                            ready = true;
                            {
                                let mut a = sh.allowed.write().unwrap();
                                if !a.contains(&o) {
                                    a.push(o);
                                }
                            }
                            if let (Some(w), Ok(u)) = (app.get_webview_window("main"), url.parse::<tauri::Url>()) {
                                let _ = w.navigate(u);
                            }
                        }
                        None => show(&app, &sh, &format!("Alamat server tidak diizinkan: {url}"), true, ""),
                    }
                }
                Some(Status::Error(msg)) => {
                    let msg = if msg.is_empty() { "galat tidak diketahui".to_string() } else { msg };
                    show(&app, &sh, &format!("Galat: {msg}"), true, &log_tail(&data_dir, port, 20));
                }
                _ => {}
            }
        }
        // stdout tertutup = launcher berhenti. Bila bukan karena jendela ditutup, beri tahu pengguna.
        if sh.generation.load(Ordering::SeqCst) == my_gen && !sh.closing.load(Ordering::SeqCst) && !sh.ui.lock().unwrap().is_error {
            let msg = if ready { "Server Forge berhenti. Klik Coba lagi, atau tutup jendela lalu buka lagi." } else { "Launcher berhenti sebelum server siap." };
            show(&app, &sh, msg, true, &log_tail(&data_dir, port, 20));
        }
    });
}

/// Hentikan launcher saat ini: file stop + stdin ditutup, tunggu maks 30 dtk, lalu tutup job (membunuh sisa).
fn stop_launcher(sh: &Arc<Shared>) {
    let l = sh.launcher.lock().unwrap().take();
    if let Some(mut l) = l {
        if let Some(dir) = l.stop_file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(&l.stop_file, b"stop");
        drop(l.stdin.take()); // stdin ditutup = sinyal stop kedua
        let t0 = Instant::now();
        loop {
            match l.child.try_wait() {
                Ok(Some(_)) | Err(_) => break,
                Ok(None) if t0.elapsed() >= STOP_WAIT => break,
                Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            }
        }
        let _ = std::fs::remove_file(&l.stop_file);
        drop(l.job); // belum keluar dalam 30 dtk: job membunuh sisanya
    }
}

fn shutdown(app: tauri::AppHandle, sh: Arc<Shared>) {
    if sh.closing.swap(true, Ordering::SeqCst) {
        return;
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    std::thread::spawn(move || {
        stop_launcher(&sh);
        app.exit(0);
    });
}

/// "Coba lagi": tutup launcher/job lama, lalu jalankan launcher baru dalam job baru.
fn restart(app: tauri::AppHandle, sh: Arc<Shared>) {
    if sh.closing.load(Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        sh.generation.fetch_add(1, Ordering::SeqCst); // pembaca stdout lama berhenti memengaruhi UI
        show(&app, &sh, "Menyalakan ulang…", false, "");
        stop_launcher(&sh);
        if !sh.closing.load(Ordering::SeqCst) {
            start(app, sh);
        }
    });
}

// Perintah kustom: hanya bisa dipanggil dari halaman lokal jendela "main" (capability tanpa `remote`).
#[tauri::command]
fn retry(app: tauri::AppHandle, sh: State<'_, Arc<Shared>>) {
    restart(app, sh.inner().clone());
}

#[tauri::command]
fn open_log_dir(app: tauri::AppHandle, sh: State<'_, Arc<Shared>>) -> Result<(), String> {
    let data = sh.data_dir.lock().unwrap().clone();
    let cfg_dir = sh.cfg_path.lock().unwrap().clone().and_then(|p| p.parent().map(|p| p.to_path_buf()));
    let target = match data {
        Some(d) if d.is_dir() => d,
        _ => cfg_dir.filter(|d| d.is_dir()).ok_or("folder log belum ada")?,
    };
    app.opener().open_path(target.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// Jalankan `datacopy` dengan python bundel (dalam Job Object, ditunggu sampai selesai); kembalikan baris `COPY ok ...`.
fn run_datacopy(src: &std::path::Path, backend: &std::path::Path, data: &std::path::Path) -> Result<String, String> {
    let py = backend.parent().map(|r| r.join("runtime").join("python.exe")).ok_or("lokasi runtime tidak diketahui")?;
    let job = job::Job::new_kill_on_close()?;
    let mut child = Command::new(&py)
        .args(["-I", "-m", "forge.datacopy"])
        .arg(src)
        .arg(data)
        .current_dir(backend)
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("gagal menjalankan {}: {e}", py.display()))?;
    job.assign(&child)?;
    let (mut out, mut err) = (String::new(), String::new());
    if let Some(mut o) = child.stdout.take() {
        let _ = std::io::Read::read_to_string(&mut o, &mut out);
    }
    if let Some(mut e) = child.stderr.take() {
        let _ = std::io::Read::read_to_string(&mut e, &mut err);
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let line = out.lines().rev().find(|l| l.starts_with("COPY ")).unwrap_or("").to_string();
    if status.success() && line.starts_with("COPY ok") {
        Ok(line)
    } else if line.is_empty() {
        Err(format!("salin gagal (kode {:?}): {}", status.code(), err.trim()))
    } else {
        Err(line)
    }
}

#[tauri::command]
fn import_data(app: tauri::AppHandle, sh: State<'_, Arc<Shared>>) {
    let sh = sh.inner().clone();
    std::thread::spawn(move || {
        let Some((src, backend, data)) = sh.pending_import.lock().unwrap().clone() else { return };
        show_ui(&app, &sh, Ui { text: "Menyalin data lama…".into(), ..Default::default() });
        match run_datacopy(&src, &backend, &data) {
            Ok(_) => {
                *sh.pending_import.lock().unwrap() = None;
                start(app, sh);
            }
            Err(e) => {
                let text = "Gagal menyalin data lama. Tidak ada yang berubah; coba lagi atau mulai kosong.".to_string();
                show_ui(&app, &sh, Ui { text, is_error: true, detail: e, can_choose: false, offer: true });
            }
        }
    });
}

#[tauri::command]
fn skip_import(app: tauri::AppHandle, sh: State<'_, Arc<Shared>>) {
    let sh = sh.inner().clone();
    std::thread::spawn(move || {
        let Some((_, _, data)) = sh.pending_import.lock().unwrap().clone() else { return };
        let mark = data.join(config::NO_IMPORT_MARK);
        if let Err(e) = std::fs::create_dir_all(&data).and_then(|_| std::fs::write(&mark, b"mulai kosong")) {
            return show_ui(&app, &sh, err_ui(format!("tidak bisa menulis {}: {e}", mark.display()), false));
        }
        *sh.pending_import.lock().unwrap() = None;
        start(app, sh);
    });
}

#[tauri::command]
fn choose_backend_dir(app: tauri::AppHandle, sh: State<'_, Arc<Shared>>) {
    let sh = sh.inner().clone();
    std::thread::spawn(move || {
        let Some(picked) = app.dialog().file().set_title("Pilih folder backend Forge").blocking_pick_folder() else { return };
        let Ok(dir) = picked.into_path() else { return };
        if let Err(e) = config::validate_backend_dir(&dir) {
            return show_ui(&app, &sh, err_ui(e, true));
        }
        let cfg_path = sh.cfg_path.lock().unwrap().clone();
        let Some(cfg_path) = cfg_path else {
            return show_ui(&app, &sh, err_ui("lokasi desktop.json tidak diketahui", true));
        };
        if let Err(e) = config::save_backend_dir(&cfg_path, &dir) {
            return show_ui(&app, &sh, err_ui(e, true));
        }
        restart(app, sh);
    });
}

/// Pasang handler PermissionRequested WebView2 (§5a): izinkan Notifications dan MultipleAutomaticDownloads
/// hanya untuk origin sah; tolak izin lain untuk semua origin.
fn install_permission_handler(win: &tauri::WebviewWindow, allowed: Arc<RwLock<Vec<String>>>) {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::PermissionRequestedEventHandler;
    let _ = win.with_webview(move |wv| unsafe {
        let Ok(core) = wv.controller().CoreWebView2() else { return };
        let handler = PermissionRequestedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                let mut uri = windows_core::PWSTR::null();
                args.Uri(&mut uri)?;
                let uri = webview2_com::take_pwstr(uri);
                let mut kind = COREWEBVIEW2_PERMISSION_KIND(0);
                args.PermissionKind(&mut kind)?;
                let k = if kind == COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS {
                    origin::PermKind::Notifications
                } else if kind == COREWEBVIEW2_PERMISSION_KIND_MULTIPLE_AUTOMATIC_DOWNLOADS {
                    origin::PermKind::AutomaticDownloads
                } else {
                    origin::PermKind::Other
                };
                let ok = origin::permission_allowed(k, &uri, &allowed.read().unwrap());
                args.SetState(if ok { COREWEBVIEW2_PERMISSION_STATE_ALLOW } else { COREWEBVIEW2_PERMISSION_STATE_DENY })?;
            }
            Ok(())
        }));
        let mut token = std::mem::zeroed();
        let _ = core.add_PermissionRequested(&handler, &mut token);
    });
}

/// T16-2: saat jendela diminimalkan, minta WebView2 menahan memori (Low); dikembalikan Normal saat dipulihkan.
fn set_memory_target(win: &tauri::WebviewWindow, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    let _ = win.with_webview(move |wv| unsafe {
        let Ok(core) = wv.controller().CoreWebView2() else { return };
        if let Ok(c19) = windows_core::Interface::cast::<ICoreWebView2_19>(&core) {
            let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
            let _ = c19.SetMemoryUsageTargetLevel(level);
        }
    });
}

/// Mode hemat dibaca dari desktop.json sebelum jendela dibuat (argumen WebView2 hanya bisa dipasang saat dibuat).
fn read_eco() -> bool {
    let env_cfg = std::env::var("FORGE_DESKTOP_CONFIG").ok().or_else(|| std::env::var("TRADEDESK_DESKTOP_CONFIG").ok());
    let path = config::config_path(env_cfg, std::env::var("APPDATA").ok());
    config::load(path.as_deref()).map(|c| c.eco()).unwrap_or(false)
}

fn open_external(h: &tauri::AppHandle, u: &tauri::Url) {
    if matches!(u.scheme(), "http" | "https") {
        let _ = h.opener().open_url(u.as_str(), None::<&str>);
    }
}

fn main() {
    // T16-1: identifier baru -> folder WebView2 baru; salin yang lama (tema, ukuran panel) sebelum WebView dibuat.
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        config::migrate_webview(&local);
    }
    let allowed = Arc::new(RwLock::new(Vec::<String>::new()));
    let shared = Arc::new(Shared {
        launcher: Mutex::new(None),
        closing: AtomicBool::new(false),
        ui: Mutex::new(Ui::default()),
        local_url: Mutex::new(None),
        allowed: allowed.clone(),
        backend: Mutex::new(None),
        data_dir: Mutex::new(None),
        cfg_path: Mutex::new(None),
        generation: AtomicU64::new(0),
        pending_import: Mutex::new(None),
    });
    let (sh_setup, sh_close, sh_load) = (shared.clone(), shared.clone(), shared.clone());
    let mem_low = AtomicBool::new(false);
    let eco = read_eco();
    use tauri_plugin_window_state::StateFlags;
    tauri::Builder::default()
        // Instance kedua: fokuskan jendela yang ada lalu keluar (tanpa menyalakan launcher kedua).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() & !StateFlags::FULLSCREEN & !StateFlags::VISIBLE)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(shared.clone())
        .invoke_handler(tauri::generate_handler![retry, open_log_dir, choose_backend_dir, import_data, skip_import])
        .on_page_load(move |wv, payload| {
            // Halaman lokal selesai dimuat: isi ulang status terakhir (eval sebelum load hilang).
            if is_local(payload.url()) {
                *sh_load.local_url.lock().unwrap() = Some(payload.url().clone());
                if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                    let _ = wv.eval(ui_script(&sh_load.ui.lock().unwrap()));
                }
            }
        })
        .setup(move |app| {
            let (a_nav, a_new) = (allowed.clone(), allowed.clone());
            let (h_nav, h_new) = (app.handle().clone(), app.handle().clone());
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Forge")
                .inner_size(1600.0, 900.0)
                .additional_browser_args(&config::webview_args(eco))
                // Navigasi (§6): hanya halaman lokal dan origin sah; link http(s) luar dibuka di browser default dari Rust.
                .on_navigation(move |u| {
                    // Hanya build debug (cfg dibuang di rilis): uji izin dengan membuka origin non-sah yang disebut env.
                    #[cfg(debug_assertions)]
                    if let Ok(extra) = std::env::var("FORGE_TEST_NAV_EXTRA").or_else(|_| std::env::var("TRADEDESK_TEST_NAV_EXTRA")) {
                        if origin::origin_of_str(&extra) == origin::origin_key(u) {
                            return true;
                        }
                    }
                    match origin::nav_decision(u, &a_nav.read().unwrap()) {
                    origin::Nav::Allow => true,
                    origin::Nav::OpenExternal => {
                        open_external(&h_nav, u);
                        false
                    }
                    origin::Nav::Block => false,
                    }
                })
                // window.open / target=_blank: tidak pernah membuat jendela baru; link luar dibuka di browser default.
                .on_new_window(move |u, _| {
                    if origin::nav_decision(&u, &a_new.read().unwrap()) == origin::Nav::OpenExternal {
                        open_external(&h_new, &u);
                    }
                    NewWindowResponse::Deny
                })
                .build()?;
            install_permission_handler(&win, allowed.clone());
            let h = app.handle().clone();
            let sh = sh_setup.clone();
            std::thread::spawn(move || start(h, sh));
            Ok(())
        })
        .on_window_event(move |w, ev| {
            if let WindowEvent::CloseRequested { api, .. } = ev {
                api.prevent_close();
                shutdown(w.app_handle().clone(), sh_close.clone());
            }
            // T16-2: diminimalkan = memori WebView2 ditahan; dipulihkan = normal lagi (hanya saat statusnya berubah).
            if matches!(ev, WindowEvent::Resized(_) | WindowEvent::Focused(_)) {
                if let Ok(min) = w.is_minimized() {
                    if mem_low.swap(min, Ordering::SeqCst) != min {
                        if let Some(win) = w.app_handle().get_webview_window("main") {
                            set_memory_target(&win, min);
                        }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("galat saat menjalankan Forge");
}
