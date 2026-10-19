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
$env:TRADEDESK_PUBLIC_ORIGINS = "https://${dns},http://${dns}:8000,http://${short}:8000"

# HTTPS (wajib untuk notifikasi push di HP): tailscale serve meneruskan https://<magicdns> ke server ini.
# Bila gagal (mis. "HTTPS Certificates" belum diaktifkan di admin console Tailscale), server tetap jalan lewat http.
$httpsOk = $false
try {
    & $ts serve --bg --https=443 "http://${ip}:8000"
    $httpsOk = ($LASTEXITCODE -eq 0)
} catch { $httpsOk = $false }
if ($httpsOk) {
    Write-Host "TradeDesk (HTTPS, untuk notifikasi): https://${dns}"
} else {
    Write-Warning "tailscale serve gagal. Aktifkan 'HTTPS Certificates' di admin console Tailscale (DNS), lalu jalankan ulang skrip ini. Server tetap berjalan lewat http."
}
Write-Host "TradeDesk (HTTP): http://${dns}:8000  (atau http://${ip}:8000)"
Set-Location $PSScriptRoot
& .\.venv\Scripts\python.exe -m tradedesk.api
