# T15-0 spike: bundel TradeDesk dengan Python 3.14.7 embeddable. Hasil di out/ (tidak di-commit).
# Pakai: powershell -ExecutionPolicy Bypass -File build.ps1
$ErrorActionPreference = 'Stop'
$here  = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo  = (Resolve-Path (Join-Path $here '..\..')).Path
$cache = Join-Path $here '.cache'
$out   = Join-Path $here 'out'
$ver   = '3.14.7'
$zipName = "python-$ver-embed-amd64.zip"
$url   = "https://www.python.org/ftp/python/$ver/$zipName"
# Halaman rilis python.org tidak menampilkan hash untuk berkas ini (hanya .sigstore); hash di bawah dihitung dari unduhan 2026-11-20 (TOFU) dan dipaku.
$sha256 = 'd297e5ff019966817ad8502465176139f2d3d840fa4ed84b13bed399a6ab1f15'
$venvPy = Join-Path $repo 'backend\.venv\Scripts\python.exe'

New-Item -ItemType Directory -Force $cache | Out-Null
$zip = Join-Path $cache $zipName
if (-not (Test-Path $zip)) { Invoke-WebRequest $url -OutFile $zip }
$h = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
if ($h -ne $sha256) { throw "SHA256 tidak cocok: $h" }

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
$rt = Join-Path $out 'runtime'
New-Item -ItemType Directory -Force $rt | Out-Null
Expand-Archive $zip $rt
# _pth: path paket + backend (bersaudara dengan runtime), import site aktif.
@('python314.zip', '.', 'Lib\site-packages', '..\backend', 'import site') | Set-Content (Join-Path $rt 'python314._pth') -Encoding ascii

# Paket runtime saja (tanpa dev), dari dependencies pyproject.
$sp = Join-Path $rt 'Lib\site-packages'
New-Item -ItemType Directory -Force $sp | Out-Null
$deps = & $venvPy -c "import tomllib;print('\n'.join(tomllib.load(open(r'$repo\backend\pyproject.toml','rb'))['project']['dependencies']))"
$req = Join-Path $cache 'requirements.txt'
$deps | Set-Content $req -Encoding ascii
& $venvPy -m pip install --target $sp --no-compile -r $req
if ($LASTEXITCODE) { throw 'pip gagal' }

# Kode + frontend + shared (tata letak mirip repo).
$be = Join-Path $out 'backend'
New-Item -ItemType Directory -Force $be | Out-Null
Copy-Item (Join-Path $repo 'backend\tradedesk') $be -Recurse
Get-ChildItem $be -Recurse -Directory -Filter __pycache__ | Remove-Item -Recurse -Force
Copy-Item (Join-Path $repo 'backend\launch-desktop.ps1') $be
New-Item -ItemType Directory -Force (Join-Path $out 'frontend') | Out-Null
Copy-Item (Join-Path $repo 'frontend\dist') (Join-Path $out 'frontend\dist') -Recurse
New-Item -ItemType Directory -Force (Join-Path $out 'shared') | Out-Null
Copy-Item (Join-Path $repo 'shared\mt5_specs.json') (Join-Path $out 'shared')
Write-Host "Selesai: $out"
