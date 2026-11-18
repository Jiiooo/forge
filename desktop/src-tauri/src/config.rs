//! `desktop.json` (`%APPDATA%\TradeDesk\desktop.json`) dan resolusi folder backend (D8).
use serde::Deserialize;
use std::path::{Path, PathBuf};

pub const DEFAULT_PORT: u16 = 8000;
pub const LAUNCHER: &str = "launch-desktop.ps1";

#[derive(Debug, Default, Deserialize, PartialEq, Eq)]
pub struct DesktopConfig {
    pub backend_dir: Option<String>,
    pub port: Option<u16>,
}

impl DesktopConfig {
    pub fn parse(text: &str) -> Result<Self, String> {
        serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| format!("desktop.json tidak valid: {e}"))
    }
    pub fn port(&self) -> u16 {
        self.port.unwrap_or(DEFAULT_PORT)
    }
}

/// Lokasi file config: env `TRADEDESK_DESKTOP_CONFIG` (khusus uji) atau `%APPDATA%\TradeDesk\desktop.json`.
pub fn config_path(env_override: Option<String>, appdata: Option<String>) -> Option<PathBuf> {
    if let Some(p) = env_override.filter(|p| !p.is_empty()) {
        return Some(PathBuf::from(p));
    }
    appdata.map(|a| Path::new(&a).join("TradeDesk").join("desktop.json"))
}

/// File tidak ada = config kosong (default). File ada tapi rusak = galat.
pub fn load(path: Option<&Path>) -> Result<DesktopConfig, String> {
    let Some(path) = path else { return Ok(DesktopConfig::default()) };
    match std::fs::read_to_string(path) {
        Ok(t) => DesktopConfig::parse(&t),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(DesktopConfig::default()),
        Err(e) => Err(format!("tidak bisa membaca {}: {e}", path.display())),
    }
}

fn has_launcher(dir: &Path) -> bool {
    dir.join(LAUNCHER).is_file()
}

/// Folder backend: `backend_dir` dari config bila berisi launcher; kalau tidak, cari `backend/launch-desktop.ps1`
/// pada folder exe dan leluhurnya (mencakup `../backend` dan `../../backend`, serta `target/debug` saat dev).
pub fn resolve_backend_dir(cfg: &DesktopConfig, exe_dir: Option<&Path>) -> Result<PathBuf, String> {
    if let Some(d) = cfg.backend_dir.as_deref().filter(|d| !d.is_empty()) {
        let p = PathBuf::from(d);
        if has_launcher(&p) {
            return Ok(p);
        }
        return Err(format!("backend_dir di desktop.json tidak berisi {LAUNCHER}: {d}"));
    }
    if let Some(exe) = exe_dir {
        for anc in exe.ancestors().take(8) {
            let cand = anc.join("backend");
            if has_launcher(&cand) {
                return Ok(cand);
            }
        }
    }
    Err(format!("folder backend TradeDesk tidak ditemukan. Klik \"Pilih folder backend…\" (atau isi \"backend_dir\" di desktop.json) dan pilih folder yang berisi {LAUNCHER}."))
}

/// Folder backend sah = berisi `launch-desktop.ps1`.
pub fn validate_backend_dir(dir: &Path) -> Result<(), String> {
    if has_launcher(dir) {
        Ok(())
    } else {
        Err(format!("folder ini tidak berisi {LAUNCHER}: {}", dir.display()))
    }
}

