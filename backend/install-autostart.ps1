# Pasang autostart TradeDesk di PC ini (T6-1, Tahap 6A). Jalankan sebagai Administrator (kecuali -DryRun).
#   powershell -ExecutionPolicy Bypass -File .\install-autostart.ps1 [-DryRun] [-Uninstall]
#   -DryRun     cetak semua task/perintah/nilai daya tanpa mengubah apa pun (tanpa admin)
#   -Uninstall  hapus 3 task dan kembalikan timeout tidur/hibernasi AC dari autostart-power-backup.json
# Task berjalan di sesi desktop pengguna (BUKAN service) karena terminal MT5 butuh desktop. Panduan: docs\autostart.md
param([switch]$DryRun, [switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$backend = $PSScriptRoot
$user = "$env:USERDOMAIN\$env:USERNAME"
$ps = 'conhost.exe'  # --headless: tanpa jendela konsol yang berkedip
$backupFile = Join-Path $backend 'autostart-power-backup.json'
$tasks = @('TradeDesk', 'TradeDesk-watchdog', 'TradeDesk-lock')

function Say([string]$m) { if ($DryRun) { Write-Host "[DryRun] $m" } else { Write-Host $m } }

if (-not $DryRun) {
    $admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $admin) { Write-Error 'Jalankan PowerShell sebagai Administrator (atau pakai -DryRun untuk melihat rencananya).'; exit 1 }
}

# powercfg: nilai bertitik dua berbentuk 0x.. di akhir baris; AC = yang kedua dari belakang (tidak bergantung bahasa Windows).
function Get-AcMinutes([string]$alias) {
    $hex = @(& powercfg.exe /q SCHEME_CURRENT SUB_SLEEP $alias | Select-String -Pattern ':\s*0x([0-9a-fA-F]+)\s*$' |
        ForEach-Object { $_.Matches[0].Groups[1].Value })
    if ($hex.Count -lt 2) { throw "Gagal membaca powercfg $alias" }
    [int]([Convert]::ToInt64($hex[$hex.Count - 2], 16) / 60)
}

if ($Uninstall) {
    foreach ($t in $tasks) {
        Say "hapus task $t"
        if (-not $DryRun) { Unregister-ScheduledTask -TaskName $t -Confirm:$false -ErrorAction SilentlyContinue }
    }
    if (Test-Path $backupFile) {
        $b = Get-Content $backupFile -Raw | ConvertFrom-Json
        Say "powercfg /change standby-timeout-ac $($b.standby_timeout_ac)"
        Say "powercfg /change hibernate-timeout-ac $($b.hibernate_timeout_ac)"
        if (-not $DryRun) {
            & powercfg.exe /change standby-timeout-ac $b.standby_timeout_ac
            & powercfg.exe /change hibernate-timeout-ac $b.hibernate_timeout_ac
            Remove-Item $backupFile
        }
    } else { Write-Warning 'autostart-power-backup.json tidak ada: pengaturan daya tidak dikembalikan.' }
    Say 'Matikan Autologon sendiri (Sysinternals Autologon -> Disable) bila tidak dipakai lagi.'
    return
}

$runTs = Join-Path $backend 'run-tailscale.ps1'
$wd = Join-Path $backend 'watchdog.ps1'
$actMain = "--headless powershell.exe -WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -File `"$runTs`""
$actWd = "--headless powershell.exe -WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -File `"$wd`""
$actLock = 'user32.dll,LockWorkStation'

Say "pengguna task: $user (logon interaktif, run only when user is logged on, bukan service)"
Say "task TradeDesk          : at logon $user | $ps $actMain | working dir $backend | restart tiap 1 menit x999 | tanpa batas waktu | IgnoreNew"
Say "task TradeDesk-watchdog : at logon (tunda 2 menit) + ulang tiap 5 menit | $ps $actWd | working dir $backend"
Say "task TradeDesk-lock     : at logon, tunda 60 dtk | rundll32.exe $actLock"
Say "daya AC: standby-timeout-ac 0 dan hibernate-timeout-ac 0 (nilai lama dicatat ke $backupFile; tidak ditimpa bila sudah ada)"

# Cek autologon (hanya baca; skrip ini tidak pernah menulis registry)
$al = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' -ErrorAction SilentlyContinue).AutoAdminLogon
if ($al -ne '1') {
    Write-Warning 'Autologon BELUM aktif (AutoAdminLogon != 1). Tanpa itu, TradeDesk baru jalan setelah Anda login manual. Lihat docs\autostart.md (Sysinternals Autologon).'
} else { Write-Host 'Autologon aktif (AutoAdminLogon=1).' }

if ($DryRun) { Write-Host '[DryRun] selesai: tidak ada yang diubah.'; return }

$trg = New-ScheduledTaskTrigger -AtLogOn -User $user
$prin = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$zero = New-TimeSpan -Seconds 0

$setMain = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit $zero -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'TradeDesk' -Force -Principal $prin -Trigger $trg -Settings $setMain `
    -Action (New-ScheduledTaskAction -Execute $ps -Argument $actMain -WorkingDirectory $backend) | Out-Null

$trgWd = New-ScheduledTaskTrigger -AtLogOn -User $user
$trgWd.Repetition = (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)).Repetition
$trgWd.Delay = 'PT2M'
$setWd = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'TradeDesk-watchdog' -Force -Principal $prin -Trigger $trgWd -Settings $setWd `
    -Action (New-ScheduledTaskAction -Execute $ps -Argument $actWd -WorkingDirectory $backend) | Out-Null

$trgLock = New-ScheduledTaskTrigger -AtLogOn -User $user
$trgLock.Delay = 'PT1M'
Register-ScheduledTask -TaskName 'TradeDesk-lock' -Force -Principal $prin -Trigger $trgLock `
    -Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries) `
    -Action (New-ScheduledTaskAction -Execute 'rundll32.exe' -Argument $actLock) | Out-Null

if (-not (Test-Path $backupFile)) {
    $old = [ordered]@{ standby_timeout_ac = (Get-AcMinutes 'STANDBYIDLE'); hibernate_timeout_ac = (Get-AcMinutes 'HIBERNATEIDLE') }
    $old | ConvertTo-Json | Set-Content -Path $backupFile -Encoding UTF8
    Write-Host ('Nilai daya lama dicatat: ' + ($old | ConvertTo-Json -Compress))
}
& powercfg.exe /change standby-timeout-ac 0
& powercfg.exe /change hibernate-timeout-ac 0
Write-Host 'Terpasang: TradeDesk, TradeDesk-watchdog, TradeDesk-lock. Cek di Task Scheduler. Uji: restart PC (docs\autostart.md).'
