# Windows Bluetooth HFP (0x111E) listener:
# - Default mode: direct RFCOMM for headsets with Handsfree Telephony unchecked, plus
#   ETW monitoring directly (if elevated / Performance Log Users) or via the background
#   SYSTEM helper pipe (\\.\pipe\cortana-hfp-etw) so Cortana stays unprivileged.
# - -EtwService: runs the ETW listener and broadcasts JSON events over the named pipe.
# - -InstallEtwService / -UninstallEtwService: registers/removes the SYSTEM scheduled task.
param(
    [switch]$Check,
    [switch]$EtwService,
    [switch]$InstallEtwService,
    [switch]$UninstallEtwService
)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$EtwTaskName = 'CortanaElectronHfpEtw'
$EtwInstallDir = Join-Path $env:ProgramFiles 'CortanaElectron'
$EtwInstallScript = Join-Path $EtwInstallDir 'hfp-rfcomm.ps1'

if ($InstallEtwService) {
    $ErrorActionPreference = 'Stop'
    $sourcePath = $PSCommandPath
    if (-not $sourcePath -or -not (Test-Path -LiteralPath $sourcePath)) {
        throw 'Cannot locate hfp-rfcomm.ps1 source path.'
    }
    New-Item -ItemType Directory -Force -Path $EtwInstallDir | Out-Null
    try { Stop-ScheduledTask -TaskName $EtwTaskName -ErrorAction SilentlyContinue } catch {}
    Start-Sleep -Milliseconds 300
    Copy-Item -LiteralPath $sourcePath -Destination $EtwInstallScript -Force

    $arg = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $EtwInstallScript + '" -EtwService'
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
    $trigger = New-ScheduledTaskTrigger -AtStartup
    $trigger.Delay = 'PT10S'
    $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    $settings = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -StartWhenAvailable `
        -ExecutionTimeLimit ([TimeSpan]::Zero) `
        -RestartCount 10 `
        -RestartInterval (New-TimeSpan -Minutes 1) `
        -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $EtwTaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
    Start-ScheduledTask -TaskName $EtwTaskName
    Write-Output 'Installed and started CortanaElectronHfpEtw.'
    return
}

