/* Speaks text with a Windows OneCore voice to a WAV file, under Wine:
       eva-say <voice token id> <out.wav> <text> [rate] [pitch]
   Rate and pitch use the Windows speech scale of -10 to 10, 0 being the voice's own.
   Built with mingw-w64 for packages, or by lib/linux-eva.js with winegcc. It drives the voice's ISpTTSEngine itself and collects
   the audio, so it needs only the engine, the OneCore speech runtime and the voice's registry token. */
#define COBJMACROS
#define PSAPI_VERSION 2
#include <windows.h>
#include <stdio.h>
#include <string.h>
#include <psapi.h>
#include <sapi.h>
#include <initguid.h>

/* --- The engine's side of the speech API. Its header, sapiddk.h, comes with Wine's compiler but
   not with mingw-w64, so the declarations used here are written out for both. */
typedef enum { SPVST_SENTENCE = 1 } SPVSKIPTYPE;
typedef struct SPVTEXTFRAG { struct SPVTEXTFRAG *pNext; SPVSTATE State; LPCWSTR pTextStart; ULONG ulTextLen; ULONG ulTextSrcOffset; } SPVTEXTFRAG;
typedef struct ISpTTSEngineSite { const struct ISpTTSEngineSiteVtbl *lpVtbl; } ISpTTSEngineSite;
typedef struct ISpTTSEngineSiteVtbl {
    HRESULT (WINAPI *QueryInterface)(ISpTTSEngineSite *, REFIID, void **);
    ULONG (WINAPI *AddRef)(ISpTTSEngineSite *);
    ULONG (WINAPI *Release)(ISpTTSEngineSite *);
    HRESULT (WINAPI *AddEvents)(ISpTTSEngineSite *, const SPEVENT *, ULONG);
    HRESULT (WINAPI *GetEventInterest)(ISpTTSEngineSite *, ULONGLONG *);
    DWORD (WINAPI *GetActions)(ISpTTSEngineSite *);
    HRESULT (WINAPI *Write)(ISpTTSEngineSite *, const void *, ULONG, ULONG *);
    HRESULT (WINAPI *GetRate)(ISpTTSEngineSite *, LONG *);
    HRESULT (WINAPI *GetVolume)(ISpTTSEngineSite *, USHORT *);
    HRESULT (WINAPI *GetSkipInfo)(ISpTTSEngineSite *, SPVSKIPTYPE *, LONG *);
    HRESULT (WINAPI *CompleteSkip)(ISpTTSEngineSite *, LONG);
} ISpTTSEngineSiteVtbl;
typedef struct ISpTTSEngine { const struct ISpTTSEngineVtbl *lpVtbl; } ISpTTSEngine;
typedef struct ISpTTSEngineVtbl {
    HRESULT (WINAPI *QueryInterface)(ISpTTSEngine *, REFIID, void **);
    ULONG (WINAPI *AddRef)(ISpTTSEngine *);
    ULONG (WINAPI *Release)(ISpTTSEngine *);
    HRESULT (WINAPI *Speak)(ISpTTSEngine *, DWORD, REFGUID, const WAVEFORMATEX *, const SPVTEXTFRAG *, ISpTTSEngineSite *);
    HRESULT (WINAPI *GetOutputFormat)(ISpTTSEngine *, const GUID *, const WAVEFORMATEX *, GUID *, WAVEFORMATEX **);
} ISpTTSEngineVtbl;
#define ISpTTSEngine_QueryInterface(engine, riid, obj) (engine)->lpVtbl->QueryInterface(engine, riid, obj)
#define ISpTTSEngine_Speak(engine, flags, format, wfx, frags, site) (engine)->lpVtbl->Speak(engine, flags, format, wfx, frags, site)
#define ISpTTSEngine_GetOutputFormat(engine, target, target_wfx, format, wfx) (engine)->lpVtbl->GetOutputFormat(engine, target, target_wfx, format, wfx)

