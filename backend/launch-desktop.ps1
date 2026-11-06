# Launcher desktop TradeDesk (T7): satu ikon menyalakan server + terminal MT5, menutup jendela mematikan semuanya.
# Alur: (1) bila server sudah jalan di port, hanya buka jendela app dan JANGAN mematikan apa pun saat ditutup;
#       (2) bila belum, nyalakan server (mode Tailscale bila tersambung, kalau tidak mode PC) di jendela PowerShell
#           minimized "TradeDesk server", tunggu /api/health (maks 60 dtk);
#       (3) buka Edge/Chrome --app dengan profil tersendiri dan tunggu jendelanya ditutup;
#       (4) matikan pohon proses server yang DIA nyalakan, lalu terminal64.exe yang path-nya terdaftar di registry.
# Pemakaian:  powershell -ExecutionPolicy Bypass -File .\launch-desktop.ps1 [-Port 8000] [-DryRun] [-KeepTerminals]
#   -DryRun         cetak keputusan dan target tanpa menjalankan/mematikan apa pun
#   -Port           port server (selain 8000 selalu mode PC; untuk uji bersama TRADEDESK_DB uji)
#   -KeepTerminals  jangan mematikan terminal MT5 (untuk uji dengan DB yang memuat terminal pengguna)
param([int]$Port = 8000, [switch]$DryRun, [switch]$KeepTerminals)
$ErrorActionPreference = 'Stop'
$backend = $PSScriptRoot
$py = Join-Path $backend '.venv\Scripts\python.exe'
$dataDir = Join-Path $backend 'data'
$profileDir = Join-Path $dataDir 'desktop-profile'
$logFile = Join-Path $dataDir ("launcher-server-$Port.log")
$url = "http://127.0.0.1:$Port"
$ts = 'C:\Program Files\Tailscale\tailscale.exe'

function Say([string]$m) { Write-Host $m }
function Show-Error([string]$title, [string]$msg) {
    Write-Host "ERROR: $msg"
    if ($DryRun) { return }
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [void][System.Windows.Forms.MessageBox]::Show($msg, $title, 'OK', 'Error')
    } catch { }
}
function Test-Health {
    try { return ((Invoke-RestMethod -Uri "$url/api/health" -TimeoutSec 2 -UseBasicParsing).ok -eq $true) } catch { return $false }
}
function Test-Listening {
    return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}
function Get-TerminalPaths {
    # Registry akun: tabel accounts di DB (TRADEDESK_DB), cadangan accounts.json. Pola path sama dengan metrics.py.
    if (-not (Test-Path $py)) { return @() }
    $code = @'
import json, os, sqlite3, sys
from pathlib import Path
b = Path(sys.argv[1])
db = Path(os.environ.get("TRADEDESK_DB") or b / "data" / "tradedesk.db")
out = []
try:
    c = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    try:
        out = [r[0] for r in c.execute("SELECT terminal_path FROM accounts WHERE deleted_at IS NULL")]
    except sqlite3.OperationalError:  # DB lama tanpa kolom deleted_at
        out = [r[0] for r in c.execute("SELECT terminal_path FROM accounts")]
except Exception:
    pass
if not out:
    f = Path(os.environ.get("TRADEDESK_ACCOUNTS") or b / "accounts.json")
    try:
        out = [a["terminal_path"] for a in json.loads(f.read_text(encoding="utf-8"))]
    except Exception:
        pass
for p in out:
    print(str(Path(p).resolve()).lower())
'@
    # Kode lewat stdin: argumen -c multibaris dengan tanda kutip rusak di PowerShell 5.1.
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { return @($code | & $py - $backend 2>$null | Where-Object { $_ }) } finally { $ErrorActionPreference = $prev }
}
function Get-Terminals([string[]]$paths) {
    if (-not $paths) { return @() }
    return @(Get-CimInstance Win32_Process -Filter "Name='terminal64.exe'" |
        Where-Object { $_.ExecutablePath -and ($paths -contains $_.ExecutablePath.ToLower()) })
}
function Find-Browser {
    @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
      "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
      "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
      "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
}
function Test-TailscaleUp {
    if ($Port -ne 8000 -or -not (Test-Path $ts)) { return $false }
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { return [bool]("$(& $ts ip -4 2>$null | Select-Object -First 1)".Trim()) } catch { return $false } finally { $ErrorActionPreference = $prev }
}

