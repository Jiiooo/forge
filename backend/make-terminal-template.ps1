# Membuat template terminal MT5 portable bersih (tanpa login akun lama) untuk alur "Tambah akun" Tahap 7.
# Sumber hanya DIBACA. Tujuan harus folder baru.
#   powershell -ExecutionPolicy Bypass -File backend\make-terminal-template.ps1 -DryRun
#   powershell -ExecutionPolicy Bypass -File backend\make-terminal-template.ps1
param(
    [string]$Source = 'D:\MT5\exness-demo-1',
    [string]$Dest = 'D:\MT5\_template',
    [switch]$DryRun,
    [string[]]$ForbiddenLogins = @('10000001', '10000002')
)
$ErrorActionPreference = 'Stop'

function Full([string]$p) { [IO.Path]::GetFullPath($p).TrimEnd('\') }
$src = Full $Source
$dst = Full $Dest
if (-not (Test-Path (Join-Path $src 'terminal64.exe'))) { Write-Error "Sumber tidak memuat terminal64.exe: $src"; exit 2 }
if ($dst -ieq $src) { Write-Error 'Dest sama dengan Source'; exit 2 }
if ($dst.StartsWith($src + '\', [StringComparison]::OrdinalIgnoreCase)) { Write-Error 'Dest berada di dalam Source'; exit 2 }
if (Test-Path $dst) { Write-Error "Dest sudah ada, tidak ditimpa: $dst"; exit 2 }

# Dikecualikan: identitas/riwayat akun lama dan data berat yang dibuat ulang terminal.
$xd = @('Bases', 'logs', 'Tester', 'MQL5\Logs', 'Profiles\Charts') | % { Join-Path $src $_ }
$xf = @('accounts.dat') | % { Join-Path $src "Config\$_" }
# Salin lalu kosongkan kunci ini (common.ini menyimpan login terakhir).
$blankKeys = @('Login', 'Server')

function SizeMB($paths) {
    $total = 0
    Get-ChildItem $src -Recurse -File -Force -EA 0 | % {
        $f = $_.FullName
        $skip = $false
        foreach ($d in $xd) { if ($f.StartsWith($d + '\', [StringComparison]::OrdinalIgnoreCase)) { $skip = $true } }
        if ($xf -contains $f) { $skip = $true }
        if (-not $skip) { $total += $_.Length }
    }
    [math]::Round($total / 1MB, 1)
}

Write-Output "Sumber : $src"
Write-Output "Tujuan : $dst"
Write-Output 'Dikecualikan (folder):'; $xd | % { Write-Output "  $_" }
Write-Output 'Dikecualikan (file):'; $xf | % { Write-Output "  $_" }
Write-Output "Dikosongkan di Config\common.ini: $($blankKeys -join ', ')"
Write-Output "Perkiraan ukuran template: $(SizeMB) MB"
if ($DryRun) { Write-Output 'DryRun: tidak ada yang disalin.'; exit 0 }

$args2 = @($src, $dst, '/E', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/XD') + $xd + @('/XF') + $xf
& robocopy @args2 | Out-Null
if ($LASTEXITCODE -ge 8) { Write-Error "robocopy gagal (kode $LASTEXITCODE)"; exit 3 }
$global:LASTEXITCODE = 0

$ini = Join-Path $dst 'Config\common.ini'
if (Test-Path $ini) {
    $lines = Get-Content $ini -Encoding Unicode
    $out = foreach ($l in $lines) {
        $hit = $false
        foreach ($k in $blankKeys) { if ($l -match "^$k\s*=") { "$k="; $hit = $true; break } }
        if (-not $hit) { $l }
    }
    # MT5 membaca UTF-16 LE dengan BOM
    [IO.File]::WriteAllLines($ini, [string[]]$out, (New-Object Text.UnicodeEncoding($false, $true)))
}

# Pemeriksaan akhir: tak ada login lama (ASCII atau UTF-16, teks atau biner).
$bad = @()
Get-ChildItem $dst -Recurse -File -Force | % {
    $b = [IO.File]::ReadAllBytes($_.FullName)
    foreach ($e in @([Text.Encoding]::ASCII, [Text.Encoding]::Unicode)) {
        $t = $e.GetString($b)
        foreach ($p in $ForbiddenLogins) { if ($t.Contains($p)) { $bad += "$($_.FullName) ($p)" } }
    }
}
if ($bad.Count -gt 0) {
    Write-Output 'GAGAL: template masih memuat login lama:'; $bad | Sort-Object -Unique | % { Write-Output "  $_" }
    exit 4
}
Write-Output "OK: template dibuat, ukuran $(
    [math]::Round(((Get-ChildItem $dst -Recurse -File -Force | Measure-Object Length -Sum).Sum) / 1MB, 1)) MB, tidak ada login lama."
exit 0