DEFINE_GUID(IID_ISpEventSink, 0xbe7a9cc9, 0x5f9e, 0x11d2, 0x96,0x0f, 0x00,0xc0,0x4f,0x8e,0xe6,0x28);
DEFINE_GUID(IID_ISpTTSEngineSite, 0x9880499b, 0xcce9, 0x11d2, 0xb5,0x03, 0x00,0xc0,0x4f,0x79,0x73,0x96);
DEFINE_GUID(IID_ISpTTSEngine, 0xa74d7c8e, 0x4cc5, 0x4f2f, 0xa6,0xeb, 0x80,0x4d,0xee,0x18,0x50,0x0e);
DEFINE_GUID(IID_ISpObjectToken, 0x14056589, 0xe16c, 0x11d2, 0xbb,0x90, 0x00,0xc0,0x4f,0x8e,0xe6,0xc0);
DEFINE_GUID(IID_ISpObjectWithToken, 0x5b559f40, 0xe952, 0x11d2, 0xbb,0x91, 0x00,0xc0,0x4f,0x8e,0xe6,0xc0);
/* The OneCore runtime's own SpObjectToken class, not the desktop speech API's. */
DEFINE_GUID(CLSID_OneCoreObjectToken, 0x9ff65b15, 0xf7b4, 0x4858, 0xbf,0xe6, 0xdb,0x20,0x83,0xde,0xdf,0x68);

static HANDLE out;
static ULONG written;

/* --- The engine writes its audio to this site. */
static HRESULT WINAPI site_QueryInterface(ISpTTSEngineSite *iface, REFIID riid, void **obj)
{
    if (IsEqualIID(riid, &IID_IUnknown) || IsEqualIID(riid, &IID_ISpEventSink) || IsEqualIID(riid, &IID_ISpTTSEngineSite))
    { *obj = iface; return S_OK; }
    *obj = NULL; return E_NOINTERFACE;
}
static ULONG WINAPI site_AddRef(ISpTTSEngineSite *iface) { return 2; }
static ULONG WINAPI site_Release(ISpTTSEngineSite *iface) { return 1; }
static HRESULT WINAPI site_AddEvents(ISpTTSEngineSite *iface, const SPEVENT *events, ULONG count) { return S_OK; }
static HRESULT WINAPI site_GetEventInterest(ISpTTSEngineSite *iface, ULONGLONG *interest) { *interest = 0; return S_OK; }
static DWORD WINAPI site_GetActions(ISpTTSEngineSite *iface) { return 0; }
static HRESULT WINAPI site_Write(ISpTTSEngineSite *iface, const void *buf, ULONG cb, ULONG *cb_written)
{
    DWORD done;
    if (!WriteFile(out, buf, cb, &done, NULL)) return HRESULT_FROM_WIN32(GetLastError());
    written += done;
    if (cb_written) *cb_written = done;
    return S_OK;
}
static HRESULT WINAPI site_GetRate(ISpTTSEngineSite *iface, LONG *rate) { *rate = 0; return S_OK; }
static HRESULT WINAPI site_GetVolume(ISpTTSEngineSite *iface, USHORT *volume) { *volume = 100; return S_OK; }
static HRESULT WINAPI site_GetSkipInfo(ISpTTSEngineSite *iface, SPVSKIPTYPE *type, LONG *count) { *type = SPVST_SENTENCE; *count = 0; return S_OK; }
static HRESULT WINAPI site_CompleteSkip(ISpTTSEngineSite *iface, LONG count) { return S_OK; }
static ISpTTSEngineSiteVtbl site_vtbl = { site_QueryInterface, site_AddRef, site_Release, site_AddEvents, site_GetEventInterest,
    site_GetActions, site_Write, site_GetRate, site_GetVolume, site_GetSkipInfo, site_CompleteSkip };
static ISpTTSEngineSite site = { &site_vtbl };

/* --- The runtime sizes its pronunciation dictionary from the page file (commit limit minus RAM)
   and fails with E_OUTOFMEMORY when that is zero, as it is under Wine on a machine without swap.
   Replace GlobalMemoryStatusEx for this process with one that always reports a page file. */
