# Restart server Forge (T6-5). "End" di Task Scheduler TIDAK menghentikan proses python, jadi pakai skrip ini.
# Mencari proses yang LISTEN di port dan command line-nya memuat `-m forge.api`, naik ke induk launcher venv,
# taskkill /T /F pohon itu (worker MT5 ikut mati), lalu Start-ScheduledTask Forge bila task ada.
# Pemakaian:  powershell -ExecutionPolicy Bypass -File .\restart-server.ps1 [-Port 8000] [-DryRun]
#   -NoTask  jangan menyentuh task Forge (untuk server uji di port lain)
#   -DryRun  hanya mencetak target dan tindakan; tidak mematikan/menjalankan apa pun
param([int]$Port = 8000, [switch]$DryRun, [switch]$NoTask)
$ErrorActionPreference = 'Stop'
$started = Get-Date

# Pola pencarian sama dengan watchdog.ps1.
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

if ($targets.Count -eq 0) { Write-Host "tidak ada proses server Forge yang memegang port $Port" }
foreach ($p in $targets) {
    if ($DryRun) { Write-Host "[DryRun] akan taskkill /PID $($p.ProcessId) /T /F : $($p.CommandLine)" }
    else { Write-Host "menghentikan server PID $($p.ProcessId)"; & taskkill.exe /PID $p.ProcessId /T /F | Out-Null }
}

$task = if ($NoTask) { $null } else { Get-ScheduledTask -TaskName 'Forge' -ErrorAction SilentlyContinue }
if (-not $NoTask -and -not $task) { $task = Get-ScheduledTask -TaskName 'TradeDesk' -ErrorAction SilentlyContinue }   # task lama sebelum 0.17.0
if (-not $task) {
    Write-Host "task 'Forge' tidak ada. Jalankan manual (dari folder backend):"
    Write-Host '  .venv\Scripts\python -m forge.api    (atau run-tailscale.ps1 untuk akses HP)'
    exit 0
}
if ($DryRun) { Write-Host '[DryRun] akan Start-ScheduledTask Forge lalu menunggu /api/health (maks 90 dtk)'; exit 0 }

Start-Sleep -Seconds 3
Start-ScheduledTask -TaskName $task.TaskName
Write-Host 'task Forge dimulai; menunggu /api/health ...'
while (((Get-Date) - $started).TotalSeconds -lt 90) {
    try {
        $r = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 3 -UseBasicParsing
        if ($r.ok -eq $true) {
            Write-Host ("health OK (healthy={0}) setelah {1:N0} dtk" -f $r.healthy, ((Get-Date) - $started).TotalSeconds)
            exit 0
        }
    } catch { }
    Start-Sleep -Seconds 2
}
Write-Host 'health belum OK setelah 90 dtk; periksa logs\ dan Task Scheduler'
exit 1
