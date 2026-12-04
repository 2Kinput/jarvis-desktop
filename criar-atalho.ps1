# Cria o atalho "Jarvis" na Área de Trabalho e no Menu Iniciar.
$app = $PSScriptRoot
$exe = Join-Path $app 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $exe)) { Write-Host 'Rode "npm install" nesta pasta primeiro.'; exit 1 }
$sh = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'))) {
    $lnk = $sh.CreateShortcut((Join-Path $dir 'Jarvis.lnk'))
    $lnk.TargetPath = $exe
    $lnk.Arguments = "`"$app`""
    $lnk.WorkingDirectory = $app
    $lnk.IconLocation = (Join-Path $app 'assets\icon.ico')
    $lnk.Description = 'Jarvis — assistente pessoal (OpenJarvis)'
    $lnk.Save()
    Write-Host "Atalho criado: $dir\Jarvis.lnk"
}
