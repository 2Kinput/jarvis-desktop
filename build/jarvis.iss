; Instalador completo do Jarvis: app + Python (OpenJarvis) + Ollama + modelo de IA + Whisper.
; Gera: dist\Jarvis-Setup.exe + dist\Jarvis-Setup-*.bin (mantenha todos juntos na mesma pasta).
; Compilar: ISCC.exe jarvis.iss   (rode antes o montar.ps1)

#define AppName "Jarvis"
#define AppVersion "1.0.0"
#define Src "..\..\build\Jarvis"

[Setup]
AppId={{6E0B7C1E-4C55-4E0F-9A44-7A1D1A7A2B10}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Jarvis
DefaultDirName={localappdata}\Programs\Jarvis
DefaultGroupName=Jarvis
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\..\dist
OutputBaseFilename=Jarvis-Setup
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\Jarvis.exe
UninstallDisplayName=Jarvis — assistente pessoal
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=no
LZMANumBlockThreads=4
DiskSpanning=yes
DiskSliceSize=1900000000
ExtraDiskSpaceRequired=200000000
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Messages]
pt.WelcomeLabel2=Este assistente vai instalar o [name/ver] no seu computador.%n%nTudo já vem incluído: o assistente de IA, o modelo de linguagem, o reconhecimento de voz e as vozes. Não é preciso instalar mais nada.%n%nEspaço necessário: cerca de 4 GB.

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na Área de Trabalho"; GroupDescription: "Atalhos:"
Name: "startup"; Description: "Iniciar o Jarvis junto com o Windows"; GroupDescription: "Inicialização:"; Flags: unchecked

[Files]
; modelos já são comprimidos: copiados sem recompressão (mais rápido)
Source: "{#Src}\runtime\models\*"; DestDir: "{app}\runtime\models"; Flags: ignoreversion recursesubdirs createallsubdirs nocompression
Source: "{#Src}\*"; DestDir: "{app}"; Excludes: "\runtime\models"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Jarvis"; Filename: "{app}\Jarvis.exe"; WorkingDir: "{app}"; Comment: "Jarvis — assistente pessoal"
Name: "{autodesktop}\Jarvis"; Filename: "{app}\Jarvis.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "Jarvis"; ValueData: """{app}\Jarvis.exe"""; Flags: uninsdeletevalue; Tasks: startup

[Run]
Filename: "{app}\Jarvis.exe"; Description: "Abrir o Jarvis agora"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /T /IM Jarvis.exe"; Flags: runhidden; RunOnceId: "KillJarvis"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\runtime"
Type: filesandordirs; Name: "{app}"

[Code]
// Fecha o Jarvis (e o servidor/Ollama dele) antes de atualizar
function PrepareToInstall(var NeedsRestart: Boolean): String;
var Code: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM Jarvis.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;
