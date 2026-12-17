# Windows Bluetooth HFP (0x111E) RFCOMM listener for headsets with Handsfree Telephony unchecked.
param([switch]$Check)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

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

    class Client {
        public ulong Address;
        public string Name;
        public IntPtr Socket = INVALID_SOCKET;
        public volatile bool Closed;
        public bool Ready;
    }

    static readonly object OutLock = new object();
    static readonly object ClientsLock = new object();
    static readonly Dictionary<ulong, Client> Clients = new Dictionary<ulong, Client>();
    static readonly Dictionary<ulong, DateTime> CooldownUntil = new Dictionary<ulong, DateTime>();
    static volatile bool _stopping;
    static string _lastStatus = "";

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
        lock (OutLock) {
            Console.WriteLine(json);
            Console.Out.Flush();
        }
    }

    static void EmitStatus() {
        var names = new List<string>();
        lock (ClientsLock) {
            foreach (var c in Clients.Values) {
                if (c.Ready && !c.Closed) names.Add("\"" + JsonEscape(c.Name) + "\"");
            }
        }
        names.Sort(StringComparer.OrdinalIgnoreCase);
        string payload = "{\"type\":\"status\",\"devices\":[" + string.Join(",", names.ToArray()) + "]}";
        if (payload != _lastStatus) {
            _lastStatus = payload;
            Emit(payload);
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

    static Dictionary<ulong, string> FindEligibleHeadsets() {
        var result = new Dictionary<ulong, string>();
        var sp = new BLUETOOTH_DEVICE_SEARCH_PARAMS {
            dwSize = (uint)Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_SEARCH_PARAMS)),
            fReturnAuthenticated = true,
            fReturnRemembered = true,
            fReturnConnected = true,
        };
        var info = new BLUETOOTH_DEVICE_INFO { dwSize = (uint)Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_INFO)) };
        IntPtr h = BluetoothFindFirstDevice(ref sp, ref info);
        if (h == IntPtr.Zero) return result;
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
                        if (hasA2dp && !hasHfp) {
                            result[info.Address] = string.IsNullOrEmpty(info.szName) ? info.Address.ToString("X12") : info.szName;
                        }
                    }
                }
                info.dwSize = (uint)Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_INFO));
            } while (BluetoothFindNextDevice(h, ref info));
        } finally {
            BluetoothFindDeviceClose(h);
        }
        return result;
    }

    public static void CompileCheck() {
        Console.WriteLine("CortanaHfpRfcomm compiled OK (SOCKADDR_BTH=" + Marshal.SizeOf(typeof(SOCKADDR_BTH)) + "B)");
    }

    public static int Run() {
        WSADATA wsa;
        if (WSAStartup(0x0202, out wsa) != 0) return 1;

        var stdinWatcher = new Thread(() => {
            try {
                while (Console.In.Read() != -1) {}
            } catch {}
            _stopping = true;
            lock (ClientsLock) {
                foreach (var c in Clients.Values) CloseClient(c);
            }
        }) { IsBackground = true };
        stdinWatcher.Start();

        Emit("{\"type\":\"status\",\"devices\":[]}");
        try {
            while (!_stopping) {
                var eligible = FindEligibleHeadsets();
                var toStart = new List<Client>();
                lock (ClientsLock) {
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
            lock (ClientsLock) {
                foreach (var c in Clients.Values) CloseClient(c);
                Clients.Clear();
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

exit [CortanaHfpRfcomm]::Run()
