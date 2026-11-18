# Membuat shortcut "TradeDesk" di Desktop dan Start Menu yang menjalankan launcher (launch-desktop.ps1):
# membuka TradeDesk menyalakan server + terminal MT5, menutup jendelanya mematikan semuanya.
# Ikon dibuat dari frontend/public/icon-512.png -> backend/tradedesk.ico (PNG tertanam, Windows Vista+).
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
$backend = $PSScriptRoot
$launcher = Join-Path $backend 'launch-desktop.ps1'
$png = Join-Path $backend '..\frontend\public\icon-512.png'
$ico = Join-Path $backend 'tradedesk.ico'
if (-not (Test-Path $launcher)) { Write-Error "launch-desktop.ps1 tidak ditemukan"; exit 1 }

# Bangun .ico: header ICONDIR + 1 entri yang menunjuk ke data PNG 256x256 (ukuran 0 = 256).
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile((Resolve-Path $png))
$bmp = New-Object System.Drawing.Bitmap 256, 256
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = 'HighQualityBicubic'; $g.DrawImage($src, 0, 0, 256, 256); $g.Dispose(); $src.Dispose()
$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
$data = $ms.ToArray()
$out = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $out
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]1)
$w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0)
$w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$data.Length); $w.Write([uint32]22)
$w.Write($data); $w.Flush()
[System.IO.File]::WriteAllBytes($ico, $out.ToArray())
Write-Host "Ikon dibuat: $ico"

$args = "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$launcher`""
$targets = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) 'TradeDesk.lnk'),
    (Join-Path ([Environment]::GetFolderPath('Programs')) 'TradeDesk.lnk')
)
$shell = New-Object -ComObject WScript.Shell
foreach ($p in $targets) {
    if ($DryRun) { Write-Host "[DryRun] $p -> powershell.exe $args"; continue }
    $lnk = $shell.CreateShortcut($p)
    $lnk.TargetPath = (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')
    $lnk.Arguments = $args
    $lnk.WorkingDirectory = $backend
    $lnk.IconLocation = "$ico,0"
    $lnk.WindowStyle = 7
    $lnk.Description = 'TradeDesk: nyalakan server + MT5, tutup jendela untuk mematikan semuanya'
    $lnk.Save()
    Write-Host "Shortcut dibuat: $p"
}

Write-Host ""
Write-Host "Catatan: aplikasi desktop (installer TradeDesk_*_x64-setup.exe) kini menjadi cara utama membuka TradeDesk; shortcut launcher ini tetap tersedia sebagai cadangan (docs/panduan-pengguna.md, bagian Aplikasi desktop)."
