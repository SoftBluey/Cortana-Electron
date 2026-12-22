param([Parameter(Mandatory = $true)][string]$OutputPath)

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json

if ($request.bundledEva) {
    # A private SAPI token for this process only. Never change the system voice list.
    $root = Join-Path $PSScriptRoot 'voice\eva'
    Add-Type -Path (Join-Path $root 'EvaToken.cs')
    $token = [EvaToken]::Create((Join-Path $root 'model'))
    $speaker = New-Object -ComObject SAPI.SpVoice
    $file = New-Object -ComObject SAPI.SpFileStream
    $file.Format.Type = 18 # SAFT16kHz16BitMono
    $file.Open($OutputPath, 3, $false)
    try {
        $speaker.AllowAudioOutputFormatChangesOnNextSet = $false
        $speaker.AudioOutputStream = $file
        $speaker.Voice = $token
        if ($speaker.Voice.Id -ne 'CortanaElectron_Eva_enUS') { throw 'Eva token unavailable' }
        if ($request.pitch -eq 1) {
            [void]$speaker.Speak([string]$request.text, 16) # SPF_IS_NOT_XML
        } else {
            $pitch = [int][Math]::Round(10 * ($request.pitch - 1))
            $text = [Security.SecurityElement]::Escape([string]$request.text)
            [void]$speaker.Speak(('<pitch absmiddle="{0}">{1}</pitch>' -f $pitch, $text), 136)
        }
    } finally { $file.Close() }
    return
}

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$synthType = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]
$streamType = [Windows.Media.SpeechSynthesis.SpeechSynthesisStream, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

# Chromium can append a localized language label to a Windows voice name.
function Test-VoiceName([string]$Name) {
    return $request.voice -eq $Name -or
        $request.voice.StartsWith($Name + ' - ', [StringComparison]::OrdinalIgnoreCase)
}

function Write-DesktopVoice {
    # Eva Mobile and other legacy voices can be listed by desktop SAPI only.
    Add-Type -AssemblyName System.Speech
    $desktop = [System.Speech.Synthesis.SpeechSynthesizer]::new()
    try {
        $voice = $desktop.GetInstalledVoices() | Where-Object {
            $_.Enabled -and $_.VoiceInfo.Culture.Name -eq $request.language -and
                (Test-VoiceName $_.VoiceInfo.Name)
        } | Select-Object -First 1
        if (!$voice) { throw 'The selected Windows voice is unavailable.' }
        $desktop.SelectVoice($voice.VoiceInfo.Name)
        $desktop.SetOutputToWaveFile($OutputPath)
        if ($request.pitch -eq 1 -and $request.rate -eq 1) {
            $desktop.Speak([string]$request.text)
        } else {
            $rate = [int][Math]::Round(100 * $request.rate)
            $pitch = [int][Math]::Round(100 * ($request.pitch - 1))
            $pitch = if ($pitch -gt 0) { '+' + $pitch } else { [string]$pitch }
            $text = [Security.SecurityElement]::Escape([string]$request.text)
            $ssml = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="{0}"><prosody rate="{1}%" pitch="{2}%">{3}</prosody></speak>' -f
                $voice.VoiceInfo.Culture.Name, $rate, $pitch, $text
            $desktop.SpeakSsml($ssml)
        }
    } finally { $desktop.Dispose() }
}

$voice = $synthType::AllVoices | Where-Object {
    $_.Language -eq $request.language -and (Test-VoiceName $_.DisplayName)
} | Select-Object -First 1
if (!$voice) {
    Write-DesktopVoice
    return
}

$synth = $synthType::new()
try {
    $synth.Voice = $voice
    $synth.Options.AudioPitch = $request.pitch
    $synth.Options.SpeakingRate = $request.rate
    $operation = $synth.SynthesizeTextToStreamAsync([string]$request.text)
    $task = $asTask.MakeGenericMethod($streamType).Invoke($null, @($operation))
    $speech = $task.GetAwaiter().GetResult()
    try {
        $audioStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($speech.GetInputStreamAt(0))
        try {
            $output = [System.IO.File]::Create($OutputPath)
            try { $audioStream.CopyTo($output) } finally { $output.Dispose() }
        } finally { $audioStream.Dispose() }
    } finally { $speech.Dispose() }
} finally { $synth.Dispose() }
