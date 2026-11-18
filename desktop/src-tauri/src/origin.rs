//! Pemeriksa origin murni (tanpa WebView) untuk izin WebView2 dan navigasi jendela utama (§5a, §6).
use tauri::Url;

/// Host halaman lokal aplikasi (splash/galat) yang disajikan Tauri di Windows.
pub const LOCAL_HOST: &str = "tauri.localhost";

/// Origin kanonik `scheme://host[:port]` untuk http/https tanpa kredensial; selain itu `None`.
pub fn origin_key(u: &Url) -> Option<String> {
    if !matches!(u.scheme(), "http" | "https") || !u.username().is_empty() || u.password().is_some() {
        return None;
    }
    let host = u.host_str()?;
    let port = u.port_or_known_default()?;
    Some(format!("{}://{}:{}", u.scheme(), host.to_ascii_lowercase(), port))
}

pub fn origin_of_str(s: &str) -> Option<String> {
    origin_key(&s.parse::<Url>().ok()?)
}

/// Origin bawaan yang diizinkan: server lokal `http://127.0.0.1:<port>`.
pub fn local_origin(port: u16) -> String {
    format!("http://127.0.0.1:{port}")
        .parse::<Url>()
        .ok()
        .and_then(|u| origin_key(&u))
        .unwrap_or_default()
}

/// Origin dari baris `STATUS ready <url>`: hanya `http://127.0.0.1:<port>` (port config) atau `https://<host>` (Tailscale).
pub fn ready_origin(url: &str, port: u16) -> Option<String> {
    let u: Url = url.parse().ok()?;
    let key = origin_key(&u)?;
    match u.scheme() {
        "http" if key == local_origin(port) => Some(key),
        "https" if !u.host_str()?.is_empty() => Some(key),
        _ => None,
    }
}

pub fn is_allowed(url: &str, allowed: &[String]) -> bool {
    match origin_of_str(url) {
        Some(k) => allowed.iter().any(|a| *a == k),
        None => false,
    }
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum PermKind {
    Notifications,
    AutomaticDownloads,
    Other,
}

/// Izin hanya untuk Notifications dan MultipleAutomaticDownloads dari origin yang sah; semuanya selain itu ditolak.
pub fn permission_allowed(kind: PermKind, uri: &str, allowed: &[String]) -> bool {
    matches!(kind, PermKind::Notifications | PermKind::AutomaticDownloads) && is_allowed(uri, allowed)
}

#[derive(Debug, PartialEq, Eq)]
pub enum Nav {
    Allow,
    OpenExternal,
    Block,
}

/// Keputusan navigasi jendela utama: halaman lokal dan origin sah boleh; link http(s) luar dibuka di browser default; sisanya diblokir.
pub fn nav_decision(u: &Url, allowed: &[String]) -> Nav {
    if u.scheme() == "http" && u.host_str() == Some(LOCAL_HOST) && u.username().is_empty() {
        return Nav::Allow;
    }
    match origin_key(u) {
        Some(k) if allowed.iter().any(|a| *a == k) => Nav::Allow,
        Some(_) => Nav::OpenExternal,
        None => Nav::Block,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn al() -> Vec<String> {
        vec![local_origin(8000)]
    }
    fn u(s: &str) -> Url {
        s.parse().unwrap()
    }

    #[test]
    fn permission_accepts_only_exact_origin() {
        let a = al();
        assert!(permission_allowed(PermKind::Notifications, "http://127.0.0.1:8000/", &a));
        assert!(permission_allowed(PermKind::AutomaticDownloads, "http://127.0.0.1:8000/journal?x=1", &a));
        assert!(permission_allowed(PermKind::Notifications, "HTTP://127.0.0.1:8000", &a));
    }

    #[test]
    fn permission_rejects_lookalikes() {
        let a = al();
        for bad in [
            "http://127.0.0.1:8000.evil.com/",
            "http://127.0.0.1.evil.com:8000/",
            "http://127.0.0.1:8001/",
            "https://127.0.0.1:8000/",
            "http://localhost:8000/",
            "http://user@127.0.0.1:8000/",
            "http://evil.com/?http://127.0.0.1:8000/",
            "data:text/html,hi",
            "about:blank",
            "file:///C:/x",
            "",
            "bukan url",
        ] {
            assert!(!permission_allowed(PermKind::Notifications, bad, &a), "{bad}");
        }
    }

    #[test]
    fn permission_rejects_other_kinds_everywhere() {
        let a = al();
        assert!(!permission_allowed(PermKind::Other, "http://127.0.0.1:8000/", &a));
        assert!(!permission_allowed(PermKind::Other, "http://evil.com/", &a));
        assert!(!permission_allowed(PermKind::Notifications, "http://evil.com/", &a));
    }

    #[test]
    fn ready_origin_rules() {
        assert_eq!(ready_origin("http://127.0.0.1:8782", 8782).as_deref(), Some("http://127.0.0.1:8782"));
        assert_eq!(ready_origin("http://127.0.0.1:8000", 8782), None);
        assert_eq!(ready_origin("http://localhost:8782", 8782), None);
        assert_eq!(ready_origin("http://evil.com", 8782), None);
        assert_eq!(ready_origin("https://pc.tail1234.ts.net", 8000).as_deref(), Some("https://pc.tail1234.ts.net:443"));
        assert_eq!(ready_origin("javascript:alert(1)", 8000), None);
        assert_eq!(ready_origin("https://u:p@pc.ts.net", 8000), None);
    }

    #[test]
    fn nav_decisions() {
        let mut a = al();
        a.push(ready_origin("https://pc.tail1234.ts.net", 8000).unwrap());
        assert_eq!(nav_decision(&u("http://tauri.localhost/index.html"), &a), Nav::Allow);
        assert_eq!(nav_decision(&u("http://127.0.0.1:8000/journal"), &a), Nav::Allow);
        assert_eq!(nav_decision(&u("https://pc.tail1234.ts.net/x"), &a), Nav::Allow);
        assert_eq!(nav_decision(&u("https://example.com/"), &a), Nav::OpenExternal);
        assert_eq!(nav_decision(&u("http://localhost:8000/"), &a), Nav::OpenExternal);
        assert_eq!(nav_decision(&u("https://tauri.localhost/"), &a), Nav::OpenExternal);
        assert_eq!(nav_decision(&u("data:text/html,x"), &a), Nav::Block);
        assert_eq!(nav_decision(&u("file:///C:/x"), &a), Nav::Block);
        assert_eq!(nav_decision(&u("javascript:alert(1)"), &a), Nav::Block);
        assert_eq!(nav_decision(&u("about:blank"), &a), Nav::Block);
    }
}
