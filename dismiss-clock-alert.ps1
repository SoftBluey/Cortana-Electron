# Windows 11 hosts live banners outside the normal desktop automation tree.
# Never search notification history or use the generic DismissButton (the X).
param(
    [ValidateSet('alarm','timer','either')][string]$Kind = 'either',
    [string]$EncodedLabel,
    [switch]$ListTimers,
    [switch]$ReportTimer
)
$ErrorActionPreference = 'Stop'
$names = @()
if ($ListTimers) { $Kind = 'timer' }
if ($EncodedLabel) {
    $label = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($EncodedLabel))
}
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class ClockBanner {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr previous, string className, string title);
    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr window);
}
'@

$window = [IntPtr]::Zero
while ($true) {
    $window = [ClockBanner]::FindWindowEx([IntPtr]::Zero, $window, 'Windows.UI.Core.CoreWindow', 'New notification')
    if ($window -eq [IntPtr]::Zero) { break }
    if (![ClockBanner]::IsWindowVisible($window)) { continue }
    # A banner can vanish between window enumeration and UI Automation lookup.
    try {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($window)
    } catch [System.Windows.Automation.ElementNotAvailableException] { continue }
    if ((Get-Process -Id $root.Current.ProcessId).ProcessName -ne 'ShellExperienceHost') { continue }

    $condition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::ClassNameProperty, 'FlexibleToastView')
    foreach ($toast in $root.FindAll('Descendants', $condition)) {
        # Windows adds a numeric suffix when several banners are stacked.
        $id = $toast.Current.AutomationId
        if ($id -notmatch '^PriorityToastView[0-9]*$' -or $toast.Current.IsOffscreen) { continue }
        $senderIsClock = $false
        $type = $null
        $dismiss = $null
        $message = $null
        foreach ($child in $toast.FindAll('Children', [System.Windows.Automation.Condition]::TrueCondition)) {
            $control = $child.Current
            if ($control.IsOffscreen) { continue }
            switch ($control.AutomationId) {
                'SenderName' { $senderIsClock = $control.Name -eq 'Clock' }
                'MessageText' { $message = $child }
                'Title' {
                    if ($control.Name -eq 'Alarm') { $type = 'alarm' }
                    if ($control.Name -eq 'Timer done') { $type = 'timer' }
                }
                'VerbButton' {
                    if ($control.Name -eq 'Dismiss' -and $control.IsEnabled) { $dismiss = $child }
                }
            }
        }
        if (!$senderIsClock -or !$type -or ($Kind -ne 'either' -and $type -ne $Kind)) { continue }
        # Clock puts the time on the second line. Plain "stop timer" needs
        # only the sender and alert type, even if the label isn't exposed.
        $result = $type
        if ($ListTimers -or $EncodedLabel -or ($ReportTimer -and $type -eq 'timer')) {
            $name = ([string]$message.Current.Name -split '[\r\n]')[0].Trim()
            if ($ListTimers) {
                $names += $name
                continue
            }
            if ($EncodedLabel) {
                if (!$name) { throw 'Timer name unavailable' }
                if ($name -ne $label -and ($name -replace ' \[Cortana [a-f0-9]{8}\]$', '') -ne $label) { continue }
            }
            if ($ReportTimer -and $name) {
                $result = 'timer:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($name))
            }
        }
        if (!$dismiss) { throw 'Clock action unavailable' }
        $target = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::AutomationIdProperty, $id)
        $dismiss.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 100
            try {
                if (![ClockBanner]::IsWindowVisible($window) -or $toast.Current.IsOffscreen -or
                    !$root.FindFirst('Descendants', $target)) { return $result }
            } catch [System.Windows.Automation.ElementNotAvailableException] { return $result }
        }
        throw 'Clock alert still visible'
    }
}
if ($ListTimers) {
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    return (ConvertTo-Json -Compress -InputObject $names)
}
'none'