static BOOL WINAPI padded_GlobalMemoryStatusEx(MEMORYSTATUSEX *status)
{
    const ULONGLONG pad = (ULONGLONG)1 << 32;
    PERFORMANCE_INFORMATION info = { sizeof(info) };
    if (!status || status->dwLength != sizeof(*status)) { SetLastError(ERROR_INVALID_PARAMETER); return FALSE; }
    if (!K32GetPerformanceInfo(&info, sizeof(info))) return FALSE;
    status->ullTotalPhys = (ULONGLONG)info.PhysicalTotal * info.PageSize;
    status->ullAvailPhys = (ULONGLONG)info.PhysicalAvailable * info.PageSize;
    status->dwMemoryLoad = info.PhysicalTotal ? (DWORD)(100 - 100 * (ULONGLONG)info.PhysicalAvailable / info.PhysicalTotal) : 0;
    status->ullTotalPageFile = status->ullTotalPhys + pad;
    status->ullAvailPageFile = status->ullAvailPhys + pad;
    status->ullTotalVirtual = status->ullAvailVirtual = 0x7ffffffe0000;
    status->ullAvailExtendedVirtual = 0;
    return TRUE;
}
static void report_page_file(void)
{
    BYTE *code = (BYTE *)GetProcAddress(GetModuleHandleW(L"kernel32.dll"), "GlobalMemoryStatusEx");
    BYTE jump[12] = { 0x48, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xe0 };   /* mov rax, target; jmp rax */
    void *target = padded_GlobalMemoryStatusEx; DWORD old;
    if (!code || !VirtualProtect(code, sizeof(jump), PAGE_EXECUTE_READWRITE, &old)) return;
    memcpy(jump + 2, &target, sizeof(target));
    memcpy(code, jump, sizeof(jump));
    VirtualProtect(code, sizeof(jump), old, &old);
    FlushInstructionCache(GetCurrentProcess(), code, sizeof(jump));
}

/* --- The runtime reads voice tokens from a per-program copy of the registry
   (HKCU\...\Speech_OneCore\Isolated\<id>\HKEY_LOCAL_MACHINE\...) that Windows fills in for it.
   Under Wine nothing does, and the runtime makes that area volatile, so copy the token there. */
static void copy_key(HKEY from, HKEY to)
{
    WCHAR name[256]; BYTE data[4096]; DWORD i, name_len, data_len, type; HKEY sub_from, sub_to;
    for (i = 0; name_len = 256, data_len = sizeof(data), !RegEnumValueW(from, i, name, &name_len, NULL, &type, data, &data_len); i++)
        RegSetValueExW(to, name, 0, type, data, data_len);
    for (i = 0; !RegEnumKeyW(from, i, name, 256); i++)
    {
        if (RegOpenKeyExW(from, name, 0, KEY_READ, &sub_from)) continue;
        if (!RegCreateKeyExW(to, name, 0, NULL, REG_OPTION_VOLATILE, KEY_WRITE, NULL, &sub_to, NULL)) { copy_key(sub_from, sub_to); RegCloseKey(sub_to); }
        RegCloseKey(sub_from);
    }
}
static void publish_token(const WCHAR *token_id)
{
    static const WCHAR machine[] = L"HKEY_LOCAL_MACHINE\\";
    const int prefix = ARRAYSIZE(machine) - 1;
    WCHAR name[256]; HKEY isolated, from, area, to; DWORD i;
    if (lstrlenW(token_id) <= prefix || memcmp(token_id, machine, prefix * sizeof(WCHAR))) return;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, token_id + prefix, 0, KEY_READ, &from)) return;
    if (!RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Speech_OneCore\\Isolated", 0, KEY_READ, &isolated))
    {
        for (i = 0; !RegEnumKeyW(isolated, i, name, 256); i++)
        {
            if (RegOpenKeyExW(isolated, name, 0, KEY_WRITE, &area)) continue;
            if (!RegCreateKeyExW(area, token_id, 0, NULL, REG_OPTION_VOLATILE, KEY_WRITE, NULL, &to, NULL)) { copy_key(from, to); RegCloseKey(to); }
            RegCloseKey(area);
        }
        RegCloseKey(isolated);
    }
    RegCloseKey(from);
}
static HRESULT open_token(const WCHAR *token_id, ISpObjectToken **token)
{
    HRESULT hr = E_FAIL; int attempt;
    for (attempt = 0; attempt < 2; attempt++)
    {
        hr = CoCreateInstance(&CLSID_OneCoreObjectToken, NULL, CLSCTX_INPROC_SERVER, &IID_ISpObjectToken, (void **)token);
        if (FAILED(hr)) return hr;
        hr = ISpObjectToken_SetId(*token, NULL, token_id, FALSE);
        if (SUCCEEDED(hr)) return hr;
        ISpObjectToken_Release(*token);
        publish_token(token_id);   /* the first attempt created this program's area */
    }
    return hr;
}

