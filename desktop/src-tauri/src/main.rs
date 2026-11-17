#![cfg_attr(all(not(debug_assertions), target_os = "windows"), windows_subsystem = "windows")]
mod config;
mod job;
mod status;

use status::{parse_status, Status};
use std::io::{BufRead, BufReader};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Manager, WindowEvent};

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
}

struct Shared {
    launcher: Mutex<Option<Launcher>>,
    closing: AtomicBool,
    ui: Mutex<Ui>,
    local_url: Mutex<Option<tauri::Url>>,
}

/// Halaman lokal aplikasi disajikan Tauri di host `tauri.localhost` (Windows).
fn is_local(u: &tauri::Url) -> bool {
    u.host_str() == Some("tauri.localhost")
}

fn js_str(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into())
}

fn ui_script(ui: &Ui) -> String {
    format!("window.__setStatus&&window.__setStatus({},{},{})", js_str(&ui.text), ui.is_error, js_str(&ui.detail))
}

/// Tampilkan teks di halaman lokal. Bila jendela sedang di halaman remote, kembali ke halaman lokal dulu;
/// `on_page_load` mengisi ulang status setelah halaman lokal selesai dimuat.
fn show(app: &tauri::AppHandle, sh: &Arc<Shared>, text: &str, is_error: bool, detail: &str) {
    let ui = Ui { text: text.into(), is_error, detail: detail.into() };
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

fn log_tail(backend: &std::path::Path, port: u16, n: usize) -> String {
    let p = backend.join("data").join(format!("launcher-server-{port}.log"));
    match std::fs::read(&p).map(|b| decode_log(&b)) {
        Ok(t) => {
            let lines: Vec<&str> = t.lines().collect();
            lines[lines.len().saturating_sub(n)..].join("\n")
        }
        Err(_) => "(log server belum ada)".into(),
    }
}

fn start(app: tauri::AppHandle, sh: Arc<Shared>) {
    let cfg_path = config::config_path(std::env::var("TRADEDESK_DESKTOP_CONFIG").ok(), std::env::var("APPDATA").ok());
    let cfg = match config::load(cfg_path.as_deref()) {
        Ok(c) => c,
        Err(e) => return show(&app, &sh, &e, true, ""),
    };
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf()));
    let backend = match config::resolve_backend_dir(&cfg, exe_dir.as_deref()) {
        Ok(b) => b,
        Err(e) => return show(&app, &sh, &e, true, ""),
    };
    let port = cfg.port();
    let job = match job::Job::new_kill_on_close() {
        Ok(j) => j,
        Err(e) => return show(&app, &sh, &e, true, ""),
    };
    let script = backend.join(config::LAUNCHER);
    // Spawn lalu langsung assign ke job (bukan CREATE_SUSPENDED): std::process tidak memberi handle thread
    // untuk melanjutkan proses. PowerShell butuh waktu start jauh lebih lama daripada assign (milidetik) dan
    // server/worker baru dinyalakan beberapa detik kemudian, jadi semua keturunan mewarisi job.
    let mut child = match Command::new("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(&script)
        .args(["-Headless", "-Port", &port.to_string()])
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
    let stop_file = backend.join("data").join(format!("desktop-stop-{port}"));
    *sh.launcher.lock().unwrap() = Some(Launcher { child, stdin, job, stop_file });
    show(&app, &sh, "Menyalakan TradeDesk…", false, "");

    std::thread::spawn(move || {
        let mut ready = false;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            match parse_status(&line) {
                Some(Status::Starting(mode)) => show(&app, &sh, &format!("Menyalakan TradeDesk (mode {mode})…"), false, ""),
                Some(Status::Ready(url)) => {
                    ready = true;
                    if let (Some(w), Ok(u)) = (app.get_webview_window("main"), url.parse::<tauri::Url>()) {
                        let _ = w.navigate(u);
                    }
                }
                Some(Status::Error(msg)) => {
                    let msg = if msg.is_empty() { "galat tidak diketahui".to_string() } else { msg };
                    show(&app, &sh, &format!("Galat: {msg}"), true, &log_tail(&backend, port, 20));
                }
                _ => {}
            }
        }
        // stdout tertutup = launcher berhenti. Bila bukan karena jendela ditutup, beri tahu pengguna.
        if !sh.closing.load(Ordering::SeqCst) && !sh.ui.lock().unwrap().is_error {
            let msg = if ready { "Server TradeDesk berhenti. Tutup jendela lalu buka lagi." } else { "Launcher berhenti sebelum server siap." };
            show(&app, &sh, msg, true, &log_tail(&backend, port, 20));
        }
    });
}

fn shutdown(app: tauri::AppHandle, sh: Arc<Shared>) {
    if sh.closing.swap(true, Ordering::SeqCst) {
        return;
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    std::thread::spawn(move || {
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
        app.exit(0);
    });
}

fn main() {
    let shared = Arc::new(Shared { launcher: Mutex::new(None), closing: AtomicBool::new(false), ui: Mutex::new(Ui::default()), local_url: Mutex::new(None) });
    let (sh_setup, sh_close, sh_load) = (shared.clone(), shared.clone(), shared.clone());
    tauri::Builder::default()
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
        })
        .run(tauri::generate_context!())
        .expect("galat saat menjalankan TradeDesk");
}
