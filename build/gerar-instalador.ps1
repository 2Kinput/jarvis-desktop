# Gera o instalador completo do Jarvis em ..\..\dist
#   1) monta a pasta com app + Python + Ollama + modelos (montar.ps1)
#   2) compila o instalador com o Inno Setup (jarvis.iss)
$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'montar.ps1')
$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup não encontrado. Instale com: winget install JRSoftware.InnoSetup' }
Push-Location $PSScriptRoot
& $iscc /Q jarvis.iss
Pop-Location
Get-ChildItem (Join-Path $PSScriptRoot '..\..\dist') | Format-Table Name, @{n = 'MB'; e = { [math]::Round($_.Length / 1MB) } }
