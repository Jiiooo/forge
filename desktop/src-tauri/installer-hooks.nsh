; T15-3 (F4): update bersih. Hapus folder resource lama sebelum file baru disalin,
; supaya .py yang sudah dihapus di versi baru tidak tertinggal. Data pengguna ada di %APPDATA%\TradeDesk (tidak disentuh).
!macro NSIS_HOOK_PREINSTALL
  RMDir /r "$INSTDIR\backend"
  RMDir /r "$INSTDIR\runtime"
  RMDir /r "$INSTDIR\frontend"
  RMDir /r "$INSTDIR\shared"
!macroend
