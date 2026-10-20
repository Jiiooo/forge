# Membuat shortcut "TradeDesk" di Desktop yang membuka http://127.0.0.1:8000
# dalam jendela aplikasi sendiri (mode --app Edge/Chrome, tanpa tab dan address bar).
# Server tetap dijalankan terpisah (autostart T6-1 atau run-tailscale.ps1).
param([string]$Url = "http://127.0.0.1:8000")

$candidates = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$browser = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { Write-Error "Edge/Chrome tidak ditemukan"; exit 1 }

$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop "TradeDesk.lnk"
$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($lnkPath)
$lnk.TargetPath = $browser
$lnk.Arguments = "--app=$Url --window-size=1600,900"
$lnk.WorkingDirectory = Split-Path $browser
$lnk.IconLocation = "$browser,0"
$lnk.Description = "TradeDesk (localhost)"
$lnk.Save()
Write-Output "Shortcut dibuat: $lnkPath -> $browser --app=$Url"