if ($UninstallEtwService) {
    $ErrorActionPreference = 'SilentlyContinue'
    Stop-ScheduledTask -TaskName $EtwTaskName | Out-Null
    Unregister-ScheduledTask -TaskName $EtwTaskName -Confirm:$false | Out-Null
    # Wait briefly for the service process to exit, then clean up any remaining instance.
    Start-Sleep -Milliseconds 400
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine -like '*CortanaElectron\hfp-rfcomm.ps1*-EtwService*' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 200
    if (Test-Path -LiteralPath $EtwInstallScript) { Remove-Item -LiteralPath $EtwInstallScript -Force }
    if ((Test-Path -LiteralPath $EtwInstallDir) -and -not (Get-ChildItem -LiteralPath $EtwInstallDir -Force)) {
        Remove-Item -LiteralPath $EtwInstallDir -Force
    }
    Write-Output 'Removed CortanaElectronHfpEtw.'
    return
}

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class CortanaHfpRfcomm {
    private const int AF_BTH = 32;
    private const int SOCK_STREAM = 1;
    private const int BTHPROTO_RFCOMM = 3;
    private const int SOL_SOCKET = 0xFFFF;
    private const int SO_RCVTIMEO = 0x1006;
    private const int WSAETIMEDOUT = 10060;
    private static readonly IntPtr INVALID_SOCKET = new IntPtr(-1);
    private static readonly Guid UUID_A2DP_SINK = new Guid("0000110B-0000-1000-8000-00805F9B34FB");
    private static readonly Guid UUID_HFP = new Guid("0000111E-0000-1000-8000-00805F9B34FB");

    [StructLayout(LayoutKind.Sequential)]
    struct WSADATA {
        public ushort wVersion;
        public ushort wHighVersion;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 257)]
        public string szDescription;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 129)]
        public string szSystemStatus;
        public ushort iMaxSockets;
        public ushort iMaxUdpDg;
        public IntPtr lpVendorInfo;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    struct SOCKADDR_BTH {
        public ushort addressFamily;
        public ulong btAddr;
        public Guid serviceClassId;
        public uint port;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct SYSTEMTIME {
        public ushort y, m, dow, d, h, min, s, ms;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct BLUETOOTH_DEVICE_INFO {
        public uint dwSize;
        public ulong Address;
        public uint ulClassofDevice;
        [MarshalAs(UnmanagedType.Bool)] public bool fConnected;
        [MarshalAs(UnmanagedType.Bool)] public bool fRemembered;
        [MarshalAs(UnmanagedType.Bool)] public bool fAuthenticated;
        public SYSTEMTIME stLastSeen;
        public SYSTEMTIME stLastUsed;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 248)] public string szName;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct BLUETOOTH_DEVICE_SEARCH_PARAMS {
        public uint dwSize;
        [MarshalAs(UnmanagedType.Bool)] public bool fReturnAuthenticated;
        [MarshalAs(UnmanagedType.Bool)] public bool fReturnRemembered;
        [MarshalAs(UnmanagedType.Bool)] public bool fReturnUnknown;
        [MarshalAs(UnmanagedType.Bool)] public bool fReturnConnected;
        [MarshalAs(UnmanagedType.Bool)] public bool fIssueInquiry;
        public byte cTimeoutMultiplier;
        public IntPtr hRadio;
    }

    [DllImport("bthprops.cpl", SetLastError = true)]
    static extern IntPtr BluetoothFindFirstDevice(ref BLUETOOTH_DEVICE_SEARCH_PARAMS pbtsp, ref BLUETOOTH_DEVICE_INFO pbtdi);

    [DllImport("bthprops.cpl", SetLastError = true)]
    static extern bool BluetoothFindNextDevice(IntPtr hFind, ref BLUETOOTH_DEVICE_INFO pbtdi);

    [DllImport("bthprops.cpl", SetLastError = true)]
    static extern bool BluetoothFindDeviceClose(IntPtr hFind);

    [DllImport("bthprops.cpl", SetLastError = true)]
    static extern uint BluetoothEnumerateInstalledServices(IntPtr hRadio, ref BLUETOOTH_DEVICE_INFO pbtdi, ref uint pcServiceInout, [Out] Guid[] pGuidServices);

    [DllImport("ws2_32.dll", SetLastError = true)]
    static extern int WSAStartup(ushort wVersionRequested, out WSADATA lpWSAData);

    [DllImport("ws2_32.dll")]
    static extern int WSACleanup();

    [DllImport("ws2_32.dll")]
    static extern int WSAGetLastError();

    [DllImport("ws2_32.dll")]
    static extern IntPtr socket(int af, int type, int protocol);

    [DllImport("ws2_32.dll")]
    static extern int connect(IntPtr s, ref SOCKADDR_BTH name, int namelen);

    [DllImport("ws2_32.dll")]
    static extern int setsockopt(IntPtr s, int level, int optname, ref int optval, int optlen);

    [DllImport("ws2_32.dll")]
    static extern int recv(IntPtr s, byte[] buf, int len, int flags);

    [DllImport("ws2_32.dll")]
    static extern int send(IntPtr s, byte[] buf, int len, int flags);

    [DllImport("ws2_32.dll")]
    static extern int closesocket(IntPtr s);

    // --- ETW P/Invoke (Microsoft-Windows-BTH-BTHPORT HCIRAW) ---
    private static readonly Guid BTHPORT_GUID = new Guid("8A1F9517-3A8C-4A9E-A018-4F17A200F277");
    private const ulong KEYWORD_HCIRAW = 0x8000000000000000UL;
    private const ushort BTHPORT_EVENT_HCIRAW = 402;
    private const uint PROCESS_TRACE_MODE_REAL_TIME = 0x00000100;
    private const uint PROCESS_TRACE_MODE_EVENT_RECORD = 0x10000000;
    private const uint EVENT_TRACE_REAL_TIME_MODE = 0x00000100;
    private const uint EVENT_CONTROL_CODE_ENABLE_PROVIDER = 1;
    private const uint EVENT_TRACE_CONTROL_STOP = 1;
    private const uint WNODE_FLAG_TRACED_GUID = 0x00020000;
    private const byte TRACE_LEVEL_VERBOSE = 5;
    private const string EtwSessionName = "CortanaHfpBthEtw";
    private const string EtwPipeName = @"\\.\pipe\cortana-hfp-etw";
    private const string EtwPipeSddl = "D:(A;;GA;;;SY)(A;;GA;;;BA)(A;;GR;;;AU)";
    private const uint PIPE_ACCESS_OUTBOUND = 0x00000002;
    private const uint PIPE_TYPE_BYTE = 0x00000000;
    private const uint PIPE_READMODE_BYTE = 0x00000000;
    private const uint PIPE_WAIT = 0x00000000;
    private const uint PIPE_UNLIMITED_INSTANCES = 255;
    private const uint GENERIC_READ = 0x80000000;
    private const uint FILE_SHARE_READ = 0x00000001;
    private const uint FILE_SHARE_WRITE = 0x00000002;
    private const uint OPEN_EXISTING = 3;
    private const uint ERROR_PIPE_CONNECTED = 535;
    private static readonly IntPtr INVALID_HANDLE_VALUE = new IntPtr(-1);
    private static readonly ulong INVALID_PROCESSTRACE_HANDLE = ulong.MaxValue;

    [StructLayout(LayoutKind.Sequential)]
    struct SECURITY_ATTRIBUTES {
        public int nLength;
        public IntPtr lpSecurityDescriptor;
        public int bInheritHandle;
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(
        string stringSecurityDescriptor,
        uint stringSDRevision,
        out IntPtr securityDescriptor,
        out uint securityDescriptorSize);

    [DllImport("kernel32.dll")]
    static extern IntPtr LocalFree(IntPtr hMem);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateNamedPipe(
        string lpName,
        uint dwOpenMode,
        uint dwPipeMode,
        uint nMaxInstances,
        uint nOutBufferSize,
        uint nInBufferSize,
        uint nDefaultTimeOut,
        ref SECURITY_ATTRIBUTES lpSecurityAttributes);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool ConnectNamedPipe(IntPtr hNamedPipe, IntPtr lpOverlapped);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DisconnectNamedPipe(IntPtr hNamedPipe);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateFile(
        string lpFileName,
        uint dwDesiredAccess,
        uint dwShareMode,
        IntPtr lpSecurityAttributes,
        uint dwCreationDisposition,
        uint dwFlagsAndAttributes,
        IntPtr hTemplateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool WriteFile(IntPtr hFile, byte[] lpBuffer, uint nNumberOfBytesToWrite, out uint lpNumberOfBytesWritten, IntPtr lpOverlapped);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool ReadFile(IntPtr hFile, byte[] lpBuffer, uint nNumberOfBytesToRead, out uint lpNumberOfBytesRead, IntPtr lpOverlapped);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr hObject);

    [StructLayout(LayoutKind.Sequential)]
    struct WNODE_HEADER {
        public uint BufferSize;
        public uint ProviderId;
        public ulong HistoricalContext;
        public long TimeStamp;
        public Guid Guid;
        public uint ClientContext;
        public uint Flags;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct EVENT_TRACE_PROPERTIES {
        public WNODE_HEADER Wnode;
        public uint BufferSize;
        public uint MinimumBuffers;
        public uint MaximumBuffers;
        public uint MaximumFileSize;
        public uint LogFileMode;
        public uint FlushTimer;
        public uint EnableFlags;
        public int AgeLimit;
        public uint NumberOfBuffers;
        public uint FreeBuffers;
        public uint EventsLost;
        public uint BuffersWritten;
        public uint LogBuffersLost;
        public uint RealTimeBuffersLost;
        public IntPtr LoggerThreadId;
        public uint LogFileNameOffset;
        public uint LoggerNameOffset;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct EVENT_DESCRIPTOR {
        public ushort Id;
        public byte Version;
        public byte Channel;
        public byte Level;
        public byte Opcode;
        public ushort Task;
        public ulong Keyword;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct EVENT_HEADER {
        public ushort Size;
        public ushort HeaderType;
        public ushort Flags;
        public ushort EventProperty;
        public uint ThreadId;
        public uint ProcessId;
        public long TimeStamp;
        public Guid ProviderId;
        public EVENT_DESCRIPTOR EventDescriptor;
        public ulong ProcessorTime;
        public Guid ActivityId;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ETW_BUFFER_CONTEXT {
        public byte ProcessorNumber;
        public byte Alignment;
        public ushort LoggerId;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct EVENT_RECORD {
        public EVENT_HEADER EventHeader;
        public ETW_BUFFER_CONTEXT BufferContext;
        public ushort ExtendedDataCount;
        public ushort UserDataLength;
        public IntPtr ExtendedData;
        public IntPtr UserData;
        public IntPtr UserContext;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct EVENT_TRACE_HEADER {
        public ushort Size;
        public ushort FieldTypeFlags;
        public uint Version;
        public uint ThreadId;
        public uint ProcessId;
        public long TimeStamp;
        public Guid Guid;
        public ulong ProcessorTime;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct EVENT_TRACE {
        public EVENT_TRACE_HEADER Header;
        public uint InstanceId;
        public uint ParentInstanceId;
        public Guid ParentGuid;
        public IntPtr MofData;
        public uint MofLength;
        public uint ClientContext;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct TIME_ZONE_INFORMATION {
        public int Bias;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string StandardName;
        public SYSTEMTIME StandardDate;
        public int StandardBias;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string DaylightName;
        public SYSTEMTIME DaylightDate;
        public int DaylightBias;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct TRACE_LOGFILE_HEADER {
        public uint BufferSize;
        public uint Version;
        public uint ProviderVersion;
        public uint NumberOfProcessors;
        public long EndTime;
        public uint TimerResolution;
        public uint MaximumFileSize;
        public uint LogFileMode;
        public uint BuffersWritten;
        public Guid LogInstanceGuid;
        public IntPtr LoggerName;
        public IntPtr LogFileName;
        public TIME_ZONE_INFORMATION TimeZone;
        public long BootTime;
        public long PerfFreq;
        public long StartTime;
        public uint ReservedFlags;
        public uint BuffersLost;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct EVENT_TRACE_LOGFILE {
        [MarshalAs(UnmanagedType.LPWStr)]
        public string LogFileName;
        [MarshalAs(UnmanagedType.LPWStr)]
        public string LoggerName;
        public long CurrentTime;
        public uint BuffersRead;
        public uint ProcessTraceMode;
        public EVENT_TRACE CurrentEvent;
        public TRACE_LOGFILE_HEADER LogfileHeader;
        public IntPtr BufferCallback;
        public uint BufferSize;
        public uint Filled;
        public uint EventsLost;
        public EventRecordCallback EventRecordCallback;
        public uint IsKernelTrace;
        public IntPtr Context;
    }

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    delegate void EventRecordCallback(IntPtr eventRecord);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
    static extern uint StartTrace(out ulong sessionHandle, string sessionName, IntPtr properties);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
    static extern uint ControlTrace(ulong sessionHandle, string sessionName, IntPtr properties, uint controlCode);

    [DllImport("advapi32.dll")]
    static extern uint EnableTraceEx2(
        ulong traceHandle,
        ref Guid providerId,
        uint controlCode,
        byte level,
        ulong matchAnyKeyword,
        ulong matchAllKeyword,
        uint timeout,
        IntPtr enableParameters);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
    static extern ulong OpenTrace(ref EVENT_TRACE_LOGFILE logfile);

    [DllImport("advapi32.dll")]
    static extern uint ProcessTrace(ulong[] handleArray, uint handleCount, IntPtr startTime, IntPtr endTime);

    [DllImport("advapi32.dll")]
    static extern uint CloseTrace(ulong traceHandle);

    class Client {
        public ulong Address;
        public string Name;
        public IntPtr Socket = INVALID_SOCKET;
        public volatile bool Closed;
        public bool Ready;
    }

    static readonly object OutLock = new object();
    static readonly object ClientsLock = new object();
    static readonly object PipeClientsLock = new object();
    static readonly List<IntPtr> PipeClients = new List<IntPtr>();
    static readonly Dictionary<ulong, Client> Clients = new Dictionary<ulong, Client>();
    static readonly Dictionary<ulong, DateTime> CooldownUntil = new Dictionary<ulong, DateTime>();
    static readonly Dictionary<ulong, string> EtwHfpDevices = new Dictionary<ulong, string>();
    static readonly List<string> PipeHfpDevices = new List<string>();
    static volatile bool _stopping;
    static volatile bool _etwActive;
    static volatile bool _serviceMode;
    static volatile bool _pipeConnected;
    static ulong _etwSessionHandle;
    static ulong _etwTraceHandle = INVALID_PROCESSTRACE_HANDLE;
    static EventRecordCallback _etwCallback;
    static Thread _etwThread;
    static Thread _pipeClientThread;
    static string _lastStatus = "";
    static string _lastServiceStatus = "{\"type\":\"status\",\"devices\":[]}";

    static string JsonEscape(string s) {
        if (string.IsNullOrEmpty(s)) return "";
        var sb = new StringBuilder(s.Length);
        foreach (char c in s) {
            if (c == '\\') sb.Append("\\\\");
            else if (c == '"') sb.Append("\\\"");
            else if (c == '\r') sb.Append("\\r");
            else if (c == '\n') sb.Append("\\n");
            else if (c == '\t') sb.Append("\\t");
            else if (c < 0x20) sb.AppendFormat("\\u{0:X4}", (int)c);
            else sb.Append(c);
        }
        return sb.ToString();
    }

    static void Emit(string json) {
        if (_serviceMode) {
            BroadcastPipe(json);
            return;
        }
        lock (OutLock) {
            Console.WriteLine(json);
            Console.Out.Flush();
        }
    }

    static void WritePipeLine(IntPtr pipe, string json) {
        byte[] bytes = Encoding.UTF8.GetBytes(json + "\n");
        uint written;
        if (!WriteFile(pipe, bytes, (uint)bytes.Length, out written, IntPtr.Zero) || written != (uint)bytes.Length) {
            throw new System.IO.IOException("Pipe write failed");
        }
    }

    static void BroadcastPipe(string json) {
        if (json.StartsWith("{\"type\":\"status\"", StringComparison.Ordinal)) {
            _lastServiceStatus = json;
        }
        lock (PipeClientsLock) {
            for (int i = PipeClients.Count - 1; i >= 0; i--) {
                IntPtr h = PipeClients[i];
                try {
                    WritePipeLine(h, json);
                } catch {
                    try { DisconnectNamedPipe(h); } catch {}
                    try { CloseHandle(h); } catch {}
                    PipeClients.RemoveAt(i);
                }
            }
        }
    }

    static void AcceptPipeClients() {
        IntPtr sd = IntPtr.Zero;
        uint sdSize = 0;
        bool hasSd = ConvertStringSecurityDescriptorToSecurityDescriptor(EtwPipeSddl, 1, out sd, out sdSize);
        try {
            while (!_stopping) {
                var sa = new SECURITY_ATTRIBUTES {
                    nLength = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)),
                    lpSecurityDescriptor = hasSd ? sd : IntPtr.Zero,
                    bInheritHandle = 0,
                };
                IntPtr pipe = CreateNamedPipe(
                    EtwPipeName,
                    PIPE_ACCESS_OUTBOUND,
                    PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
                    PIPE_UNLIMITED_INSTANCES,
                    4096,
                    0,
                    0,
                    ref sa);
                if (pipe == INVALID_HANDLE_VALUE) {
                    Thread.Sleep(500);
                    continue;
                }
                bool connected = ConnectNamedPipe(pipe, IntPtr.Zero) || Marshal.GetLastWin32Error() == ERROR_PIPE_CONNECTED;
                if (!connected || _stopping) {
                    try { CloseHandle(pipe); } catch {}
                    continue;
                }
                try {
                    WritePipeLine(pipe, _lastServiceStatus);
                    lock (PipeClientsLock) {
                        PipeClients.Add(pipe);
                    }
                } catch {
                    try { DisconnectNamedPipe(pipe); } catch {}
                    try { CloseHandle(pipe); } catch {}
                }
            }
        } finally {
            if (sd != IntPtr.Zero) LocalFree(sd);
        }
    }

    static string ExtractJsonStringField(string json, string field) {
        string key = "\"" + field + "\":\"";
        int idx = json.IndexOf(key, StringComparison.Ordinal);
        if (idx < 0) return "";
        int start = idx + key.Length;
        var sb = new StringBuilder();
        for (int i = start; i < json.Length; i++) {
            char c = json[i];
            if (c == '\\' && i + 1 < json.Length) {
                i++;
                sb.Append(json[i]);
            } else if (c == '"') {
                break;
            } else {
                sb.Append(c);
            }
        }
        return sb.ToString();
    }

    static void HandlePipeLine(string line) {
        string trimmed = line.Trim();
        if (trimmed.Length == 0) return;
        if (trimmed.StartsWith("{\"type\":\"trigger\"", StringComparison.Ordinal)) {
            Emit(trimmed);
        } else if (trimmed.StartsWith("{\"type\":\"status\"", StringComparison.Ordinal)) {
            var parsed = new List<string>();
            int arrStart = trimmed.IndexOf('[');
            int arrEnd = trimmed.LastIndexOf(']');
            if (arrStart >= 0 && arrEnd > arrStart + 1) {
                string inner = trimmed.Substring(arrStart + 1, arrEnd - arrStart - 1);
                bool inStr = false;
                var sb = new StringBuilder();
                for (int i = 0; i < inner.Length; i++) {
                    char c = inner[i];
                    if (inStr) {
                        if (c == '\\' && i + 1 < inner.Length) {
                            i++;
                            sb.Append(inner[i]);
                        } else if (c == '"') {
                            inStr = false;
                            if (sb.Length > 0) parsed.Add(sb.ToString());
                            sb.Clear();
                        } else {
                            sb.Append(c);
                        }
                    } else if (c == '"') {
                        inStr = true;
                        sb.Clear();
                    }
                }
            }
            lock (ClientsLock) {
                PipeHfpDevices.Clear();
                PipeHfpDevices.AddRange(parsed);
            }
            EmitStatus();
        }
    }

    static void RunPipeClient() {
        var buf = new byte[4096];
        var pending = new StringBuilder();
        while (!_stopping) {
            IntPtr h = CreateFile(EtwPipeName, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, IntPtr.Zero, OPEN_EXISTING, 0, IntPtr.Zero);
            if (h == INVALID_HANDLE_VALUE) {
                if (_pipeConnected) {
                    _pipeConnected = false;
                    lock (ClientsLock) { PipeHfpDevices.Clear(); }
                    EmitStatus();
                }
                for (int i = 0; i < 20 && !_stopping; i++) Thread.Sleep(100);
                continue;
            }
            _pipeConnected = true;
            pending.Clear();
            try {
                while (!_stopping) {
                    uint n;
                    if (!ReadFile(h, buf, (uint)buf.Length, out n, IntPtr.Zero) || n == 0) break;
                    pending.Append(Encoding.UTF8.GetString(buf, 0, (int)n));
                    string text = pending.ToString();
                    int idx;
                    while ((idx = text.IndexOf('\n')) >= 0) {
                        string line = text.Substring(0, idx);
                        text = text.Substring(idx + 1);
                        HandlePipeLine(line);
                    }
                    if (text.Length > 16384) text = "";
                    pending.Clear();
                    pending.Append(text);
                }
            } catch {
            } finally {
                try { CloseHandle(h); } catch {}
                _pipeConnected = false;
                lock (ClientsLock) { PipeHfpDevices.Clear(); }
                EmitStatus();
            }
            for (int i = 0; i < 20 && !_stopping; i++) Thread.Sleep(100);
        }
    }

    static void EmitStatus() {
        var names = new List<string>();
        lock (ClientsLock) {
            foreach (var c in Clients.Values) {
                if (c.Ready && !c.Closed) names.Add("\"" + JsonEscape(c.Name) + "\"");
            }
            if (_etwActive) {
                foreach (var name in EtwHfpDevices.Values) {
                    names.Add("\"" + JsonEscape(name) + "\"");
                }
            } else if (_pipeConnected) {
                foreach (var name in PipeHfpDevices) {
                    names.Add("\"" + JsonEscape(name) + "\"");
                }
            }
        }
        names.Sort(StringComparer.OrdinalIgnoreCase);
        string payload = "{\"type\":\"status\",\"devices\":[" + string.Join(",", names.ToArray()) + "]}";
        if (payload != _lastStatus) {
            _lastStatus = payload;
            Emit(payload);
        }
    }

    // Decodes a Microsoft-Windows-BTH-BTHPORT event 402 (HCIRAW) payload:
    //   [0] direction (0x01 = RX from controller)
    //   [1..2] flags
    //   [3] packet type (0x03 = RX ACL)
    //   [4..7] uint32 LE HCI payload length
    //   [8..] HCI ACL header -> L2CAP -> RFCOMM UIH -> ASCII AT line
    // Returns "start" for AT+BVRA=1, "stop" for AT+BVRA=0, or null otherwise.
    public static string ParseHciRawBvra(byte[] raw) {
        if (raw == null || raw.Length < 18) return null;
        if (raw[0] != 0x01 || raw[3] != 0x03) return null;
        uint hciLen = (uint)(raw[4] | (raw[5] << 8) | (raw[6] << 16) | (raw[7] << 24));
        if (hciLen < 9 || 8 + hciLen > (uint)raw.Length) return null;

        int hciOff = 8;
        ushort handleFlags = (ushort)(raw[hciOff] | (raw[hciOff + 1] << 8));
        int pb = (handleFlags >> 12) & 0x03;
        if (pb != 0x02) return null; // First packet of an L2CAP PDU only.
        int aclLen = raw[hciOff + 2] | (raw[hciOff + 3] << 8);
        if (aclLen < 4 || hciOff + 4 + aclLen > raw.Length) return null;

        int l2capOff = hciOff + 4;
        int l2capLen = raw[l2capOff] | (raw[l2capOff + 1] << 8);
        int l2capCid = raw[l2capOff + 2] | (raw[l2capOff + 3] << 8);
        if (l2capCid < 0x0040) return null; // Dynamic channel only (ignore signaling/SDP).
        int rfcommOff = l2capOff + 4;
        int rfcommEnd = rfcommOff + l2capLen;
        if (l2capLen < 4 || rfcommEnd > l2capOff + 4 + aclLen - 4 || rfcommEnd > raw.Length) return null;

        byte addr = raw[rfcommOff];
        if ((addr & 0x01) == 0) return null; // EA bit must be set.
        int dlci = (addr >> 2) & 0x3F;
        if (dlci == 0) return null; // Skip RFCOMM multiplexer control channel.
        byte ctrl = raw[rfcommOff + 1];
        if ((ctrl & 0xEF) != 0xEF) return null; // UIH frame only.

        int lenOff = rfcommOff + 2;
        if (lenOff >= rfcommEnd) return null;
        int infoLen;
        int payloadOff;
        if ((raw[lenOff] & 0x01) != 0) {
            infoLen = raw[lenOff] >> 1;
            payloadOff = lenOff + 1;
        } else {
            if (lenOff + 1 >= rfcommEnd) return null;
            infoLen = (raw[lenOff] >> 1) | (raw[lenOff + 1] << 7);
            payloadOff = lenOff + 2;
        }
        if (ctrl == 0xFF) payloadOff++; // P/F bit indicates 1-byte credit field.
        if (infoLen < 9 || payloadOff + infoLen > rfcommEnd) return null;

        string line = Encoding.ASCII.GetString(raw, payloadOff, infoLen).Trim();
        if (line.Equals("AT+BVRA=1", StringComparison.OrdinalIgnoreCase)) return "start";
        if (line.Equals("AT+BVRA=0", StringComparison.OrdinalIgnoreCase)) return "stop";
        return null;
    }

    static IntPtr AllocEtwProps(string name) {
        int propsSize = Marshal.SizeOf(typeof(EVENT_TRACE_PROPERTIES));
        int nameBytes = (name.Length + 1) * 2;
        int totalSize = propsSize + nameBytes + 16;
        IntPtr buf = Marshal.AllocHGlobal(totalSize);
        for (int i = 0; i < totalSize; i++) Marshal.WriteByte(buf, i, 0);

        var p = new EVENT_TRACE_PROPERTIES();
        p.Wnode.BufferSize = (uint)totalSize;
        p.Wnode.Flags = WNODE_FLAG_TRACED_GUID;
        p.Wnode.ClientContext = 1;
        p.BufferSize = 64;
        p.MinimumBuffers = 4;
        p.MaximumBuffers = 32;
        p.LogFileMode = EVENT_TRACE_REAL_TIME_MODE;
        p.FlushTimer = 1;
        p.LoggerNameOffset = (uint)propsSize;
        Marshal.StructureToPtr(p, buf, false);
        byte[] nb = Encoding.Unicode.GetBytes(name + "\0");
        Marshal.Copy(nb, 0, IntPtr.Add(buf, propsSize), nb.Length);
        return buf;
    }

    static string GetEtwDeviceName() {
        lock (ClientsLock) {
            foreach (var name in EtwHfpDevices.Values) return name;
        }
        return "";
    }

    static void OnEtwEvent(IntPtr ptr) {
        if (_stopping || ptr == IntPtr.Zero) return;
        var rec = (EVENT_RECORD)Marshal.PtrToStructure(ptr, typeof(EVENT_RECORD));
        if (rec.EventHeader.EventDescriptor.Id != BTHPORT_EVENT_HCIRAW) return;
        int len = rec.UserDataLength;
        if (len < 18 || rec.UserData == IntPtr.Zero) return;
        byte[] data = new byte[len];
        Marshal.Copy(rec.UserData, data, 0, len);
        string action = ParseHciRawBvra(data);
        if (action == null) return;
        string device = GetEtwDeviceName();
        Emit("{\"type\":\"trigger\",\"action\":\"" + action + "\",\"device\":\"" + JsonEscape(device) + "\"}");
    }

    static bool StartEtwMonitor() {
        try {
            IntPtr stopProps = AllocEtwProps(EtwSessionName);
            ControlTrace(0, EtwSessionName, stopProps, EVENT_TRACE_CONTROL_STOP);
            Marshal.FreeHGlobal(stopProps);

            IntPtr startProps = AllocEtwProps(EtwSessionName);
            ulong sessionHandle;
            uint rc = StartTrace(out sessionHandle, EtwSessionName, startProps);
            Marshal.FreeHGlobal(startProps);
            if (rc != 0) return false;
            _etwSessionHandle = sessionHandle;

            Guid prov = BTHPORT_GUID;
            rc = EnableTraceEx2(sessionHandle, ref prov, EVENT_CONTROL_CODE_ENABLE_PROVIDER, TRACE_LEVEL_VERBOSE, KEYWORD_HCIRAW, 0, 0, IntPtr.Zero);
            if (rc != 0) {
                StopEtwMonitor();
                return false;
            }

            _etwCallback = OnEtwEvent;
            var logfile = new EVENT_TRACE_LOGFILE();
            logfile.LoggerName = EtwSessionName;
            logfile.ProcessTraceMode = PROCESS_TRACE_MODE_REAL_TIME | PROCESS_TRACE_MODE_EVENT_RECORD;
            logfile.EventRecordCallback = _etwCallback;

            ulong traceHandle = OpenTrace(ref logfile);
            if (traceHandle == INVALID_PROCESSTRACE_HANDLE) {
                StopEtwMonitor();
                return false;
            }
            _etwTraceHandle = traceHandle;
            _etwActive = true;
            _etwThread = new Thread(() => {
                try {
                    ProcessTrace(new ulong[] { traceHandle }, 1, IntPtr.Zero, IntPtr.Zero);
                } catch {}
                finally {
                    if (_etwTraceHandle == traceHandle) _etwActive = false;
                }
            }) { IsBackground = true };
            _etwThread.Start();
            return true;
        } catch {
            StopEtwMonitor();
            return false;
        }
    }

    static void StopEtwMonitor() {
        _etwActive = false;
        ulong traceHandle = _etwTraceHandle;
        _etwTraceHandle = INVALID_PROCESSTRACE_HANDLE;
        if (traceHandle != INVALID_PROCESSTRACE_HANDLE) {
            try { CloseTrace(traceHandle); } catch {}
        }
        ulong sessionHandle = _etwSessionHandle;
        _etwSessionHandle = 0;
        if (sessionHandle != 0) {
            try {
                IntPtr endProps = AllocEtwProps(EtwSessionName);
                ControlTrace(sessionHandle, EtwSessionName, endProps, EVENT_TRACE_CONTROL_STOP);
                Marshal.FreeHGlobal(endProps);
            } catch {}
        }
    }

    static void SendAt(IntPtr sock, string reply) {
        byte[] data = Encoding.ASCII.GetBytes(reply);
        send(sock, data, data.Length, 0);
    }

    static void HandleAtLine(Client client, string cmd) {
        string trimmed = cmd.Trim();
        if (trimmed.Length == 0) return;

        if (trimmed.StartsWith("AT+BRSF=", StringComparison.OrdinalIgnoreCase)) {
            SendAt(client.Socket, "\r\n+BRSF: 4\r\n\r\nOK\r\n");
            if (!client.Ready) {
                client.Ready = true;
                EmitStatus();
            }
        } else if (trimmed.StartsWith("AT+CIND=?", StringComparison.OrdinalIgnoreCase)) {
            SendAt(client.Socket, "\r\n+CIND: (\"service\",(0-1)),(\"call\",(0-1)),(\"callsetup\",(0-3)),(\"callheld\",(0-2)),(\"signal\",(0-5)),(\"roam\",(0-1)),(\"battchg\",(0-5))\r\n\r\nOK\r\n");
        } else if (trimmed.StartsWith("AT+CIND?", StringComparison.OrdinalIgnoreCase)) {
            SendAt(client.Socket, "\r\n+CIND: 1,0,0,0,5,0,5\r\n\r\nOK\r\n");
        } else if (trimmed.StartsWith("AT+CHLD=?", StringComparison.OrdinalIgnoreCase)) {
            SendAt(client.Socket, "\r\n+CHLD: (0,1,2,3,4)\r\n\r\nOK\r\n");
        } else if (trimmed.StartsWith("AT+BIND=?", StringComparison.OrdinalIgnoreCase)) {
            SendAt(client.Socket, "\r\n+BIND: (1,2)\r\n\r\nOK\r\n");
        } else if (trimmed.StartsWith("AT+BIND?", StringComparison.OrdinalIgnoreCase)) {
            SendAt(client.Socket, "\r\n+BIND: 1,1\r\n+BIND: 2,1\r\n\r\nOK\r\n");
        } else if (trimmed.Equals("AT+BVRA=1", StringComparison.OrdinalIgnoreCase)) {
            SendAt(client.Socket, "\r\nOK\r\n");
            Emit("{\"type\":\"trigger\",\"action\":\"start\",\"device\":\"" + JsonEscape(client.Name) + "\"}");
        } else if (trimmed.Equals("AT+BVRA=0", StringComparison.OrdinalIgnoreCase)) {
            SendAt(client.Socket, "\r\nOK\r\n");
            Emit("{\"type\":\"trigger\",\"action\":\"stop\",\"device\":\"" + JsonEscape(client.Name) + "\"}");
        } else if (trimmed.StartsWith("AT", StringComparison.OrdinalIgnoreCase)) {
            SendAt(client.Socket, "\r\nOK\r\n");
        }
    }

    static void CloseClient(Client client) {
        if (client == null || client.Closed) return;
        client.Closed = true;
        IntPtr s = client.Socket;
        client.Socket = INVALID_SOCKET;
        if (s != INVALID_SOCKET) {
            try { closesocket(s); } catch {}
        }
    }

    static void RunClient(object state) {
        var client = (Client)state;
        IntPtr sock = INVALID_SOCKET;
        try {
            sock = socket(AF_BTH, SOCK_STREAM, BTHPROTO_RFCOMM);
            if (sock == INVALID_SOCKET) return;
            lock (ClientsLock) {
                if (_stopping || client.Closed) { closesocket(sock); return; }
                client.Socket = sock;
            }
            var sa = new SOCKADDR_BTH {
                addressFamily = AF_BTH,
                btAddr = client.Address,
                serviceClassId = UUID_HFP,
                port = 0,
            };
            if (connect(sock, ref sa, Marshal.SizeOf(typeof(SOCKADDR_BTH))) != 0) return;

            int timeoutMs = 500;
            setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, ref timeoutMs, sizeof(int));

            var buffer = new byte[1024];
            var pending = new StringBuilder();
            while (!_stopping && !client.Closed) {
                int n = recv(sock, buffer, buffer.Length, 0);
                if (n > 0) {
                    pending.Append(Encoding.ASCII.GetString(buffer, 0, n));
                    string text = pending.ToString();
                    int idx;
                    while ((idx = text.IndexOfAny(new[] { '\r', '\n' })) >= 0) {
                        string line = text.Substring(0, idx);
                        text = text.Substring(idx + 1);
                        HandleAtLine(client, line);
                    }
                    if (text.Length > 4096) break;
                    pending.Clear();
                    pending.Append(text);
                } else if (n == 0) {
                    break;
                } else {
                    if (WSAGetLastError() == WSAETIMEDOUT) continue;
                    break;
                }
            }
        } catch {
        } finally {
            lock (ClientsLock) {
                CloseClient(client);
                Client existing;
                if (Clients.TryGetValue(client.Address, out existing) && existing == client) {
                    Clients.Remove(client.Address);
                    CooldownUntil[client.Address] = DateTime.UtcNow.AddSeconds(10);
                }
            }
            EmitStatus();
        }
    }

    static void FindConnectedHeadsets(out Dictionary<ulong, string> directRfcomm, out Dictionary<ulong, string> hfpEnabled) {
        directRfcomm = new Dictionary<ulong, string>();
        hfpEnabled = new Dictionary<ulong, string>();
        var sp = new BLUETOOTH_DEVICE_SEARCH_PARAMS {
            dwSize = (uint)Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_SEARCH_PARAMS)),
            fReturnAuthenticated = true,
            fReturnRemembered = true,
            fReturnConnected = true,
        };
        var info = new BLUETOOTH_DEVICE_INFO { dwSize = (uint)Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_INFO)) };
        IntPtr h = BluetoothFindFirstDevice(ref sp, ref info);
        if (h == IntPtr.Zero) return;
        try {
            do {
                if (info.fConnected && info.fAuthenticated) {
                    uint count = 32;
                    var guids = new Guid[count];
                    uint rc = BluetoothEnumerateInstalledServices(IntPtr.Zero, ref info, ref count, guids);
                    if (rc == 0) {
                        bool hasA2dp = false, hasHfp = false;
                        for (int i = 0; i < count; i++) {
                            if (guids[i] == UUID_A2DP_SINK) hasA2dp = true;
                            if (guids[i] == UUID_HFP) hasHfp = true;
                        }
                        string name = string.IsNullOrEmpty(info.szName) ? info.Address.ToString("X12") : info.szName;
                        if (hasA2dp && !hasHfp) {
                            directRfcomm[info.Address] = name;
                        } else if (hasA2dp && hasHfp) {
                            hfpEnabled[info.Address] = name;
                        }
                    }
                }
                info.dwSize = (uint)Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_INFO));
            } while (BluetoothFindNextDevice(h, ref info));
        } finally {
            BluetoothFindDeviceClose(h);
        }
    }

    public static void CompileCheck() {
        Console.WriteLine("CortanaHfpRfcomm compiled OK (SOCKADDR_BTH=" + Marshal.SizeOf(typeof(SOCKADDR_BTH)) + "B, EVENT_RECORD=" + Marshal.SizeOf(typeof(EVENT_RECORD)) + "B, EVENT_TRACE_LOGFILE=" + Marshal.SizeOf(typeof(EVENT_TRACE_LOGFILE)) + "B)");
    }

    public static int RunEtwService() {
        _serviceMode = true;
        var acceptThread = new Thread(AcceptPipeClients) { IsBackground = true };
        acceptThread.Start();
        DateTime nextEtwAttempt = DateTime.MinValue;
        int etwBackoffMs = 1000;
        try {
            while (!_stopping) {
                if (!_etwActive && DateTime.UtcNow >= nextEtwAttempt) {
                    StopEtwMonitor();
                    if (StartEtwMonitor()) {
                        etwBackoffMs = 1000;
                    } else {
                        nextEtwAttempt = DateTime.UtcNow.AddMilliseconds(etwBackoffMs);
                        etwBackoffMs = Math.Min(etwBackoffMs * 2, 10000);
                    }
                }
                Dictionary<ulong, string> directUnused;
                Dictionary<ulong, string> hfpEnabled;
                FindConnectedHeadsets(out directUnused, out hfpEnabled);
                lock (ClientsLock) {
                    EtwHfpDevices.Clear();
                    foreach (var kv in hfpEnabled) EtwHfpDevices[kv.Key] = kv.Value;
                }
                EmitStatus();
                for (int i = 0; i < 25 && !_stopping; i++) Thread.Sleep(100);
            }
            return 0;
        } finally {
            _stopping = true;
            StopEtwMonitor();
            lock (PipeClientsLock) {
                foreach (var h in PipeClients) {
                    try { DisconnectNamedPipe(h); } catch {}
                    try { CloseHandle(h); } catch {}
                }
                PipeClients.Clear();
            }
        }
    }

    public static int Run() {
        WSADATA wsa;
        if (WSAStartup(0x0202, out wsa) != 0) return 1;

        var stdinWatcher = new Thread(() => {
            try {
                while (Console.In.Read() != -1) {}
            } catch {}
            _stopping = true;
            StopEtwMonitor();
            lock (ClientsLock) {
                foreach (var c in Clients.Values) CloseClient(c);
            }
        }) { IsBackground = true };
        stdinWatcher.Start();

        // Try direct ETW first (works when elevated or in Performance Log Users).
        // Otherwise fall back to reading from the background SYSTEM helper pipe.
        bool directEtwCapable = StartEtwMonitor();
        DateTime nextDirectEtwAttempt = DateTime.MinValue;
        int directEtwBackoffMs = 1000;
        if (!directEtwCapable) {
            _pipeClientThread = new Thread(RunPipeClient) { IsBackground = true };
            _pipeClientThread.Start();
        }
        Emit("{\"type\":\"status\",\"devices\":[]}");
        try {
            while (!_stopping) {
                if (directEtwCapable && !_etwActive && DateTime.UtcNow >= nextDirectEtwAttempt) {
                    StopEtwMonitor();
                    if (StartEtwMonitor()) {
                        directEtwBackoffMs = 1000;
                    } else {
                        nextDirectEtwAttempt = DateTime.UtcNow.AddMilliseconds(directEtwBackoffMs);
                        directEtwBackoffMs = Math.Min(directEtwBackoffMs * 2, 10000);
                    }
                }
                Dictionary<ulong, string> eligible;
                Dictionary<ulong, string> hfpEnabled;
                FindConnectedHeadsets(out eligible, out hfpEnabled);
                var toStart = new List<Client>();
                lock (ClientsLock) {
                    EtwHfpDevices.Clear();
                    foreach (var kv in hfpEnabled) EtwHfpDevices[kv.Key] = kv.Value;

                    var toClose = new List<ulong>();
                    foreach (var kv in Clients) {
                        if (!eligible.ContainsKey(kv.Key)) toClose.Add(kv.Key);
                    }
                    foreach (ulong addr in toClose) {
                        CloseClient(Clients[addr]);
                        Clients.Remove(addr);
                    }
                    var now = DateTime.UtcNow;
                    foreach (var kv in eligible) {
                        if (Clients.ContainsKey(kv.Key)) continue;
                        DateTime until;
                        if (CooldownUntil.TryGetValue(kv.Key, out until) && now < until) continue;
                        var client = new Client { Address = kv.Key, Name = kv.Value };
                        Clients[kv.Key] = client;
                        toStart.Add(client);
                    }
                }
                if (toStart.Count > 0) {
                    foreach (var client in toStart) {
                        var t = new Thread(RunClient) { IsBackground = true };
                        t.Start(client);
                    }
                }
                EmitStatus();
                for (int i = 0; i < 25 && !_stopping; i++) Thread.Sleep(100);
            }
            return 0;
        } finally {
            _stopping = true;
            StopEtwMonitor();
            lock (ClientsLock) {
                foreach (var c in Clients.Values) CloseClient(c);
                Clients.Clear();
                EtwHfpDevices.Clear();
            }
            WSACleanup();
        }
    }
}
'@

if ($Check) {
    [CortanaHfpRfcomm]::CompileCheck()
    return
}

if ($EtwService) {
    exit [CortanaHfpRfcomm]::RunEtwService()
}

exit [CortanaHfpRfcomm]::Run()
