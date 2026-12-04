# Monta a pasta completa do Jarvis (app + Python + Ollama + modelos) em ..\..\build\Jarvis
# Uso: powershell -ExecutionPolicy Bypass -File montar.ps1
$ErrorActionPreference = 'Stop'
$root    = Resolve-Path (Join-Path $PSScriptRoot '..\..')          # jarvis-IA
$appSrc  = Join-Path $root 'jarvis-desktop'
$ojSrc   = Join-Path $root 'OpenJarvis'
$out     = Join-Path $root 'build\Jarvis'
$rt      = Join-Path $out 'runtime'
$pyHome  = (Get-Content (Join-Path $ojSrc '.venv\pyvenv.cfg') | Where-Object { $_ -like 'home*' }) -replace '^home\s*=\s*', ''
$ollama  = Join-Path $env:LOCALAPPDATA 'Programs\Ollama'
function Step($m) { Write-Host "== $m" -ForegroundColor Cyan }
function Copy-Dir($from, $to, [string[]]$excludeDirs = @()) {
    $args = @($from, $to, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:1', '/W:1')
    if ($excludeDirs.Count) { $args += '/XD'; $args += $excludeDirs }
    robocopy @args | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy falhou ($LASTEXITCODE): $from" }
}

if (Test-Path $out) { Step 'limpando build anterior'; Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force $rt | Out-Null

Step 'Electron (Jarvis.exe)'
Copy-Dir (Join-Path $appSrc 'node_modules\electron\dist') $out
Rename-Item (Join-Path $out 'electron.exe') 'Jarvis.exe'
Remove-Item (Join-Path $out 'resources\default_app.asar') -ErrorAction SilentlyContinue
$appDir = Join-Path $out 'resources\app'
New-Item -ItemType Directory -Force $appDir | Out-Null
foreach ($f in 'package.json','main.js','preload.js','preload-mascot.js','tts-worker.ps1') { Copy-Item (Join-Path $appSrc $f) $appDir }
foreach ($d in 'renderer','mascot','assets') { Copy-Dir (Join-Path $appSrc $d) (Join-Path $appDir $d) }
# ícone e nome no Jarvis.exe
Push-Location $appSrc
node -e "require('rcedit').rcedit(process.argv[1], { icon: process.argv[2], 'version-string': { ProductName: 'Jarvis', FileDescription: 'Jarvis - assistente pessoal', CompanyName: 'Jarvis' }, 'file-version': '1.0.0', 'product-version': '1.0.0' }).then(() => console.log('icone ok'))" (Join-Path $out 'Jarvis.exe') (Join-Path $appSrc 'assets\icon.ico')
Pop-Location

Step "Python portátil ($pyHome)"
$py = Join-Path $rt 'python'
Copy-Dir $pyHome $py @((Join-Path $pyHome 'Lib\site-packages'), (Join-Path $pyHome 'Scripts'), 'Doc', 'include', 'libs', 'Tools', 'tcl', 'test', '__pycache__', 'idlelib', 'tkinter', 'turtledemo')
Remove-Item (Join-Path $py 'Lib\test') -Recurse -Force -ErrorAction SilentlyContinue
Step 'pacotes do OpenJarvis (site-packages do .venv)'
$sp = Join-Path $py 'Lib\site-packages'
Copy-Dir (Join-Path $ojSrc '.venv\Lib\site-packages') $sp @('__pycache__')
Remove-Item (Join-Path $sp '_editable_impl_openjarvis.pth') -Force
Copy-Dir (Join-Path $ojSrc 'src\openjarvis') (Join-Path $sp 'openjarvis') @('__pycache__')
# runtime do Visual C++ ao lado do python.exe (para quem não tem o pacote instalado)
foreach ($dll in 'msvcp140.dll','msvcp140_1.dll','msvcp140_2.dll','vcruntime140.dll','vcruntime140_1.dll','concrt140.dll','vcomp140.dll') {
    $s = Join-Path $env:WINDIR "System32\$dll"
    if ((Test-Path $s) -and -not (Test-Path (Join-Path $py $dll))) { Copy-Item $s $py }
}

Step 'Ollama (CPU + Vulkan, sem bibliotecas NVIDIA/AMD)'
$ol = Join-Path $rt 'ollama'
Copy-Dir $ollama $ol @('cuda_v12', 'cuda_v13', 'rocm_v7_1', 'rocm', 'cuda_v11')
Remove-Item (Join-Path $ol 'unins000.*'), (Join-Path $ol 'ollama app.exe') -Force -ErrorAction SilentlyContinue

Step 'modelo de IA (qwen3.5:2b)'
Copy-Dir (Join-Path $env:USERPROFILE '.ollama\models') (Join-Path $rt 'models')

Step 'modelo do Whisper (base)'
Copy-Dir (Join-Path $env:USERPROFILE '.cache\huggingface\hub\models--Systran--faster-whisper-base') (Join-Path $rt 'hf\models--Systran--faster-whisper-base')

$size = (Get-ChildItem $out -Recurse -File | Measure-Object Length -Sum).Sum / 1GB
Write-Host ("Pronto: {0}  ({1:N2} GB)" -f $out, $size) -ForegroundColor Green
