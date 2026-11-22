# Watchdog Forge (T6-1): dipanggil Task Scheduler tiap 5 menit.
# GET /api/health (10 dtk). Gagal berturut-turut >= Threshold -> hentikan proses server (cari `-m forge.api`) lalu
# mulai ulang task "Forge". Sukses -> hitungan direset. Log: <folder log>\watchdog.log.
# Pemakaian:  powershell -ExecutionPolicy Bypass -File .\watchdog.ps1 [-Port 8000] [-Threshold 3] [-DryRun]
#   -DryRun  cetak tindakan tanpa mematikan/menjalankan apa pun dan tanpa menulis file (hitungan gagal tidak disimpan)
param([int]$Port = 8000, [int]$Threshold = 3, [switch]$DryRun)
$ErrorActionPreference = 'Stop'

$dbPath = if ($env:FORGE_DB) { $env:FORGE_DB } else { Join-Path $PSScriptRoot 'data\forge.db' }
$logDir = if ($env:FORGE_LOG_DIR) { $env:FORGE_LOG_DIR } else { Join-Path (Split-Path $dbPath -Parent) 'logs' }
$stateFile = Join-Path $logDir 'watchdog-state.json'
$logFile = Join-Path $logDir 'watchdog.log'

function Write-Log([string]$msg) {
    $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
    Write-Host $line
    if (-not $DryRun) {
        if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
        Add-Content -Path $logFile -Value $line -Encoding UTF8
    }
}

$fails = 0
if (Test-Path $stateFile) {
    try { $fails = [int]((Get-Content $stateFile -Raw | ConvertFrom-Json).fails) } catch { $fails = 0 }
}

$ok = $false
$err = ''
try {
    $r = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 10 -UseBasicParsing
    $ok = ($r.ok -eq $true)
} catch {
    $err = $_.Exception.Message
}

if ($ok) {
    if ($fails -gt 0) { Write-Log "health OK (healthy=$($r.healthy)); hitungan gagal direset dari $fails" }
    else { Write-Host "health OK (healthy=$($r.healthy))" }
    if (-not $DryRun -and $fails -gt 0) { Set-Content -Path $stateFile -Value '{"fails":0}' -Encoding UTF8 }
    exit 0
}

$fails++
Write-Log "health GAGAL ($fails/$Threshold): $err"
if ($fails -lt $Threshold) {
    if ($DryRun) { Write-Host '[DryRun] hitungan gagal tidak disimpan' }
    else {
        if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
        Set-Content -Path $stateFile -Value ('{"fails":' + $fails + '}') -Encoding UTF8
    }
    exit 0
}

# Hanya server yang memegang port ini DAN command line-nya memuat "-m forge.api" (bukan semua python, bukan server
# di port lain). Launcher venv membuat induk python bercommand line sama: naik ke induk teratas yang cocok, lalu
# taskkill /T (worker MT5 ikut mati).
$all = @(Get-CimInstance Win32_Process -Filter "Name LIKE 'python%'" | Where-Object { $_.CommandLine -match '-m\s+(forge|tradedesk)\.api' })
$listen = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)
$targets = @()
foreach ($procId in $listen) {
    $cur = $all | Where-Object { $_.ProcessId -eq $procId } | Select-Object -First 1
    if (-not $cur) { continue }
    while ($true) {
        $par = $all | Where-Object { $_.ProcessId -eq $cur.ParentProcessId } | Select-Object -First 1
        if (-not $par) { break }
        $cur = $par
    }
    $targets += $cur
}
if ($targets.Count -eq 0) { Write-Log "tidak ada proses server yang memegang port $Port" }
foreach ($p in $targets) {
    if ($DryRun) { Write-Host "[DryRun] akan taskkill /PID $($p.ProcessId) /T /F : $($p.CommandLine)" }
    else { Write-Log "menghentikan server PID $($p.ProcessId)"; & taskkill.exe /PID $p.ProcessId /T /F | Out-Null }
}
# run-tailscale.ps1 keluar dengan kode 0 saat python dimatikan, jadi "restart on failure" tidak terpicu:
# mulai ulang task secara eksplisit (kebijakan IgnoreNew mencegah instance ganda).
if ($DryRun) { Write-Host '[DryRun] akan Start-ScheduledTask Forge dan mereset hitungan gagal' }
else {
    Start-Sleep -Seconds 3
    try { Start-ScheduledTask -TaskName $(if (Get-ScheduledTask -TaskName 'Forge' -ErrorAction SilentlyContinue) { 'Forge' } else { 'TradeDesk' }); Write-Log 'task Forge dimulai ulang' }
    catch { Write-Log "gagal memulai task Forge: $($_.Exception.Message)" }
    Set-Content -Path $stateFile -Value '{"fails":0}' -Encoding UTF8
}
exit 0
