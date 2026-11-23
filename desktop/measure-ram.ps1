# T16-2: ukur RAM Forge per jenis proses (hanya keturunan Forge.exe, jadi python/webview lain di PC tidak ikut terhitung).
# Pakai: powershell -ExecutionPolicy Bypass -File desktop\measure-ram.ps1 [-Label baseline] [-Out hasil.json]
# Kolom: PWS = private working set (RAM nyata yang hanya dipakai proses itu; sama dengan kolom Memory di Task Manager),
#        WS = working set (menghitung halaman bersama dua kali), Private = private bytes (termasuk yang dipesan tapi belum disentuh).
param([string]$Label = '', [string]$Out = '', [int]$RootPid = 0)
$ErrorActionPreference = 'Stop'
$all = Get-CimInstance Win32_Process
if ($RootPid -le 0) {
  $root = $all | Where-Object { $_.Name -eq 'Forge.exe' } | Select-Object -First 1
  if (-not $root) { throw 'Forge.exe tidak berjalan' }
  $RootPid = [int]$root.ProcessId
}
# Kumpulkan semua keturunan (anak, cucu, ...).
$ids = New-Object 'System.Collections.Generic.HashSet[int]'
[void]$ids.Add($RootPid)
$grew = $true
while ($grew) {
  $grew = $false
  foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId) -and -not $ids.Contains([int]$p.ProcessId)) { [void]$ids.Add([int]$p.ProcessId); $grew = $true } }
}
$perf = @{}
foreach ($x in (Get-CimInstance Win32_PerfFormattedData_PerfProc_Process)) { $perf[[int]$x.IDProcess] = [double]$x.WorkingSetPrivate }
$rows = foreach ($id in $ids) {
  $gp = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($gp) { [pscustomobject]@{ Name = $gp.ProcessName; PidN = $id; WS = [math]::Round($gp.WorkingSet64 / 1MB, 1); Private = [math]::Round($gp.PrivateMemorySize64 / 1MB, 1); PWS = [math]::Round($perf[$id] / 1MB, 1) } }
}
$groups = $rows | Group-Object Name | ForEach-Object {
  [pscustomobject]@{ Jenis = $_.Name; Jumlah = $_.Count; PWS_MB = [math]::Round(($_.Group | Measure-Object PWS -Sum).Sum, 1); WS_MB = [math]::Round(($_.Group | Measure-Object WS -Sum).Sum, 1); Private_MB = [math]::Round(($_.Group | Measure-Object Private -Sum).Sum, 1) }
} | Sort-Object WS_MB -Descending
# terminal MT5 (bukan milik Forge tetapi dipakai bersama): ikut dilaporkan terpisah dari total Forge.
$forgeGroups = $groups | Where-Object { $_.Jenis -ne 'terminal64' -and $_.Jenis -ne 'powershell' }
$tot = [pscustomobject]@{ PWS_MB = [math]::Round(($forgeGroups | Measure-Object PWS_MB -Sum).Sum, 1); WS_MB = [math]::Round(($forgeGroups | Measure-Object WS_MB -Sum).Sum, 1); Private_MB = [math]::Round(($forgeGroups | Measure-Object Private_MB -Sum).Sum, 1) }
if ($Label) { Write-Host "== $Label ==" }
$groups | Format-Table -AutoSize | Out-String | Write-Host
$withPs = [math]::Round((($groups | Where-Object { $_.Jenis -ne 'terminal64' } | Measure-Object PWS_MB -Sum).Sum), 1)
Write-Host ("TOTAL Forge (tanpa terminal64/powershell): PWS {0} MB, WS {1} MB, Private {2} MB" -f $tot.PWS_MB, $tot.WS_MB, $tot.Private_MB)
Write-Host ("TOTAL termasuk powershell peluncur (tanpa terminal64): PWS {0} MB" -f $withPs)
if ($Out) { [pscustomobject]@{ label = $Label; groups = $groups; total = $tot; total_with_powershell_pws = $withPs } | ConvertTo-Json -Depth 4 | Set-Content $Out -Encoding utf8 }
