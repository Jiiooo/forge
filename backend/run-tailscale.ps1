# Jalankan TradeDesk untuk dibuka dari HP lewat Tailscale, HANYA via HTTPS (keputusan D5).
# Server bind 127.0.0.1; `tailscale serve` meneruskan https://<magicdns> ke 127.0.0.1:8000.
# Pemakaian (dari folder backend):  powershell -ExecutionPolicy Bypass -File .\run-tailscale.ps1 [-DryRun] [-AllowHttp]
#   -DryRun     cetak perintah dan env tanpa menjalankan apa pun
#   -AllowHttp  saklar darurat: bind IP Tailscale, http tanpa HTTPS (tidak ada Secure cookie)
# Syarat: Tailscale login + Serve/HTTPS Certificates aktif, password aplikasi diset, frontend sudah di-build.
param([switch]$DryRun, [switch]$AllowHttp)
$ErrorActionPreference = 'Stop'
$ts = 'C:\Program Files\Tailscale\tailscale.exe'
function Fail-Tailscale([string]$state) {
    throw "Tailscale belum tersambung (status: $state). Sambungkan Tailscale dari ikon tray, atau jalankan server mode PC: .venv\Scripts\python -m tradedesk.api"
}
$ip = $null; $status = $null
if (-not (Test-Path $ts)) { Fail-Tailscale 'tidak terpasang' }
# Perintah native yang gagal menulis ke stderr; di PS 5.1 itu melempar bila ErrorActionPreference=Stop.
$ErrorActionPreference = 'Continue'
$ip = ("$(& $ts ip -4 2>$null | Select-Object -First 1)").Trim()
try { $status = ((& $ts status --json 2>$null) -join "`n") | ConvertFrom-Json } catch { $status = $null }
$ErrorActionPreference = 'Stop'
if (-not $ip -or -not $status -or -not $status.Self -or -not $status.Self.DNSName) {
    $st = if ($status -and $status.BackendState) { $status.BackendState } else { 'tidak diketahui' }
    Fail-Tailscale $st
}
$dns = ([string]$status.Self.DNSName).TrimEnd('.')
$short = $dns.Split('.')[0]

if ($AllowHttp) {
    Write-Warning 'MODE DARURAT: tanpa HTTPS. Lalu lintas http di Tailscale terenkripsi WireGuard, tetapi cookie tidak Secure dan notifikasi push tidak jalan.'
    $hostEnv = $ip; $allowRemote = '1'
    $origins = "http://${dns}:8000,http://${short}:8000"
} else {
    $hostEnv = '127.0.0.1'; $allowRemote = $null
    $origins = "https://${dns}"
}

if ($DryRun) {
    Write-Host '[DryRun] Tidak ada yang dijalankan.'
    Write-Host "TRADEDESK_HOST=$hostEnv"
    Write-Host ("TRADEDESK_ALLOW_REMOTE=" + $(if ($allowRemote) { $allowRemote } else { '(tidak diset)' }))
    Write-Host "TRADEDESK_PUBLIC_ORIGINS=$origins"
    if (-not $AllowHttp) { Write-Host "Perintah: tailscale serve --bg --https=443 http://127.0.0.1:8000  (batas waktu 20 dtk)" }
    Write-Host "Perintah: .\.venv\Scripts\python.exe -m tradedesk.api"
    return
}

$env:TRADEDESK_HOST = $hostEnv
if ($allowRemote) { $env:TRADEDESK_ALLOW_REMOTE = $allowRemote } else { Remove-Item Env:TRADEDESK_ALLOW_REMOTE -ErrorAction SilentlyContinue }
$env:TRADEDESK_PUBLIC_ORIGINS = $origins

if (-not $AllowHttp) {
    # Tanpa batas waktu, `tailscale serve --bg` menunggu selamanya bila Serve belum aktif di tailnet.
    $p = Start-Process -FilePath $ts -ArgumentList @('serve', '--bg', '--https=443', 'http://127.0.0.1:8000') -NoNewWindow -PassThru
    $null = $p.Handle  # PowerShell 5.1: tanpa membaca Handle, ExitCode kosong setelah proses selesai
    if (-not $p.WaitForExit(20000)) {
        Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        Write-Error "tailscale serve tidak selesai dalam 20 dtk. Aktifkan Serve dan 'HTTPS Certificates' di admin console Tailscale (tab DNS / URL yang dicetak tailscale di atas), lalu jalankan ulang. Pakai -AllowHttp hanya untuk darurat."
        exit 1
    }
    if ($p.ExitCode -ne 0) {
        Write-Error "tailscale serve gagal (kode $($p.ExitCode)). Periksa Serve/HTTPS Certificates di admin console Tailscale. Tidak jatuh ke http; pakai -AllowHttp bila memang darurat."
        exit 1
    }
    Write-Host "TradeDesk (HTTPS): https://${dns}"
} else {
    Write-Host "TradeDesk (HTTP darurat): http://${dns}:8000  (atau http://${ip}:8000)"
}
Set-Location $PSScriptRoot
& .\.venv\Scripts\python.exe -m tradedesk.api
