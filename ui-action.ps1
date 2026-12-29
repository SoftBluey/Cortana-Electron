param(
    [ValidateSet('click_button', 'press_key')]
    [string]$Action,
    [string]$ButtonName = '',
    [string]$WindowTitle = '',
    [string]$Keys = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

function Emit-Json($obj) {
    [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
}

if ($Action -eq 'press_key') {
    Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class CortanaUiInput {
    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    const uint INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    const uint KEYEVENTF_KEYUP = 0x0002;

    [StructLayout(LayoutKind.Sequential)]
    struct INPUT {
        public uint type;
        public InputUnion u;
    }

    [StructLayout(LayoutKind.Explicit)]
    struct InputUnion {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct HARDWAREINPUT {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    static INPUT KeyInput(ushort vk, bool keyUp, bool extended) {
        var inp = new INPUT();
        inp.type = INPUT_KEYBOARD;
        inp.u.ki.wVk = vk;
        inp.u.ki.dwFlags = (keyUp ? KEYEVENTF_KEYUP : 0u) | (extended ? KEYEVENTF_EXTENDEDKEY : 0u);
        return inp;
    }

    static readonly Dictionary<string, ushort> VkMap = new Dictionary<string, ushort>(StringComparer.OrdinalIgnoreCase) {
        { "CTRL", 0x11 }, { "ALT", 0x12 }, { "SHIFT", 0x10 }, { "WIN", 0x5B },
        { "BACKSPACE", 0x08 }, { "TAB", 0x09 }, { "ENTER", 0x0D }, { "PAUSE", 0x13 },
        { "ESCAPE", 0x1B }, { "SPACE", 0x20 }, { "PAGEUP", 0x21 }, { "PAGEDOWN", 0x22 },
        { "END", 0x23 }, { "HOME", 0x24 }, { "LEFT", 0x25 }, { "UP", 0x26 },
        { "RIGHT", 0x27 }, { "DOWN", 0x28 }, { "PRINTSCREEN", 0x2C }, { "INSERT", 0x2D },
        { "DELETE", 0x2E },
        { "F1", 0x70 }, { "F2", 0x71 }, { "F3", 0x72 }, { "F4", 0x73 },
        { "F5", 0x74 }, { "F6", 0x75 }, { "F7", 0x76 }, { "F8", 0x77 },
        { "F9", 0x78 }, { "F10", 0x79 }, { "F11", 0x7A }, { "F12", 0x7B },
        { "VOLUMEMUTE", 0xAD }, { "VOLUMEDOWN", 0xAE }, { "VOLUMEUP", 0xAF },
        { "MEDIANEXTTRACK", 0xB0 }, { "MEDIAPREVIOUSTRACK", 0xB1 },
        { "MEDIASTOP", 0xB2 }, { "MEDIAPLAYPAUSE", 0xB3 }
    };

    static readonly HashSet<ushort> ExtendedKeys = new HashSet<ushort> {
        0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x5B,
        0xAD, 0xAE, 0xAF, 0xB0, 0xB1, 0xB2, 0xB3
    };

    static bool TryGetVk(string token, out ushort vk) {
        if (VkMap.TryGetValue(token, out vk)) return true;
        if (token.Length == 1) {
            char c = char.ToUpperInvariant(token[0]);
            if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) {
                vk = (ushort)c;
                return true;
            }
        }
        vk = 0;
        return false;
    }

    public static bool PressCombo(string combo) {
        if (string.IsNullOrWhiteSpace(combo)) return false;
        string[] parts = combo.Split(new[] { '+' }, StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0 || parts.Length > 5) return false;
        var vks = new List<ushort>();
        foreach (string raw in parts) {
            ushort vk;
            if (!TryGetVk(raw.Trim(), out vk)) return false;
            vks.Add(vk);
        }
        var inputs = new List<INPUT>();
        for (int i = 0; i < vks.Count; i++) {
            inputs.Add(KeyInput(vks[i], false, ExtendedKeys.Contains(vks[i])));
        }
        for (int i = vks.Count - 1; i >= 0; i--) {
            inputs.Add(KeyInput(vks[i], true, ExtendedKeys.Contains(vks[i])));
        }
        INPUT[] arr = inputs.ToArray();
        return SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT))) == arr.Length;
    }
}
'@
    $ok = [CortanaUiInput]::PressCombo($Keys)
    Emit-Json @{ success = $ok }
    exit 0
}

if ($Action -eq 'click_button') {
    if (-not $ButtonName -or -not $ButtonName.Trim()) {
        Emit-Json @{ success = $false; error = 'Enter a button name to click.' }
        exit 0
    }
    $targetButton = $ButtonName.Trim()
    $targetWindow = $WindowTitle.Trim()

    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes

    $desktop = [System.Windows.Automation.AutomationElement]::RootElement
    $winCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Window
    )
    $windows = $desktop.FindAll([System.Windows.Automation.TreeScope]::Children, $winCond)

    $ctrlCond = New-Object System.Windows.Automation.OrCondition(
        (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)),
        (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::MenuItem)),
        (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::CheckBox))
    )

    $exactMatch = $null
    $partialMatch = $null
    $checkedWindows = 0
    foreach ($win in $windows) {
        if (++$checkedWindows -gt 30) { break }
        try {
            $wName = [string]$win.Current.Name
            if (-not $targetWindow -and $wName -match '^Cortana') { continue }
            if ($targetWindow -and $wName.IndexOf($targetWindow, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
            if ($win.Current.IsOffscreen) { continue }

            $controls = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $ctrlCond)
            $checkedControls = 0
            foreach ($ctrl in $controls) {
                if (++$checkedControls -gt 250) { break }
                try {
                    if (-not $ctrl.Current.IsEnabled -or $ctrl.Current.IsOffscreen) { continue }
                    $cName = ([string]$ctrl.Current.Name).Trim()
                    if (-not $cName) { continue }
                    if ($cName.Equals($targetButton, [System.StringComparison]::OrdinalIgnoreCase)) {
                        $exactMatch = $ctrl
                        break
                    }
                    if (-not $partialMatch -and $cName.IndexOf($targetButton, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                        $partialMatch = $ctrl
                    }
                } catch {}
            }
            if ($exactMatch) { break }
        } catch {}
    }

    $chosen = if ($exactMatch) { $exactMatch } else { $partialMatch }
    if (-not $chosen) {
        Emit-Json @{ success = $false; error = 'Could not find a visible button with that name.' }
        exit 0
    }

    $invoked = $false
    try {
        $p = $chosen.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
        $p.Invoke()
        $invoked = $true
    } catch {}
    if (-not $invoked) {
        try {
            $p = $chosen.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
            $p.Toggle()
            $invoked = $true
        } catch {}
    }
    Emit-Json @{ success = $invoked; matched = [string]$chosen.Current.Name }
    exit 0
}