/// Simpan `backend_dir` ke desktop.json; field lain (mis. `port`) dipertahankan.
pub fn save_backend_dir(path: &Path, dir: &Path) -> Result<(), String> {
    let mut v: serde_json::Value = match std::fs::read_to_string(path) {
        Ok(t) => serde_json::from_str(t.trim_start_matches('\u{feff}')).map_err(|e| format!("desktop.json tidak valid: {e}"))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => serde_json::json!({}),
        Err(e) => return Err(format!("tidak bisa membaca {}: {e}", path.display())),
    };
    let obj = v.as_object_mut().ok_or("desktop.json bukan objek JSON")?;
    obj.insert("backend_dir".into(), serde_json::Value::String(dir.to_string_lossy().into_owned()));
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("tidak bisa membuat {}: {e}", parent.display()))?;
    }
    std::fs::write(path, serde_json::to_string_pretty(&v).unwrap()).map_err(|e| format!("tidak bisa menulis {}: {e}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("tdcfg-{}-{}", std::process::id(), name));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn parse_config_and_default_port() {
        let c = DesktopConfig::parse(r#"{"backend_dir":"D:\\x","port":8782}"#).unwrap();
        assert_eq!(c.backend_dir.as_deref(), Some("D:\\x"));
        assert_eq!(c.port(), 8782);
        assert_eq!(DesktopConfig::parse("{}").unwrap().port(), 8000);
        assert!(DesktopConfig::parse("{rusak").is_err());
        assert!(DesktopConfig::parse("\u{feff}{\"port\":9}").is_ok());
    }

    #[test]
    fn config_path_prefers_env() {
        assert_eq!(config_path(Some("C:/a.json".into()), Some("C:/AppData".into())), Some(PathBuf::from("C:/a.json")));
        assert_eq!(config_path(None, Some("C:/AppData".into())), Some(Path::new("C:/AppData").join("TradeDesk").join("desktop.json")));
        assert_eq!(config_path(Some(String::new()), None), None);
    }

    #[test]
    fn load_missing_is_default_and_broken_is_error() {
        let d = tmp("load");
        assert_eq!(load(Some(&d.join("nope.json"))).unwrap(), DesktopConfig::default());
        fs::write(d.join("bad.json"), "{").unwrap();
        assert!(load(Some(&d.join("bad.json"))).is_err());
        assert_eq!(load(None).unwrap(), DesktopConfig::default());
    }

    #[test]
    fn backend_dir_from_config_must_contain_launcher() {
        let d = tmp("cfgdir");
        let cfg = DesktopConfig { backend_dir: Some(d.to_string_lossy().into()), port: None };
        assert!(resolve_backend_dir(&cfg, None).is_err());
        fs::write(d.join(LAUNCHER), "").unwrap();
        assert_eq!(resolve_backend_dir(&cfg, None).unwrap(), d);
    }

    #[test]
    fn backend_dir_found_from_exe_ancestors() {
        let root = tmp("exe");
        fs::create_dir_all(root.join("backend")).unwrap();
        fs::write(root.join("backend").join(LAUNCHER), "").unwrap();
        let exe = root.join("desktop").join("src-tauri").join("target").join("debug");
        fs::create_dir_all(&exe).unwrap();
        let got = resolve_backend_dir(&DesktopConfig::default(), Some(&exe)).unwrap();
        assert_eq!(got, root.join("backend"));
        let other = tmp("exe-none");
        assert!(resolve_backend_dir(&DesktopConfig::default(), Some(&other)).is_err());
    }

    #[test]
    fn validate_and_save_backend_dir() {
        let d = tmp("save");
        assert!(validate_backend_dir(&d).is_err());
        fs::write(d.join(LAUNCHER), "").unwrap();
        assert!(validate_backend_dir(&d).is_ok());
        let cfgf = d.join("sub").join("desktop.json");
        save_backend_dir(&cfgf, &d).unwrap();
        let c = load(Some(&cfgf)).unwrap();
        assert_eq!(c.backend_dir.as_deref(), Some(d.to_string_lossy().as_ref()));
        fs::write(&cfgf, r#"{"port":8782}"#).unwrap();
        save_backend_dir(&cfgf, &d).unwrap();
        let c = load(Some(&cfgf)).unwrap();
        assert_eq!(c.port(), 8782);
        assert!(c.backend_dir.is_some());
        fs::write(&cfgf, "[1]").unwrap();
        assert!(save_backend_dir(&cfgf, &d).is_err());
    }
}
