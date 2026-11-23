# T15-3: susun desktop/bundle/ (runtime Python embeddable + backend + frontend/dist + shared) lalu bangun installer NSIS.
# Pakai (dari mana saja): powershell -ExecutionPolicy Bypass -File desktop\build-bundle.ps1 [-SkipFrontend] [-SkipInstaller] [-NoCompile]
# Hasil: desktop\src-tauri\target\release\bundle\nsis\Forge_<versi>_x64-setup.exe (tidak di-commit).
param([switch]$SkipFrontend, [switch]$SkipInstaller, [switch]$NoCompile)
$ErrorActionPreference = 'Stop'
$here  = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo  = (Resolve-Path (Join-Path $here '..')).Path
$cache = Join-Path $here '.cache'
$out   = Join-Path $here 'bundle'
$ver   = '3.14.7'
$zipName = "python-$ver-embed-amd64.zip"
$url   = "https://www.python.org/ftp/python/$ver/$zipName"
# TOFU: python.org hanya menyediakan .sigstore untuk berkas ini (belum diverifikasi, lihat TODOS). Hash dihitung dari unduhan 2026-11-20 dan dipaku.
$sha256 = 'd297e5ff019966817ad8502465176139f2d3d840fa4ed84b13bed399a6ab1f15'
$venvPy = Join-Path $repo 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy)) { throw "venv backend tidak ada: $venvPy" }

if (-not $SkipFrontend) {
  Push-Location (Join-Path $repo 'frontend'); try { npm run build; if ($LASTEXITCODE) { throw 'npm run build gagal' } } finally { Pop-Location }
}
if (-not (Test-Path (Join-Path $repo 'frontend\dist\index.html'))) { throw 'frontend\dist belum dibangun' }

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

# Dependensi runtime saja (tanpa dev) dari pyproject.
$sp = Join-Path $rt 'Lib\site-packages'
New-Item -ItemType Directory -Force $sp | Out-Null
$deps = & $venvPy -c "import tomllib;print('\n'.join(tomllib.load(open(r'$repo\backend\pyproject.toml','rb'))['project']['dependencies']))"
$req = Join-Path $cache 'requirements.txt'
$deps | Set-Content $req -Encoding ascii
& $venvPy -m pip install --target $sp --no-compile --disable-pip-version-check -r $req
if ($LASTEXITCODE) { throw 'pip gagal' }

# Kode + launcher + frontend + shared.
$be = Join-Path $out 'backend'
New-Item -ItemType Directory -Force $be | Out-Null
Copy-Item (Join-Path $repo 'backend\forge') $be -Recurse
foreach ($f in 'launch-desktop.ps1', 'run-tailscale.ps1', 'forge.ico') { Copy-Item (Join-Path $repo "backend\$f") $be }
New-Item -ItemType Directory -Force (Join-Path $out 'frontend') | Out-Null
Copy-Item (Join-Path $repo 'frontend\dist') (Join-Path $out 'frontend\dist') -Recurse
New-Item -ItemType Directory -Force (Join-Path $out 'shared') | Out-Null
Copy-Item (Join-Path $repo 'shared\mt5_specs.json') (Join-Path $out 'shared')
Copy-Item (Join-Path $repo 'shared\timeframes.json') (Join-Path $out 'shared')

# Pangkas: bin/, tests/ paket, cache, stub tipe.
Remove-Item (Join-Path $sp 'bin') -Recurse -Force -ErrorAction SilentlyContinue
Get-ChildItem $sp -Recurse -Directory -Filter tests | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
Get-ChildItem $out -Recurse -Directory -Filter __pycache__ | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
Get-ChildItem $out -Recurse -File -Filter *.pyi | Remove-Item -Force
if (-not $NoCompile) {
  & (Join-Path $rt 'python.exe') -I -m compileall -q $sp $be
  if ($LASTEXITCODE) { throw 'compileall gagal' }
}
$mb = [math]::Round(((Get-ChildItem $out -Recurse -File | Measure-Object Length -Sum).Sum) / 1MB, 1)
Write-Host "Bundel siap: $out ($mb MB)"

if (-not $SkipInstaller) {
  Push-Location $here; try { npm run tauri build; if ($LASTEXITCODE) { throw 'npm run tauri build gagal' } } finally { Pop-Location }
  Get-ChildItem (Join-Path $here 'src-tauri\target\release\bundle\nsis') -Filter *.exe | ForEach-Object { Write-Host ("Installer: {0} ({1} MB)" -f $_.FullName, [math]::Round($_.Length / 1MB, 1)) }
}