$browser = Find-Browser
if (-not $browser) { Show-Error 'TradeDesk' 'Edge atau Chrome tidak ditemukan. Pasang salah satunya, lalu buka TradeDesk lagi.'; exit 1 }
$appArgs = @("--app=$url", "--user-data-dir=$profileDir", '--window-size=1600,900', '--no-first-run')

$running = Test-Listening
$tsUp = (-not $running) -and (Test-TailscaleUp)
$mode = if ($running) { 'sudah-jalan' } elseif ($tsUp) { 'tailscale' } else { 'pc' }
$paths = Get-TerminalPaths

if ($DryRun) {
    Say "[DryRun] Port $Port, URL $url"
    switch ($mode) {
        'sudah-jalan' { Say '[DryRun] Keputusan: server SUDAH JALAN di port ini. Tidak menyalakan server baru dan TIDAK mematikan apa pun saat jendela ditutup.' }
        'tailscale'   { Say '[DryRun] Keputusan: server mati, Tailscale tersambung -> jalankan run-tailscale.ps1 di jendela minimized "TradeDesk server".' }
        'pc'          { Say '[DryRun] Keputusan: server mati -> mode PC: .venv\Scripts\python -m tradedesk.api di jendela minimized "TradeDesk server".' }
    }
    Say "[DryRun] Browser: $browser $($appArgs -join ' ')"
    if ($mode -eq 'sudah-jalan') {
        Say '[DryRun] Saat ditutup: tidak ada yang dimatikan.'
    } else {
        Say '[DryRun] Saat ditutup: taskkill /T /F pada jendela PowerShell server yang dinyalakan launcher (python + worker ikut mati).'
        if ($KeepTerminals) { Say '[DryRun] -KeepTerminals: terminal MT5 tidak disentuh.' }
        else {
            Say "[DryRun] Path terminal terdaftar: $(if ($paths) { $paths -join '; ' } else { '(tidak ada)' })"
            $t = Get-Terminals $paths
            if ($t) { foreach ($p in $t) { Say "[DryRun] Akan menutup terminal64.exe PID $($p.ProcessId): $($p.ExecutablePath)" } }
            else { Say '[DryRun] Tidak ada terminal64.exe terdaftar yang sedang jalan.' }
        }
    }
    exit 0
}

New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

# Cegah dua instance: launcher kedua cukup membuka jendela app (profil sama -> fokus ke jendela yang ada).
$created = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\TradeDeskLauncher-$Port", [ref]$created)
if (-not $created) {
    Say 'Launcher lain sudah berjalan; membuka jendela aplikasi saja.'
    Start-Process -FilePath $browser -ArgumentList $appArgs | Out-Null
    exit 0
}

