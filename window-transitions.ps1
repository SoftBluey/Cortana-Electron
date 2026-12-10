param(
    [Parameter(Mandatory)]
    [UInt64]$WindowHandle
)

$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class CortanaWindowTransitions
{
    private const int TransitionsForceDisabled = 3;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    public static void Disable(ulong window)
    {
        int disabled = 1;
        int result = DwmSetWindowAttribute(new IntPtr(unchecked((long)window)),
            TransitionsForceDisabled, ref disabled, sizeof(int));
        Marshal.ThrowExceptionForHR(result);
    }
}
"@

[CortanaWindowTransitions]::Disable($WindowHandle)
