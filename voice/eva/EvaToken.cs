// Windows SDK sapi.h. Supply the installed Windows engine with an in-memory,
// read-only data key instead of registering a machine or user voice.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

[ComVisible(true), Guid("14056581-E16C-11D2-BB90-00C04F8EE6C0")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface ISpDataKey {
    [PreserveSig] int SetData(IntPtr name, uint size, IntPtr data);
    [PreserveSig] int GetData(IntPtr name, IntPtr size, IntPtr data);
    [PreserveSig] int SetStringValue(IntPtr name, IntPtr value);
    [PreserveSig] int GetStringValue([MarshalAs(UnmanagedType.LPWStr)] string name, out IntPtr value);
    [PreserveSig] int SetDWORD(IntPtr name, uint value);
    [PreserveSig] int GetDWORD(IntPtr name, out uint value);
    [PreserveSig] int OpenKey([MarshalAs(UnmanagedType.LPWStr)] string name, out ISpDataKey key);
    [PreserveSig] int CreateKey(IntPtr name, IntPtr key);
    [PreserveSig] int DeleteKey(IntPtr name);
    [PreserveSig] int DeleteValue(IntPtr name);
    [PreserveSig] int EnumKeys(uint index, out IntPtr name);
    [PreserveSig] int EnumValues(uint index, out IntPtr name);
}

[ComImport, Guid("B8AAB0CF-346F-49D8-9499-C8B03F161D51")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISpObjectTokenInit {
    // ISpDataKey and ISpObjectToken methods precede InitFromDataKey.
    void _VtblGap1_22();
    void InitFromDataKey([MarshalAs(UnmanagedType.LPWStr)] string category,
        [MarshalAs(UnmanagedType.LPWStr)] string id, ISpDataKey key);
}

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class EvaToken : ISpDataKey {
    const int ReadOnly = unchecked((int)0x80070005);
    const int Missing = unchecked((int)0x8004503a);
    const int Done = unchecked((int)0x80045039);
    readonly Dictionary<string, string> values = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    readonly EvaToken attributes;

    private EvaToken() {
        values["Age"] = "Adult";
        values["Gender"] = "Female";
        values["Language"] = "409";
        values["Name"] = "Microsoft Eva Mobile";
        values["Vendor"] = "Microsoft";
        values["Version"] = "11.0";
        values["DataVersion"] = "11.0.2013.1022";
    }

    private EvaToken(string model) {
        attributes = new EvaToken();
        values[""] = values["409"] = "Microsoft Eva Mobile";
        values["CLSID"] = "{179F3D56-1B0B-42B2-A962-59B7EF59FE1B}";
        values["LangDataPath"] = System.IO.Path.Combine(model, "MSTTSLocEnUS.dat");
        values["VoicePath"] = System.IO.Path.Combine(model, "M1033Eva");
    }

    public static object Create(string model) {
        object token = Activator.CreateInstance(Type.GetTypeFromProgID("SAPI.SpObjectToken"));
        ((ISpObjectTokenInit)token).InitFromDataKey(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech\Voices",
            "CortanaElectron_Eva_enUS", new EvaToken(model));
        return token;
    }

    public int GetStringValue(string name, out IntPtr value) {
        string text;
        value = IntPtr.Zero;
        if (!values.TryGetValue(name ?? "", out text)) return Missing;
        value = Marshal.StringToCoTaskMemUni(text);
        return 0;
    }

    public int OpenKey(string name, out ISpDataKey key) {
        key = String.Equals(name, "Attributes", StringComparison.OrdinalIgnoreCase) ? attributes : null;
        return key == null ? Missing : 0;
    }

    public int EnumKeys(uint index, out IntPtr name) {
        name = index == 0 && attributes != null ? Marshal.StringToCoTaskMemUni("Attributes") : IntPtr.Zero;
        return name == IntPtr.Zero ? Done : 0;
    }

    public int EnumValues(uint index, out IntPtr name) {
        name = IntPtr.Zero;
        if (index >= values.Count) return Done;
        name = Marshal.StringToCoTaskMemUni(new List<string>(values.Keys)[(int)index]);
        return 0;
    }

    public int GetData(IntPtr name, IntPtr size, IntPtr data) { return Missing; }
    public int GetDWORD(IntPtr name, out uint value) { value = 0; return Missing; }
    public int SetData(IntPtr name, uint size, IntPtr data) { return ReadOnly; }
    public int SetStringValue(IntPtr name, IntPtr value) { return ReadOnly; }
    public int SetDWORD(IntPtr name, uint value) { return ReadOnly; }
    public int CreateKey(IntPtr name, IntPtr key) { return ReadOnly; }
    public int DeleteKey(IntPtr name) { return ReadOnly; }
    public int DeleteValue(IntPtr name) { return ReadOnly; }
}
