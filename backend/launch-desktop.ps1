# Launcher desktop Forge (dulu TradeDesk) (T7): satu ikon menyalakan server + terminal MT5, menutup jendela mematikan semuanya.
# Alur: (1) bila server sudah jalan di port, hanya buka jendela app dan JANGAN mematikan apa pun saat ditutup;
#       (2) bila belum, nyalakan server (mode Tailscale bila tersambung, kalau tidak mode PC) di jendela PowerShell
#           minimized "Forge server", tunggu /api/health (maks 60 dtk);
#       (3) buka Edge/Chrome --app dengan profil tersendiri dan tunggu jendelanya ditutup;
#       (4) matikan pohon proses server yang DIA nyalakan, lalu terminal64.exe yang path-nya terdaftar di registry.
# Pemakaian:  powershell -ExecutionPolicy Bypass -File .\launch-desktop.ps1 [-Port 8000] [-DryRun] [-KeepTerminals] [-Headless]
#   -DryRun         cetak keputusan dan target tanpa menjalankan/mematikan apa pun
#   -Port           port server (selain 8000 selalu mode PC; untuk uji bersama FORGE_DB uji)
#   -KeepTerminals  jangan mematikan terminal MT5 (untuk uji dengan DB yang memuat terminal pengguna; diabaikan di -Headless)
#   -Headless       mode untuk aplikasi desktop Tauri (T14-1): tanpa browser/splash/MessageBox. Status ke stdout, satu baris per
#                   kejadian: STATUS starting <mode> | ready <url> | borrowed | error <pesan> | stopping | stopped.
#                   Sinyal stop: file data\desktop-stop-<port> muncul, atau stdin ditutup.
# Urutan stop server milik launcher (D2=A): (1) matikan proses python/shell server TANPA terminal64.exe (agar worker tidak menyalakan
#   ulang MT5), (2) tutup terminal terdaftar dengan rapi (CloseMainWindow, Kill setelah 5 dtk), (3) sapu sisa pohon.
#   -DataDir        (T15-1, mode bundel) folder data: DB, accounts.json, metrics, log, profil, file stop. Tanpa ini = backend\data (mode repo).
#                   Python dipilih otomatis: ..\runtime\python.exe (bundel Tahap 15, dengan -I) bila ada, selain itu .venv\Scripts\python.exe.
param([int]$Port = 8000, [switch]$DryRun, [switch]$KeepTerminals, [switch]$Headless, [switch]$SelfTestPidReuse, [Alias('DataDir')][string]$DataDirArg = '')   # PowerShell tidak peka huruf besar: nama internal $dataDir sudah dipakai
$ErrorActionPreference = 'Stop'
$backend = $PSScriptRoot
$bundlePy = Join-Path $backend '..\runtime\python.exe'
$isBundle = Test-Path $bundlePy
$py = if ($isBundle) { (Resolve-Path $bundlePy).Path } else { Join-Path $backend '.venv\Scripts\python.exe' }
$pyFlags = if ($isBundle) { '-I ' } else { '' }
$frontendDist = Join-Path $backend '..\frontend\dist'
$dataDir = if ($DataDirArg) { $DataDirArg } else { Join-Path $backend 'data' }
if ($DataDirArg) {
    # Env data disetel sebelum Get-TerminalPaths/Start-Server (anak proses mewarisi); backup/log ikut db_path.parent.
    if (-not $DryRun) { New-Item -ItemType Directory -Force -Path $dataDir | Out-Null }
    $env:FORGE_DB = Join-Path $DataDir 'forge.db'
    $env:FORGE_ACCOUNTS = Join-Path $DataDir 'accounts.json'
    $env:FORGE_METRICS = Join-Path $DataDir 'metrics'
}
if ($isBundle -and (Test-Path $frontendDist)) { $env:FORGE_FRONTEND = (Resolve-Path $frontendDist).Path }
# Ikon desktop (TODOS "Ikon desktop Forge kosong"): Explorer pengguna tidak menampilkan ikon dari file di AppData, tetapi tampil
# dari folder profil. Salin forge.ico ke %USERPROFILE%\.forge dan arahkan shortcut Forge ke sana. Gagal = diam (hanya kosmetik).
if ($isBundle -and -not $DryRun) {
    try {
        $icoSrc = Join-Path $backend '..\forge.ico'
        if (Test-Path $icoSrc) {
            $icoDir = Join-Path $env:USERPROFILE '.forge'; $ico = Join-Path $icoDir 'forge.ico'
            New-Item -ItemType Directory -Force -Path $icoDir | Out-Null
            if (-not (Test-Path $ico) -or (Get-FileHash $ico).Hash -ne (Get-FileHash $icoSrc).Hash) { Copy-Item $icoSrc $ico -Force }
            $exe = (Resolve-Path (Join-Path $backend '..\Forge.exe') -ErrorAction SilentlyContinue).Path
            $wsh = New-Object -ComObject WScript.Shell
            foreach ($lnk in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) | ForEach-Object { Join-Path $_ 'Forge.lnk' }) {
                if (-not (Test-Path $lnk)) { continue }
                $s = $wsh.CreateShortcut($lnk)
                if ($exe -and $s.TargetPath -ne $exe) { continue }   # hanya shortcut milik instalasi ini
                if ($s.IconLocation -ne "$ico,0") { $s.IconLocation = "$ico,0"; $s.Save() }
            }
        }
    } catch { }
}
$profileDir = Join-Path $dataDir 'desktop-profile'
$logFile = Join-Path $dataDir ("launcher-server-$Port.log")
$url = "http://127.0.0.1:$Port"
$ts = 'C:\Program Files\Tailscale\tailscale.exe'

