# Processo de fala persistente do Jarvis.
# Lê pedidos JSON (um por linha) no stdin e responde no stdout:
#   {"id":"t1","cmd":"list"}                                  -> t1|LIST|<json base64>
#   {"id":"t2","cmd":"synth","voice":"Microsoft Daniel","rate":1.2,"pitch":1.0,"b64":"..."}  -> t2|<caminho do wav>
# Usa as vozes do Windows (Windows.Media.SpeechSynthesis): todas as vozes instaladas
# em Configurações > Hora e idioma > Fala aparecem aqui automaticamente.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(-1) | Out-Null; $task.Result }

$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$dir = Join-Path $env:TEMP 'jarvis-tts'
New-Item -ItemType Directory -Force $dir | Out-Null

function Get-Voices {
    [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | ForEach-Object {
        [pscustomobject]@{ name = $_.DisplayName; lang = $_.Language; gender = [string]$_.Gender }
    }
}
function Pick-Voice([string]$name) {
    $all = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices
    $v = $all | Where-Object { $_.DisplayName -eq $name } | Select-Object -First 1
    if (-not $v) { $v = $all | Where-Object { $_.Language -eq 'pt-BR' -and [string]$_.Gender -eq 'Male' } | Select-Object -First 1 }
    if (-not $v) { $v = $all | Where-Object { $_.Language -like 'pt*' } | Select-Object -First 1 }
    if (-not $v) { $v = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::DefaultVoice }
    return $v
}

[Console]::Out.WriteLine('ready|ok'); [Console]::Out.Flush()
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $id = 'x'
    try {
        $req = $line | ConvertFrom-Json
        $id = [string]$req.id
        if ($req.cmd -eq 'list') {
            $json = @(Get-Voices) | ConvertTo-Json -Compress
            if (-not $json.StartsWith('[')) { $json = "[$json]" }
            [Console]::Out.WriteLine($id + '|LIST|' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
        } else {
            $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($req.b64))
            $synth.Voice = Pick-Voice ([string]$req.voice)
            $rate = [double]$req.rate; if ($rate -le 0) { $rate = 1 }
            $synth.Options.SpeakingRate = [Math]::Max(0.5, [Math]::Min(6.0, $rate))
            $pitch = [double]$req.pitch; if ($pitch -le 0) { $pitch = 1 }
            try { $synth.Options.AudioPitch = [Math]::Max(0.0, [Math]::Min(2.0, $pitch)) } catch {}
            $stream = Await ($synth.SynthesizeTextToStreamAsync($text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
            $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
            $size = [uint32]$stream.Size
            $null = Await ($reader.LoadAsync($size)) ([uint32])
            $bytes = New-Object byte[] $size
            $reader.ReadBytes($bytes)
            $reader.Dispose(); $stream.Dispose()
            $file = Join-Path $dir ($id + '.wav')
            [IO.File]::WriteAllBytes($file, $bytes)
            [Console]::Out.WriteLine($id + '|' + $file)
        }
    } catch {
        [Console]::Out.WriteLine($id + '|ERR|' + ($_.Exception.Message -replace '[\r\n|]', ' '))
    }
    [Console]::Out.Flush()
}