static LONG adjustment(const WCHAR *text)
{
    LONG sign = 1, value = 0;
    if (*text == '-') { sign = -1; text++; }
    while (*text >= '0' && *text <= '9' && value < 100) value = value * 10 + (*text++ - '0');
    return value > 10 ? sign * 10 : sign * value;
}

/* Unloading the runtime waits five seconds on its worker threads, so leave without unloading. */
static void leave(int code) { fflush(stderr); TerminateProcess(GetCurrentProcess(), code); }
#define CHECK(what) do { if (FAILED(hr)) { fprintf(stderr, "%s failed: 0x%08lx\n", what, (unsigned long)hr); leave(1); } } while (0)

int wmain(int argc, WCHAR **argv)
{
    ISpObjectToken *token; ISpTTSEngine *engine; ISpObjectWithToken *with_token;
    WCHAR *clsid_text; CLSID clsid; GUID format; WAVEFORMATEX *wfx; SPVTEXTFRAG frag = {0};
    BYTE header[44]; DWORD riff, fmt_len = 16, done;
    HRESULT hr;

    if (argc < 4) { fprintf(stderr, "usage: eva-say <voice token id> <out.wav> <text> [rate] [pitch]\n"); return 2; }
    report_page_file();
    hr = CoInitializeEx(NULL, COINIT_MULTITHREADED); CHECK("starting COM");
    hr = open_token(argv[1], &token); CHECK("opening the voice token");
    hr = ISpObjectToken_GetStringValue(token, L"CLSID", &clsid_text); CHECK("reading the engine class");
    hr = CLSIDFromString(clsid_text, &clsid); CHECK("parsing the engine class");
    hr = CoCreateInstance(&clsid, NULL, CLSCTX_INPROC_SERVER, &IID_ISpTTSEngine, (void **)&engine); CHECK("creating the engine");
    hr = ISpTTSEngine_QueryInterface(engine, &IID_ISpObjectWithToken, (void **)&with_token); CHECK("querying the engine");
    hr = ISpObjectWithToken_SetObjectToken(with_token, token); CHECK("loading the voice");
    hr = ISpTTSEngine_GetOutputFormat(engine, NULL, NULL, &format, &wfx); CHECK("reading the audio format");
    if (wfx->wFormatTag != WAVE_FORMAT_PCM) { fprintf(stderr, "the voice does not produce PCM audio\n"); leave(1); }

    out = CreateFileW(argv[2], GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (out == INVALID_HANDLE_VALUE) { fprintf(stderr, "cannot write the output file\n"); leave(1); }
    SetFilePointer(out, sizeof(header), NULL, FILE_BEGIN);
    frag.State.eAction = SPVA_Speak; frag.State.LangID = 0x409; frag.State.Volume = 100;
    frag.pTextStart = argv[3]; frag.ulTextLen = lstrlenW(argv[3]);
    if (argc > 4) frag.State.RateAdj = adjustment(argv[4]);
    if (argc > 5) frag.State.PitchAdj.MiddleAdj = adjustment(argv[5]);
    hr = ISpTTSEngine_Speak(engine, 0, &format, wfx, &frag, &site); CHECK("speaking");

    riff = 36 + written;   /* canonical 44-byte PCM header */
    memcpy(header, "RIFF", 4); memcpy(header + 4, &riff, 4); memcpy(header + 8, "WAVEfmt ", 8); memcpy(header + 16, &fmt_len, 4);
    memcpy(header + 20, wfx, 16); memcpy(header + 36, "data", 4); memcpy(header + 40, &written, 4);
    SetFilePointer(out, 0, NULL, FILE_BEGIN);
    WriteFile(out, header, sizeof(header), &done, NULL);
    CloseHandle(out);
    leave(0);
    return 0;
}