function Say([string]$m) { Write-Host $m }
function Status([string]$m) { if ($Headless) { Write-Host "STATUS $m" } }
function Show-Error([string]$title, [string]$msg) {
    if ($Headless) { Write-Host ('STATUS error ' + (($msg -replace '\s+', ' ').Trim())); return }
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
    # Registry akun: tabel accounts di DB (FORGE_DB), cadangan accounts.json. Pola path sama dengan metrics.py.
    if (-not (Test-Path $py)) { return @() }
    $code = @'
import json, os, sqlite3, sys
from pathlib import Path
b = Path(sys.argv[1])
db = Path(os.environ.get("FORGE_DB") or os.environ.get("TRADEDESK_DB") or b / "data" / "forge.db")
if not db.is_file() and db.with_name("tradedesk.db").is_file():
    db = db.with_name("tradedesk.db")   # salinan forge.db belum dibuat (atau gagal): pakai DB lama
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
    f = Path(os.environ.get("FORGE_ACCOUNTS") or os.environ.get("TRADEDESK_ACCOUNTS") or b / "accounts.json")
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
    if ($isBundle) { return $false }    # run-tailscale.ps1 memakai .venv; mode bundel selalu mode PC
    if ($Port -ne 8000 -or -not (Test-Path $ts)) { return $false }
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { return [bool]("$(& $ts ip -4 2>$null | Select-Object -First 1)".Trim()) } catch { return $false } finally { $ErrorActionPreference = $prev }
}

$browser = if ($Headless) { $null } else { Find-Browser }
if (-not $Headless -and -not $browser) { Show-Error 'Forge' 'Edge atau Chrome tidak ditemukan. Pasang salah satunya, lalu buka Forge lagi.'; exit 1 }
$appArgs = @("--app=$url", "--user-data-dir=$profileDir", '--window-size=1600,900', '--no-first-run')