function Start-Server {
    Remove-Item $logFile -ErrorAction SilentlyContinue
    $inner = if ($mode -eq 'tailscale') { ".\run-tailscale.ps1" } else { ".\.venv\Scripts\python.exe -m tradedesk.api" }
    $cmd = "`$Host.UI.RawUI.WindowTitle='TradeDesk server'; Set-Location '$backend'; $inner 2>&1 | ForEach-Object { `"`$_`" } | Tee-Object -FilePath '$logFile'"
    $env:TRADEDESK_PORT = "$Port"
    Say "Menyalakan server (mode $mode)..."
    $p = Start-Process -FilePath 'powershell.exe' -PassThru -WindowStyle Minimized `
        -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $cmd)
    $null = $p.Handle
    return $p
}

$serverProc = $null
$splash = $null
try {
    # Splash kecil selama menunggu server.
    try {
        Add-Type -AssemblyName System.Windows.Forms
        $splash = New-Object System.Windows.Forms.Form
        $splash.Text = 'TradeDesk'; $splash.Size = New-Object System.Drawing.Size(360, 90)
        $splash.StartPosition = 'CenterScreen'; $splash.FormBorderStyle = 'FixedToolWindow'; $splash.TopMost = $true
        $lbl = New-Object System.Windows.Forms.Label
        $lbl.Text = 'TradeDesk sedang dinyalakan…'; $lbl.AutoSize = $false; $lbl.Dock = 'Fill'; $lbl.TextAlign = 'MiddleCenter'
        $splash.Controls.Add($lbl); $splash.Show(); [System.Windows.Forms.Application]::DoEvents()
    } catch { $splash = $null }
    function Pump { if ($splash) { [System.Windows.Forms.Application]::DoEvents() } }

    if ($mode -eq 'sudah-jalan') {
        Say 'Server sudah jalan; launcher tidak akan mematikannya saat jendela ditutup.'
    } else {
        if (-not (Test-Path $py)) { Show-Error 'TradeDesk' "Python venv tidak ditemukan: $py`nBuat venv backend dulu (lihat CLAUDE.md)."; exit 1 }
        if (-not (Test-Path (Join-Path $backend '..\frontend\dist\index.html'))) {
            Show-Error 'TradeDesk' "Frontend belum di-build.`nJalankan: cd frontend; npm run build"; exit 1
        }
        $serverProc = Start-Server
    }

    # Tunggu health sampai 60 dtk.
    $deadline = (Get-Date).AddSeconds(60)
    $ready = $false
    while ((Get-Date) -lt $deadline) {
        if (Test-Health) { $ready = $true; break }
        if ($serverProc -and $serverProc.HasExited) { break }
        Start-Sleep -Milliseconds 500; Pump
    }
    if (-not $ready) {
        $tail = if (Test-Path $logFile) { (Get-Content $logFile -Tail 20) -join "`n" } else { '(log kosong)' }
        $why = if ($serverProc -and $serverProc.HasExited) { 'Server berhenti sendiri saat dinyalakan.' } else { 'Server belum siap setelah 60 dtk.' }
        Show-Error 'TradeDesk' "$why`nPeriksa: password aplikasi sudah diset? port $Port dipakai aplikasi lain? Tailscale/Python bermasalah?`n`n20 baris terakhir log server:`n$tail"
        exit 1
    }
    if ($splash) { $splash.Close(); $splash = $null }

    Say "Membuka jendela aplikasi: $url"
    $app = Start-Process -FilePath $browser -ArgumentList $appArgs -PassThru
    $null = $app.Handle
    # Watchdog hanya selama jendela terbuka: cek /api/health tiap 5 menit; 3x gagal berturut-turut -> nyalakan ulang.
    # Server milik launcher: matikan pohonnya lalu nyalakan lagi. Server dari luar (autostart): serahkan ke watchdog.ps1.
    $fails = 0
    $wdLog = Join-Path $dataDir 'logs\watchdog.log'
    while (-not $app.WaitForExit(300000)) {
        if ($serverProc) {
            if (Test-Health) { $fails = 0; continue }
            $fails++
            if ($fails -lt 3) { continue }
            $fails = 0
            New-Item -ItemType Directory -Force -Path (Split-Path $wdLog) | Out-Null
            Add-Content -Path $wdLog -Value ("{0} launcher: health gagal 3x, server dinyalakan ulang" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
            & taskkill.exe /PID $serverProc.Id /T /F 2>&1 | Out-Null
            Start-Sleep -Seconds 3
            $serverProc = Start-Server
        } else {
            & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $backend 'watchdog.ps1') -Port $Port | Out-Null
        }
    }
    Say 'Jendela aplikasi ditutup.'
} finally {
    if ($splash) { try { $splash.Close() } catch { } }
    if ($serverProc) {
        # Hanya yang dinyalakan launcher ini: pohon proses jendela server (python + worker + konsol).
        Say "Mematikan server (PID $($serverProc.Id))..."
        & taskkill.exe /PID $serverProc.Id /T /F 2>&1 | Out-Null
        if (-not $KeepTerminals) {
            foreach ($t in (Get-Terminals (Get-TerminalPaths))) {
                Say "Menutup terminal MT5 PID $($t.ProcessId)"
                $p = Get-Process -Id $t.ProcessId -ErrorAction SilentlyContinue
                if ($p) {
                    try { [void]$p.CloseMainWindow(); if (-not $p.WaitForExit(5000)) { $p.Kill() } } catch { }
                }
            }
        }
    }
    try { $mutex.ReleaseMutex() } catch { }
}
