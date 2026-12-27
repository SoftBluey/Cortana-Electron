param(
    [ValidateSet('Alarm','Timer')][string]$Kind,
    [string]$Time,
    [long]$Deadline,
    [string]$EncodedLabel,
    [ValidatePattern('^[a-f0-9]{8}$')][string]$TimerId,
    [switch]$RemoveFinished,
    [switch]$RemoveActive
)
$ErrorActionPreference = 'Stop'
$package = Get-AppxPackage -Name Microsoft.WindowsAlarms
if (!$package) { return 'missing' }
$label = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($EncodedLabel))

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
function Find-Control($parent, $id) {
    $parent.FindFirst('Descendants', [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::AutomationIdProperty, $id))
}
function Wait-Control($lookup) {
    for ($i = 0; $i -lt 40; $i++) {
        $element = & $lookup
        if ($element) { return $element }
        Start-Sleep -Milliseconds 125
    }
    throw 'Clock control unavailable'
}
function Invoke-Button($button) {
    $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
}
function Value-Of($element) {
    $element.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
}
function Find-Card([switch]$IncludeTagged) {
    $nameId = if ($Kind -eq 'Timer') { 'TimerNameText' } else { 'AlarmName' }
    foreach ($card in $clock.FindAll('Descendants', [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::AutomationIdProperty, "${Kind}ViewGrid"))) {
        $value = (Find-Control $card $nameId).Current.Name
        if ($IncludeTagged) { $value = $value -replace ' \[Cortana [a-f0-9]{8}\]$', '' }
        if ($value -eq $label) { return $card }
    }
}

function Find-TaggedTimerCard {
    $cards = @($clock.FindAll('Descendants', [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::AutomationIdProperty, 'TimerViewGrid')) | Where-Object {
        [string]::Equals((Find-Control $_ 'TimerNameText').Current.Name, $label, [StringComparison]::Ordinal)
    })
    if ($cards.Count -ne 1) { return }
    return $cards[0]
}

function Finished-Card {
    # UI Automation reuses card IDs. Require the entire tagged name, the
    # original duration and a reset Start button, including after entering edit.
    $card = Find-TaggedTimerCard
    if (!$card) { return }
    if ((Find-Control $card 'TimerPlayPauseButton').Current.Name -ne 'Start') { return }
    $duration = [TimeSpan]::ParseExact($Time, 'hh\:mm\:ss', $null)
    $parts = foreach ($unit in 'hour','minute','second') {
        $n = $duration.($unit + 's')
        if ($n -eq 1) { "1 $unit" } elseif ($n) { "$n ${unit}s" }
    }
    if ((Find-Control $card 'TimerValueText').Current.Name -eq ($parts -join ' ')) { return $card }
}

function Wait-Match($lookup, [int]$Attempts = 24) {
    for ($i = 0; $i -lt $Attempts; $i++) {
        $element = & $lookup
        if ($element) { return $element }
        Start-Sleep -Milliseconds 125
    }
}

function Remove-FinishedTimer {
    if ($Kind -ne 'Timer' -or !$TimerId -or !$label.EndsWith(" [Cortana $TimerId]", [StringComparison]::Ordinal)) { return 'skipped' }
    $edit = Wait-Match { Find-Control $clock 'EditTimersButton' }
    if (!$edit -or !(Wait-Match { Finished-Card })) { return 'skipped' }
    Invoke-Button $edit
    try {
        $null = Wait-Control { Find-Control $clock 'DoneButton' }
        $card = Wait-Match { Finished-Card } 16
        if (!$card) { return 'skipped' }
        $delete = Find-Control $card 'DeleteButton'
        if (!$delete -or !$delete.Current.IsEnabled -or $delete.Current.Name -ne 'Delete') { return 'skipped' }
        Invoke-Button $delete
        $null = Wait-Control { !(Find-Card) }
        return 'removed'
    } finally {
        $done = Find-Control $clock 'DoneButton'
        if ($done) { Invoke-Button $done }
    }
}

