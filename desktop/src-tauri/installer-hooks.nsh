; T15-3 (F4): update bersih. Hapus folder resource lama sebelum file baru disalin,
; supaya .py yang sudah dihapus di versi baru tidak tertinggal. Data pengguna ada di %APPDATA%\Forge (sejak 0.17.0; salinan lama di %APPDATA%\TradeDesk), tidak disentuh.
;
; T16-0 (ganti nama TradeDesk -> Forge): folder program berpindah dari %LOCALAPPDATA%\TradeDesk ke %LOCALAPPDATA%\Forge.
; Bila instalasi lama ada, jalankan uninstaller lamanya secara DIAM (/S) supaya shortcut dan entri Apps "TradeDesk" hilang.
; Aman untuk data: uninstaller Tauri hanya menghapus data bila kotak "hapus data aplikasi" dicentang di halaman
; konfirmasi, dan halaman itu tidak muncul pada mode /S (lihat docs/tasks/t16-forge-rename.md, bagian Laporan).
; Folder data %APPDATA%\TradeDesk dan %APPDATA%\Forge tidak pernah disentuh uninstaller mana pun.
; FORGE_OLD_INSTALL_DIR hanya untuk uji (mengarahkan ke folder uji, bukan instalasi pengguna).
!macro NSIS_HOOK_PREINSTALL
  ReadEnvStr $R8 "FORGE_OLD_INSTALL_DIR"
  StrCmp $R8 "" 0 +2
    StrCpy $R8 "$LOCALAPPDATA\TradeDesk"
  IfFileExists "$R8\uninstall.exe" 0 +4
    ExecWait '"$R8\uninstall.exe" /S _?=$R8'
    Delete "$R8\uninstall.exe"
    RMDir "$R8"
  RMDir /r "$INSTDIR\backend"
  RMDir /r "$INSTDIR\runtime"
  RMDir /r "$INSTDIR\frontend"
  RMDir /r "$INSTDIR\shared"
!macroend

; Ikon desktop (2026-11-23, TODOS "Ikon desktop Forge kosong"): launcher menyalin forge.ico ke %USERPROFILE%\.forge
; dan menyetel ikon shortcut Forge ke sana (Explorer pengguna tidak menampilkan ikon dari AppData). Uninstall membersihkannya.
!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$PROFILE\.forge\forge.ico"
  RMDir "$PROFILE\.forge"
!macroend

; Ikon permanen (2026-11-24): installer menulis ulang shortcut tanpa pengaturan ikon, sehingga ikon Desktop kosong sampai
; launcher jalan pertama kali. Setelah semua file dan shortcut dibuat, salin forge.ico ke %USERPROFILE%\.forge dan arahkan
; shortcut Forge yang ADA (Desktop dan Start Menu) ke sana. Gagal = diam (hanya kosmetik).
!macro NSIS_HOOK_POSTINSTALL
  IfFileExists "$INSTDIR\forge.ico" 0 forge_ico_done
    CreateDirectory "$PROFILE\.forge"
    ClearErrors
    CopyFiles /SILENT "$INSTDIR\forge.ico" "$PROFILE\.forge\forge.ico"
    IfErrors forge_ico_done 0
    IfFileExists "$DESKTOP\Forge.lnk" 0 +3
      CreateShortCut "$DESKTOP\Forge.lnk" "$INSTDIR\Forge.exe" "" "$PROFILE\.forge\forge.ico" 0
      !insertmacro SetLnkAppUserModelId "$DESKTOP\Forge.lnk"
    IfFileExists "$SMPROGRAMS\Forge.lnk" 0 +3
      CreateShortCut "$SMPROGRAMS\Forge.lnk" "$INSTDIR\Forge.exe" "" "$PROFILE\.forge\forge.ico" 0
      !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\Forge.lnk"
  forge_ico_done:
!macroend
