# T15-0: jalankan server uji dari bundel di port 8782 dengan data scratch. Pakai: run-test.ps1 -Scratch <folder> -Password <uji>
param([Parameter(Mandatory)][string]$Scratch, [Parameter(Mandatory)][string]$Password)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $here 'out'; $py = Join-Path $out 'runtime\python.exe'
New-Item -ItemType Directory -Force $Scratch | Out-Null
@'
[{"id":"exness-demo-1","broker":"Exness","login":10000001,"server":"Exness-MT5Trial7","terminal_path":"D:/MT5/exness-demo-1/terminal64.exe"}]
'@ | Set-Content (Join-Path $Scratch 'accounts.json') -Encoding ascii
$env:TRADEDESK_PORT = '8782'
$env:TRADEDESK_DB = Join-Path $Scratch 'tradedesk.db'
$env:TRADEDESK_ACCOUNTS = Join-Path $Scratch 'accounts.json'
$env:TRADEDESK_METRICS = Join-Path $Scratch 'metrics'
$env:TRADEDESK_FRONTEND = Join-Path $out 'frontend\dist'
Remove-Item Env:TRADEDESK_ALLOW_REAL -ErrorAction SilentlyContinue
Push-Location $Scratch   # cwd di luar repo
& $py -I -c "from tradedesk.auth import Auth; from tradedesk.registry import Registry; from tradedesk.config import Settings; r=Registry(Settings().db_path); Auth(r).set_password('$Password'); r.close()"
$sw = [Diagnostics.Stopwatch]::StartNew()
$p = Start-Process $py -ArgumentList '-I','-m','tradedesk.api' -WorkingDirectory $Scratch -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $Scratch 'out.log') -RedirectStandardError (Join-Path $Scratch 'err.log')
"server PID $($p.Id)"
$ok = $null
while ($sw.Elapsed.TotalSeconds -lt 60) {
    try { $h = Invoke-RestMethod http://127.0.0.1:8782/api/health -TimeoutSec 2; $ok = $sw.Elapsed.TotalSeconds; break } catch { Start-Sleep -Milliseconds 100 }
}
"health ok setelah {0:N2} dtk: {1}" -f $ok, ($h | ConvertTo-Json -Compress)
Pop-Location