function Remove-ActiveTimer {
    if ($Kind -ne 'Timer' -or !$TimerId -or !$label.EndsWith(" [Cortana $TimerId]", [StringComparison]::Ordinal)) { return 'skipped' }
    $edit = Wait-Match { Find-Control $clock 'EditTimersButton' }
    $card = Wait-Match { Find-TaggedTimerCard }
    if (!$edit -or !$card) { return 'skipped' }
    $play = Find-Control $card 'TimerPlayPauseButton'
    if ($play -and $play.Current.Name -match 'Pause') {
        Invoke-Button $play
        $null = Wait-Match { (Find-Control (Find-TaggedTimerCard) 'TimerPlayPauseButton').Current.Name -eq 'Start' } 16
    }
    Invoke-Button $edit
    try {
        $null = Wait-Control { Find-Control $clock 'DoneButton' }
        $card = Wait-Match { Find-TaggedTimerCard } 16
        if (!$card) { return 'skipped' }
        $delete = Find-Control $card 'DeleteButton'
        if (!$delete -or !$delete.Current.IsEnabled -or $delete.Current.Name -ne 'Delete') { return 'skipped' }
        Invoke-Button $delete
        $null = Wait-Control { !(Find-Card) }
        return 'removed'
    } finally {
        $done = Find-Control $clock 'DoneButton'
        if ($done) { Invoke-Button $done }
    }
}

