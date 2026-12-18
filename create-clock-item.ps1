param(
    [ValidateSet('Alarm','Timer')][string]$Kind,
    [string]$Time,
    [long]$Deadline,
    [string]$EncodedLabel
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
function Find-Card {
    $nameId = if ($Kind -eq 'Timer') { 'TimerNameText' } else { 'AlarmName' }
    foreach ($card in $clock.FindAll('Descendants', [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::AutomationIdProperty, "${Kind}ViewGrid"))) {
        if ((Find-Control $card $nameId).Current.Name -eq $label) { return $card }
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

    public ClockWindow(string id) {
        appId = id;
        previousFocus = GetForegroundWindow();
        Handle = FindClock(id);
        bool starting = Handle == IntPtr.Zero;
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
$window = [ClockWindow]::new($package.PackageFamilyName + '!App')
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
    if ($label -and (Find-Card)) { return 'duplicate' }
    Invoke-Button $add
    $dialog = Wait-Control { Find-Control $clock 'EditFlyout' }
    $saveAttempted = $false
    try {
        $picker = Value-Of (Wait-Control { Find-Control $dialog 'DurationPicker' })
        $name = Value-Of (Wait-Control { $dialog.FindFirst('Descendants', [Windows.Automation.PropertyCondition]::new(
            [Windows.Automation.AutomationElement]::ClassNameProperty, 'TextBox')) })
        if (!$label) { $label = $name.Current.Value }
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
