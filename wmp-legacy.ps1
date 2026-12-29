param(
    [ValidateSet('nowplaying', 'state', 'play', 'pause', 'playpause', 'stop', 'next', 'prev')]
    [string]$Action = 'nowplaying'
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

function Emit-Json($obj) {
    [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
}

$proc = Get-Process -Name 'wmplayer' -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } |
    Select-Object -First 1

if (-not $proc) {
    if ($Action -eq 'nowplaying' -or $Action -eq 'state') {
        Emit-Json @{ hasSession = $false }
    } else {
        Emit-Json @{ success = $false; hasSession = $false }
    }
    exit 0
}

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$root = [System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
if (-not $root) {
    Emit-Json @{ hasSession = $false }
    exit 0
}

function Find-Buttons($el) {
    $cond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Button
    )
    return $el.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
}

function Find-ButtonByName($buttons, [string[]]$names) {
    foreach ($btn in $buttons) {
        try {
            $n = [string]$btn.Current.Name
            if (-not $n) { continue }
            foreach ($target in $names) {
                if ($n.Equals($target, [System.StringComparison]::OrdinalIgnoreCase)) {
                    return $btn
                }
            }
        } catch {}
    }
    return $null
}

$buttons = Find-Buttons $root
$pauseBtn = Find-ButtonByName $buttons @('Pause')
$playBtn  = Find-ButtonByName $buttons @('Play')
$stopBtn  = Find-ButtonByName $buttons @('Stop')
$nextBtn  = Find-ButtonByName $buttons @('Next')
$prevBtn  = Find-ButtonByName $buttons @('Previous')

$isPlaying = $false
if ($pauseBtn) {
    try {
        if ($pauseBtn.Current.IsEnabled -and -not $pauseBtn.Current.IsOffscreen) {
            $isPlaying = $true
        }
    } catch {}
}

$playbackStatus = 3 # Stopped
if ($isPlaying) {
    $playbackStatus = 4 # Playing
} elseif ($stopBtn) {
    try {
        if ($stopBtn.Current.IsEnabled) { $playbackStatus = 5 } # Paused
    } catch {}
}

if ($Action -eq 'state') {
    Emit-Json @{
        hasSession = $true
        player = 'wmplayer.exe'
        playerName = 'Windows Media Player'
        playbackStatus = $playbackStatus
    }
    exit 0
}

if ($Action -ne 'nowplaying') {
    if (($Action -eq 'play' -and $playbackStatus -eq 4) -or
        ($Action -eq 'pause' -and ($playbackStatus -eq 5 -or $playbackStatus -eq 3)) -or
        ($Action -eq 'stop' -and $playbackStatus -eq 3)) {
        Emit-Json @{ success = $true; hasSession = $true; already = $true }
        exit 0
    }
    $targetBtn = $null
    switch ($Action) {
        'play'      { $targetBtn = $playBtn }
        'pause'     { $targetBtn = $pauseBtn }
        'playpause' { $targetBtn = if ($isPlaying) { $pauseBtn } else { $playBtn } }
        'stop'      { $targetBtn = $stopBtn }
        'next'      { $targetBtn = $nextBtn }
        'prev'      { $targetBtn = $prevBtn }
    }
    if (-not $targetBtn) {
        Emit-Json @{ success = $false; hasSession = $true; error = 'This player did not accept that media command.' }
        exit 0
    }
    try {
        $pattern = $targetBtn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
        $pattern.Invoke()
        Emit-Json @{ success = $true; hasSession = $true }
    } catch {
        Emit-Json @{ success = $false; hasSession = $true; error = 'This player did not accept that media command.' }
    }
    exit 0
}

# Extract current track info from WMP Legacy's UI Automation tree.
$title = ''
$artist = ''
$album = ''

# 1. Check for a selected/playing ListItem or DataItem in the Play/Now Playing basket.
try {
    $itemCond = New-Object System.Windows.Automation.OrCondition(
        (New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
            [System.Windows.Automation.ControlType]::ListItem
        )),
        (New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
            [System.Windows.Automation.ControlType]::DataItem
        ))
    )
    $items = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $itemCond)
    $checked = 0
    foreach ($item in $items) {
        if (++$checked -gt 120) { break }
        $selected = $false
        try {
            $sel = $item.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
            $selected = [bool]$sel.Current.IsSelected
        } catch {}
        if (-not $selected) { continue }
        $name = [string]$item.Current.Name
        if ($name -and $name -notmatch '^(?:Library|Playlists|Music|Videos|Pictures|Recorded TV|Play|Burn|Sync)$') {
            $title = $name.Trim()
            # Inspect child text cells for artist/album when exposed in detail view.
            $textCond = New-Object System.Windows.Automation.PropertyCondition(
                [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
                [System.Windows.Automation.ControlType]::Text
            )
            $cells = $item.FindAll([System.Windows.Automation.TreeScope]::Children, $textCond)
            $vals = @()
            foreach ($cell in $cells) {
                $t = ([string]$cell.Current.Name).Trim()
                if ($t -and $t -notmatch '^\d{1,2}:\d{2}(?::\d{2})?$' -and $t -notmatch '^\d+$') {
                    $vals += $t
                }
            }
            if ($vals.Count -ge 1 -and -not $title) { $title = $vals[0] }
            if ($vals.Count -ge 2) { $artist = $vals[1] }
            if ($vals.Count -ge 3) { $album = $vals[2] }
            break
        }
    }
} catch {}

# 2. Fallback: look at window title if WMP includes the track/file name before " - Windows Media Player".
if (-not $title) {
    try {
        $winTitle = [string]$proc.MainWindowTitle
        if ($winTitle -and $winTitle -match '^(.+?)\s+-\s+Windows Media Player$') {
            $candidate = $Matches[1].Trim()
            if ($candidate) { $title = $candidate }
        }
    } catch {}
}

# 3. Fallback: scan visible Text elements near the transport/now-playing bar for track text.
if (-not $title) {
    try {
        $textCond = New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
            [System.Windows.Automation.ControlType]::Text
        )
        $texts = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $textCond)
        $ignoreRe = '^(?:Windows Media Player|Now Playing|Library|Playlists|Music|Videos|Pictures|Play|Pause|Stop|Next|Previous|Mute|Volume|Shuffle|Repeat|Turn shuffle on|Turn repeat on|Organize|Stream|Create playlist|Search|\d{1,2}:\d{2}(?::\d{2})?|\d+\s+items?.*)$'
        $candidates = @()
        $limit = 0
        foreach ($el in $texts) {
            if (++$limit -gt 100) { break }
            try {
                if ($el.Current.IsOffscreen) { continue }
                $txt = ([string]$el.Current.Name).Trim()
                if ($txt.Length -ge 2 -and $txt.Length -le 200 -and $txt -notmatch $ignoreRe) {
                    $candidates += $txt
                    if ($candidates.Count -ge 2) { break }
                }
            } catch {}
        }
        if ($candidates.Count -ge 1) { $title = $candidates[0] }
        if ($candidates.Count -ge 2 -and -not $artist) { $artist = $candidates[1] }
    } catch {}
}

Emit-Json @{
    hasSession = $true
    player = 'wmplayer.exe'
    playerName = 'Windows Media Player'
    playbackStatus = $playbackStatus
    title = $title
    artist = $artist
    album = $album
}
