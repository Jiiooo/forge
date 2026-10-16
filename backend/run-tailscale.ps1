# Jalankan TradeDesk agar bisa dibuka dari HP lewat Tailscale (dan dari PC lewat alamat yang sama).
# Pemakaian (dari folder backend):  powershell -ExecutionPolicy Bypass -File .\run-tailscale.ps1
# Syarat: Tailscale login, password aplikasi sudah diset, aturan firewall "TradeDesk (Tailscale)" ada,
#         frontend sudah di-build (npm run build di folder frontend).
$ErrorActionPreference = 'Stop'
$ts = 'C:\Program Files\Tailscale\tailscale.exe'
$ip = (& $ts ip -4 | Select-Object -First 1).Trim()
if (-not $ip) { throw 'Tailscale belum login atau tidak berjalan.' }
$dns = ((& $ts status --json | ConvertFrom-Json).Self.DNSName).TrimEnd('.')
$short = $dns.Split('.')[0]

$env:TRADEDESK_HOST = $ip
$env:TRADEDESK_ALLOW_REMOTE = '1'
$env:TRADEDESK_PUBLIC_ORIGINS = "http://${dns}:8000,http://${short}:8000"

Write-Host "TradeDesk: http://${dns}:8000  (atau http://${ip}:8000)"
Set-Location $PSScriptRoot
& .\.venv\Scripts\python.exe -m tradedesk.api
