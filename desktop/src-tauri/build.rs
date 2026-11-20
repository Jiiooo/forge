fn main() {
    // Perintah kustom punya permission sendiri (allow-<nama>) supaya hanya capability halaman lokal yang bisa memanggilnya.
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&["retry", "open_log_dir", "choose_backend_dir", "import_data", "skip_import"]),
        ),
    )
    .expect("tauri build");
}
