//! Parser baris `STATUS ...` dari `launch-desktop.ps1 -Headless` (satu baris per kejadian).

#[derive(Debug, PartialEq, Eq, Clone)]
pub enum Status {
    Starting(String),
    Ready(String),
    Borrowed,
    Error(String),
    Stopping,
    Stopped,
}

/// Mengembalikan `None` untuk baris yang bukan status (keluaran biasa launcher).
pub fn parse_status(line: &str) -> Option<Status> {
    let rest = line.trim().strip_prefix("STATUS ")?.trim();
    let (kind, arg) = match rest.split_once(' ') {
        Some((k, a)) => (k, a.trim()),
        None => (rest, ""),
    };
    match kind {
        "starting" => Some(Status::Starting(arg.to_string())),
        "ready" if !arg.is_empty() => Some(Status::Ready(arg.to_string())),
        "borrowed" => Some(Status::Borrowed),
        "error" => Some(Status::Error(arg.to_string())),
        "stopping" => Some(Status::Stopping),
        "stopped" => Some(Status::Stopped),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_all_kinds() {
        assert_eq!(parse_status("STATUS starting pc"), Some(Status::Starting("pc".into())));
        assert_eq!(parse_status("STATUS ready http://127.0.0.1:8782"), Some(Status::Ready("http://127.0.0.1:8782".into())));
        assert_eq!(parse_status("STATUS borrowed"), Some(Status::Borrowed));
        assert_eq!(parse_status("STATUS error launcher lain sudah berjalan"), Some(Status::Error("launcher lain sudah berjalan".into())));
        assert_eq!(parse_status("STATUS stopping"), Some(Status::Stopping));
        assert_eq!(parse_status("STATUS stopped\r"), Some(Status::Stopped));
    }

    #[test]
    fn ignores_other_lines_and_bad_status() {
        assert_eq!(parse_status("Menyalakan server (mode pc)..."), None);
        assert_eq!(parse_status("  not STATUS ready x"), None);
        assert_eq!(parse_status("STATUS ready"), None);
        assert_eq!(parse_status("STATUS wat"), None);
        assert_eq!(parse_status(""), None);
    }

    #[test]
    fn error_without_message_is_empty() {
        assert_eq!(parse_status("STATUS error"), Some(Status::Error(String::new())));
    }
}