$running = Test-Listening
$tsUp = (-not $running) -and (Test-TailscaleUp)
$mode = if ($running) { 'sudah-jalan' } elseif ($tsUp) { 'tailscale' } else { 'pc' }
# T16-1: salin data TradeDesk lama ke Forge sekali (tidak menimpa/menghapus) SEBELUM DB dibaca; gagal = lanjut dengan data lama.
if (-not $DryRun -and -not $running -and (Test-Path $py)) {
    $mig = @(); if ($isBundle) { $mig += '-I' }
    Push-Location $backend
    try { & $py @mig -m forge.migrate 2>$null | Out-Null } catch { } finally { Pop-Location }
}
$paths = Get-TerminalPaths

if ($DryRun) {
    Say "[DryRun] Port $Port, URL $url"
    Say "[DryRun] Python: $py$(if ($isBundle) { ' (bundel embeddable, -I)' } else { ' (venv repo)' })"
    Say "[DryRun] DataDir: $dataDir$(if ($DataDirArg) { ' (-DataDir)' } else { ' (default repo)' })"
    foreach ($k in 'FORGE_DB', 'FORGE_ACCOUNTS', 'FORGE_METRICS', 'FORGE_FRONTEND') { Say "[DryRun] env $k = $([Environment]::GetEnvironmentVariable($k))" }
    switch ($mode) {
        'sudah-jalan' { Say '[DryRun] Keputusan: server SUDAH JALAN di port ini. Tidak menyalakan server baru dan TIDAK mematikan apa pun saat jendela ditutup.' }
        'tailscale'   { Say '[DryRun] Keputusan: server mati, Tailscale tersambung -> jalankan run-tailscale.ps1 di jendela minimized "Forge server".' }
        'pc'          { Say "[DryRun] Keputusan: server mati -> mode PC: $py $($pyFlags)-m forge.api di jendela minimized `"Forge server`"." }
    }
    if ($Headless) { Say "[DryRun] -Headless: tanpa browser/splash; status STATUS ... ke stdout; sinyal stop = file data\desktop-stop-$Port atau stdin ditutup." }
    else { Say "[DryRun] Browser: $browser $($appArgs -join ' ')" }
    if ($mode -eq 'sudah-jalan') {
        Say '[DryRun] Saat ditutup: tidak ada yang dimatikan.'
    } else {
        Say '[DryRun] Saat ditutup: (1) matikan proses server + worker TANPA terminal64.exe, (2) tutup rapi terminal terdaftar, (3) sapu sisa pohon.'
        if ($KeepTerminals -and -not $Headless) { Say '[DryRun] -KeepTerminals: terminal MT5 tidak disentuh.' }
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
$stopFile = Join-Path $dataDir "desktop-stop-$Port"

# Cegah dua instance: launcher kedua cukup membuka jendela app (profil sama -> fokus ke jendela yang ada).
$created = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\ForgeLauncher-$Port", [ref]$created)
if (-not $created) {
    if ($Headless) { Status 'error launcher lain sudah berjalan'; exit 1 }
    Say 'Launcher lain sudah berjalan; membuka jendela aplikasi saja.'
    Start-Process -FilePath $browser -ArgumentList $appArgs | Out-Null
    exit 0
}

if ($Headless) {
    Remove-Item $stopFile -ErrorAction SilentlyContinue
    # Stdin ditutup oleh aplikasi induk = sinyal stop (tugas selesai saat EOF).
    # (Console.In.ReadToEndAsync di .NET Framework sebenarnya sinkron dan memblokir, jadi pakai ReadAsync pada stream mentah.)
    try {
        $script:stdinStream = [Console]::OpenStandardInput(); $script:stdinBuf = New-Object byte[] 256
        $script:stdinTask = $script:stdinStream.ReadAsync($script:stdinBuf, 0, 256)
    } catch { $script:stdinTask = $null }
}
function Test-StopSignal {
    if (-not $Headless) { return $false }
    if (Test-Path $stopFile) { Say 'Sinyal stop: file stop.'; return $true }
    if ($script:stdinTask -and $script:stdinTask.IsCompleted) {
        if ($script:stdinTask.IsFaulted) { $script:stdinTask = $null }    # stdin tidak valid: bukan sinyal stop
        elseif ($script:stdinTask.Result -le 0) { Say 'Sinyal stop: stdin ditutup.'; return $true }
        else { $script:stdinTask = $script:stdinStream.ReadAsync($script:stdinBuf, 0, 256) }    # ada data: buang, baca lagi
    }
    return $false
}
function Get-Descendants([int]$rootPid) {
    # Turunan proses (urutan akar -> daun), tanpa terminal64.exe dan tanpa turunannya.
    $all = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CreationDate)
    $out = New-Object System.Collections.ArrayList
    $q = New-Object System.Collections.Queue; $q.Enqueue($rootPid)
    while ($q.Count) {
        $cur = $q.Dequeue()
        foreach ($c in ($all | Where-Object { $_.ParentProcessId -eq $cur })) {
            if ($c.Name -ieq 'terminal64.exe') { continue }
            [void]$out.Add([pscustomobject]@{ Pid = [int]$c.ProcessId; Created = $c.CreationDate }); $q.Enqueue([int]$c.ProcessId)
        }
    }
    return $out.ToArray()
}
function Stop-IfSame($entry) {
    # Matikan PID hanya bila CreationDate masih sama dengan saat snapshot (PID bisa dipakai ulang Windows). Hasil: $true bila dimatikan.
    $cur = Get-CimInstance Win32_Process -Filter "ProcessId=$($entry.Pid)" -ErrorAction SilentlyContinue
    if (-not $cur) { return $false }
    if ($cur.CreationDate -ne $entry.Created) { Say "PID $($entry.Pid) sudah proses lain (CreationDate beda), dilewati."; return $false }
    Stop-Process -Id $entry.Pid -Force -ErrorAction SilentlyContinue
    return $true
}
if ($SelfTestPidReuse) {
    # Bukti T14-2 langkah 1: PID dengan CreationDate berbeda dilewati, yang sama dimatikan.
    $a = Start-Process -FilePath 'powershell.exe' -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile', '-Command', 'Start-Sleep 60')
    $b = Start-Process -FilePath 'powershell.exe' -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile', '-Command', 'Start-Sleep 60')
    Start-Sleep -Milliseconds 800
    $ca = (Get-CimInstance Win32_Process -Filter "ProcessId=$($a.Id)").CreationDate
    $cb = (Get-CimInstance Win32_Process -Filter "ProcessId=$($b.Id)").CreationDate
    $r1 = Stop-IfSame ([pscustomobject]@{ Pid = $a.Id; Created = $ca.AddMinutes(-5) })   # CreationDate palsu: harus dilewati
    $aliveA = [bool](Get-Process -Id $a.Id -ErrorAction SilentlyContinue)
    $r2 = Stop-IfSame ([pscustomobject]@{ Pid = $b.Id; Created = $cb })                  # cocok: harus dimatikan
    Start-Sleep -Milliseconds 500
    $aliveB = [bool](Get-Process -Id $b.Id -ErrorAction SilentlyContinue)
    Stop-Process -Id $a.Id -Force -ErrorAction SilentlyContinue
    $ok = (-not $r1) -and $aliveA -and $r2 -and (-not $aliveB)
    Say "SELFTEST pid-reuse: beda-dilewati=$(-not $r1) beda-masih-hidup=$aliveA cocok-dimatikan=$r2 cocok-mati=$(-not $aliveB) => $(if ($ok) { 'LULUS' } else { 'GAGAL' })"
    exit $(if ($ok) { 0 } else { 1 })
}
function Stop-OwnedServer($proc, [bool]$closeTerminals) {
    $root = Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.Id)" -ErrorAction SilentlyContinue
    $ids = @()
    if ($root) { $ids += [pscustomobject]@{ Pid = [int]$proc.Id; Created = $root.CreationDate } }
    $ids += @(Get-Descendants $proc.Id)
    Say "Mematikan server (PID $($proc.Id), $($ids.Count) proses, tanpa terminal MT5)..."
    foreach ($e in $ids) { [void](Stop-IfSame $e) }
    if ($closeTerminals) {
        foreach ($t in (Get-Terminals (Get-TerminalPaths))) {
            Say "Menutup terminal MT5 PID $($t.ProcessId)"
            $p = Get-Process -Id $t.ProcessId -ErrorAction SilentlyContinue
            if ($p) {
                try {
                    [void]$p.CloseMainWindow()
                    if (-not $p.WaitForExit(5000)) { Say "Terminal MT5 PID $($t.ProcessId) tidak menutup dalam 5 dtk -> Kill"; $p.Kill() }
                    else { Say "Terminal MT5 PID $($t.ProcessId) tertutup rapi." }
                } catch { }
            }
        }
    }
    foreach ($e in $ids) { [void](Stop-IfSame $e) }
}
function Invoke-Watchdog {
    # Dipanggil tiap 5 menit selama jendela terbuka. 3x health gagal berturut-turut -> nyalakan ulang server milik launcher.
    # Server dari luar (autostart): serahkan ke watchdog.ps1.
    if ($script:serverProc) {
        if (Test-Health) { $script:fails = 0; return }
        $script:fails++
        if ($script:fails -lt 3) { return }
        $script:fails = 0
        $wdLog = Join-Path $dataDir 'logs\watchdog.log'
        New-Item -ItemType Directory -Force -Path (Split-Path $wdLog) | Out-Null
        Add-Content -Path $wdLog -Value ("{0} launcher: health gagal 3x, server dinyalakan ulang" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
        & taskkill.exe /PID $script:serverProc.Id /T /F 2>&1 | Out-Null
        Start-Sleep -Seconds 3
        $script:serverProc = Start-Server
    } else {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $backend 'watchdog.ps1') -Port $Port | Out-Null
    }
}

function Start-Server {
    Remove-Item $logFile -ErrorAction SilentlyContinue
    $inner = if ($mode -eq 'tailscale') { ".\run-tailscale.ps1" } else { ("& '$py' $($pyFlags)-m forge.api") }
    $cmd = "`$Host.UI.RawUI.WindowTitle='Forge server'; Set-Location '$backend'; $inner 2>&1 | ForEach-Object { `"`$_`" } | Tee-Object -FilePath '$logFile'"
    $env:FORGE_PORT = "$Port"
    Say "Menyalakan server (mode $mode)..."
    if ($Headless -and $mode -ne 'tailscale') {
        # T16-2: tanpa PowerShell kedua pembungkus server (hemat ±100 MB RAM): cmd hanya mengalihkan keluaran ke berkas log.
        $cl = "/c `"`"$py`" $($pyFlags)-m forge.api > `"$logFile`" 2>&1`""
        $p = Start-Process -FilePath 'cmd.exe' -PassThru -WindowStyle Hidden -WorkingDirectory $backend -ArgumentList $cl
        $null = $p.Handle
        return $p
    }
    $ws = if ($Headless) { 'Hidden' } else { 'Minimized' }
    $p = Start-Process -FilePath 'powershell.exe' -PassThru -WindowStyle $ws `
        -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $cmd)
    $null = $p.Handle
    return $p
}

$serverProc = $null
$splash = $null
$fails = 0
try {
    Status "starting $mode"
    # Splash kecil selama menunggu server (tidak di -Headless).
    if (-not $Headless) {
        try {
            Add-Type -AssemblyName System.Windows.Forms
            $splash = New-Object System.Windows.Forms.Form
            $splash.Text = 'Forge'; $splash.Size = New-Object System.Drawing.Size(360, 90)
            $splash.StartPosition = 'CenterScreen'; $splash.FormBorderStyle = 'FixedToolWindow'; $splash.TopMost = $true
            $lbl = New-Object System.Windows.Forms.Label
            $lbl.Text = 'Forge sedang dinyalakan…'; $lbl.AutoSize = $false; $lbl.Dock = 'Fill'; $lbl.TextAlign = 'MiddleCenter'
            $splash.Controls.Add($lbl); $splash.Show(); [System.Windows.Forms.Application]::DoEvents()
        } catch { $splash = $null }
    }
    function Pump { if ($splash) { [System.Windows.Forms.Application]::DoEvents() } }

    if ($mode -eq 'sudah-jalan') {
        Say 'Server sudah jalan; launcher tidak akan mematikannya saat jendela ditutup.'
    } else {
        if (-not (Test-Path $py)) { Show-Error 'Forge' "Python tidak ditemukan: $py`nBuat venv backend dulu (lihat CLAUDE.md) atau pasang ulang aplikasi."; exit 1 }
        if (-not (Test-Path (Join-Path $frontendDist 'index.html'))) {
            Show-Error 'Forge' "Frontend belum di-build.`nJalankan: cd frontend; npm run build"; exit 1
        }
        $serverProc = Start-Server
    }

    # Tunggu health sampai 60 dtk.
    $deadline = (Get-Date).AddSeconds(60)
    $ready = $false
    while ((Get-Date) -lt $deadline) {
        if (Test-Health) { $ready = $true; break }
        if ($serverProc -and $serverProc.HasExited) { break }
        if (Test-StopSignal) { break }
        Start-Sleep -Milliseconds 500; Pump
    }
    if (Test-StopSignal) {
        Say 'Sinyal stop diterima saat menunggu server.'
    } elseif (-not $ready) {
        $tail = if (Test-Path $logFile) { (Get-Content $logFile -Tail 20) -join "`n" } else { '(log kosong)' }
        $why = if ($serverProc -and $serverProc.HasExited) { 'Server berhenti sendiri saat dinyalakan.' } else { 'Server belum siap setelah 60 dtk.' }
        $hint = "$why`nPenyebab umum: port $Port dipakai aplikasi lain; database (DB) rusak atau terkunci; venv/Python hilang; Tailscale bermasalah."
        # -Headless: log ditampilkan sendiri oleh aplikasi desktop (20 baris), jadi tidak diulang di dalam pesan STATUS.
        if ($Headless) { Show-Error 'Forge' $hint } else { Show-Error 'Forge' "$hint`n`n20 baris terakhir log server:`n$tail" }
        exit 1
    } else {
        if ($splash) { $splash.Close(); $splash = $null }
        $wdLog = Join-Path $dataDir 'logs\watchdog.log'
        if ($Headless) {
            Status "ready $url"
            if ($mode -eq 'sudah-jalan') { Status 'borrowed' }
            # Tunggu sinyal stop; cek /api/health tiap 5 menit (Invoke-Watchdog).
            $nextCheck = (Get-Date).AddMinutes(5)
            while (-not (Test-StopSignal)) {
                Start-Sleep -Milliseconds 500
                if ((Get-Date) -ge $nextCheck) { $nextCheck = (Get-Date).AddMinutes(5); Invoke-Watchdog }
            }
            Say 'Sinyal stop diterima.'
        } else {
            Say "Membuka jendela aplikasi: $url"
            $app = Start-Process -FilePath $browser -ArgumentList $appArgs -PassThru
            $null = $app.Handle
            # Watchdog hanya selama jendela terbuka.
            while (-not $app.WaitForExit(300000)) { Invoke-Watchdog }
            Say 'Jendela aplikasi ditutup.'
        }
    }
} finally {
    if ($splash) { try { $splash.Close() } catch { } }
    Status 'stopping'
    if ($serverProc) {
        # Hanya yang dinyalakan launcher ini. -Headless mengabaikan -KeepTerminals (D2).
        Stop-OwnedServer $serverProc ($Headless -or -not $KeepTerminals)
    }
    if ($Headless) { Remove-Item $stopFile -ErrorAction SilentlyContinue }
    try { $mutex.ReleaseMutex() } catch { }
    Status 'stopped'
}