# A minimized Clock drops its automation tree. Temporarily make its verified
# frame transparent, then restore its state even on duplicate, busy or error.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public sealed class ClockWindow {
    [StructLayout(LayoutKind.Sequential, Pack=4)]
    struct Key { public Guid fmtid; public uint pid; }
    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore {
        void GetCount(out uint count);
        void GetAt(uint index, out Key key);
        void GetValue(ref Key key, IntPtr value);
    }
    [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, out IPropertyStore store);
    [DllImport("ole32.dll")] static extern int PropVariantClear(IntPtr value);
    static string AppId(IntPtr hwnd) {
        Guid iid=typeof(IPropertyStore).GUID;
        IPropertyStore store;
        if(SHGetPropertyStoreForWindow(hwnd,ref iid,out store)!=0) return "";
        var key=new Key { fmtid=new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),pid=5 };
        IntPtr value=Marshal.AllocCoTaskMem(24);
        try {
            Marshal.WriteInt16(value,0);
            store.GetValue(ref key,value);
            return Marshal.ReadInt16(value)==31 ? Marshal.PtrToStringUni(Marshal.ReadIntPtr(value,8)) : "";
        } catch (COMException) {
            return "";
        } finally {
            PropVariantClear(value);
            Marshal.FreeCoTaskMem(value);
            Marshal.ReleaseComObject(store);
        }
    }
    const int ExtendedStyle = -20, Layered = 0x80000, Alpha = 2;
    const int ShowNoActivate = 4, Minimize = 6;
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr root, IntPtr previous, string cls, string title);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr hwnd, int index, int value);
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr hwnd, int key, byte alpha, int flags);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);

    public IntPtr Handle { get; private set; }
    readonly string appId;
    readonly IntPtr previousFocus;
    readonly bool minimizeAfter;
    readonly System.Threading.Timer watchdog;
    bool transparent, restored;

    static IntPtr FindClock(string id) {
        IntPtr frame = IntPtr.Zero;
        while ((frame = FindWindowEx(IntPtr.Zero, frame, "ApplicationFrameWindow", null)) != IntPtr.Zero) {
            if (AppId(frame) == id) return frame;
        }
        return IntPtr.Zero;
    }

    public ClockWindow(string id, bool existingOnly) {
        appId = id;
        previousFocus = GetForegroundWindow();
        Handle = FindClock(id);
        bool starting = Handle == IntPtr.Zero;
        if (starting && existingOnly) return;
        minimizeAfter = starting || IsIconic(Handle) || !IsWindowVisible(Handle);
        if (starting) {
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("ms-clock:") {
                UseShellExecute = true, WindowStyle = System.Diagnostics.ProcessWindowStyle.Minimized
            });
            var elapsed = System.Diagnostics.Stopwatch.StartNew();
            while ((Handle = FindClock(id)) == IntPtr.Zero) {
                if (elapsed.ElapsedMilliseconds > 8000) throw new TimeoutException("Clock window unavailable");
                System.Threading.Thread.Sleep(5);
            }
        }
        // Keep the frame rendered for UI Automation. Never replace a pre-existing alpha setting.
        int style = GetWindowLong(Handle, ExtendedStyle);
        if ((style & Layered) == 0) {
            SetWindowLong(Handle, ExtendedStyle, style | Layered);
            transparent = SetLayeredWindowAttributes(Handle, 0, 0, Alpha);
            if (!transparent) SetWindowLong(Handle, ExtendedStyle, style);
        }
        // A blocked automation provider must not leave an invisible window behind.
        watchdog = new System.Threading.Timer(_ => Restore(), null, 18000, System.Threading.Timeout.Infinite);
        if (!starting && minimizeAfter) ShowWindowAsync(Handle, ShowNoActivate);
    }

    public void Restore() {
        lock (this) {
            if (restored) return;
            restored = true;
            if (watchdog != null) watchdog.Dispose();
            if (AppId(Handle) != appId) return;
            if (minimizeAfter) {
                ShowWindowAsync(Handle, Minimize);
                for (int i = 0; i < 40 && !IsIconic(Handle); i++) System.Threading.Thread.Sleep(10);
            }
            if (GetForegroundWindow() == Handle && previousFocus != IntPtr.Zero) SetForegroundWindow(previousFocus);
            if (transparent) {
                SetLayeredWindowAttributes(Handle, 0, 255, Alpha);
                SetWindowLong(Handle, ExtendedStyle, GetWindowLong(Handle, ExtendedStyle) & ~Layered);
            }
        }
    }
}
'@
$window = [ClockWindow]::new($package.PackageFamilyName + '!App', $false)
if ($window.Handle -eq [IntPtr]::Zero) { return 'skipped' }
try {
    $clock = Wait-Control {
        $frame = [Windows.Automation.AutomationElement]::FromHandle($window.Handle)
        $nav = Find-Control $frame 'NavView'
        if ($nav -and (Get-Process -Id $nav.Current.ProcessId).Path -eq (Join-Path $package.InstallLocation 'Time.exe')) {
            return $frame
        }
    }
    if (Find-Control $clock 'EditFlyout') { return 'busy' }
    $tab = Find-Control $clock "${Kind}Button"
    $tab.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select()
    $add = Wait-Control { Find-Control $clock "Add${Kind}Button" }
    if ($RemoveFinished) { return Remove-FinishedTimer }
    if ($RemoveActive) { return Remove-ActiveTimer }
    if ($label -and (Find-Card -IncludeTagged)) { return 'duplicate' }
    Invoke-Button $add
    $dialog = Wait-Control { Find-Control $clock 'EditFlyout' }
    $saveAttempted = $false
    try {
        $picker = Value-Of (Wait-Control { Find-Control $dialog 'DurationPicker' })
        $name = Value-Of (Wait-Control { $dialog.FindFirst('Descendants', [Windows.Automation.PropertyCondition]::new(
            [Windows.Automation.AutomationElement]::ClassNameProperty, 'TextBox')) })
        if (!$label) { $label = $name.Current.Value }
        if ($Kind -eq 'Timer' -and $TimerId) { $label += " [Cortana $TimerId]" }
        if (!$label -or (Find-Card)) { return 'duplicate' }
        $picker.SetValue($Time)
        $name.SetValue($label)
        $actual = $picker.Current.Value
        if ($Kind -eq 'Alarm') { $actual = [DateTimeOffset]::Parse($actual).ToString('HH:mm') }
        if ($actual -ne $Time -or $name.Current.Value -cne $label) { throw 'Clock changed the input' }
        $save = Find-Control $dialog 'PrimaryButton'
        if (!$save.Current.IsEnabled) { throw 'Save unavailable' }
        if ($Kind -eq 'Alarm' -and [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge $Deadline) {
            throw 'Alarm time passed before save'
        }
        $saveAttempted = $true
        Invoke-Button $save
        $created = Wait-Control { Find-Card }
        if ($Kind -eq 'Timer') {
            $play = Wait-Control { Find-Control $created 'TimerPlayPauseButton' }
            if ($play.Current.Name -ne 'Start') { return 'check' }
            Invoke-Button $play
            $null = Wait-Control { $play.Current.Name -match 'Pause' }
            if ($TimerId) { return 'created:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($label)) }
        } else {
            $toggle = Wait-Control { Find-Control $created 'AlarmToggleSwitch' }
            if ($toggle.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Current.ToggleState -ne 'On') { return 'check' }
        }
        'created'
    } finally {
        if (!$saveAttempted) {
            $close = Find-Control $dialog 'CloseButton'
            if ($close) { Invoke-Button $close }
        }
    }
} finally {
    $window.Restore()
}
