# What's next for Cortana Electron

Research snapshot: **8 December 2026**. This is a recommendation and a work
sequence, not a release announcement or a promise of delivery dates.

## Findings from the first opt-in preview

This section records the preview and its test scope. The 8.3.0 candidate
selects Local English by default on Windows x64. Wake listening stays opt-in,
and the proposed quality and hardware measurements below remain useful for
tracking recognition accuracy.

The first opt-in preview added **Local English** in Voice settings,
native microphone selection, streaming partial/final results, and isolated
inference. WinRT was the default in that preview. Opt-in local wake uses a
separate compact keyword model with a same-capture command handoff. Model
preparation is explicit, checksum-pinned and resumable. Windows and Linux x64
packages bundle the models.

The initial 20M candidate dropped the start of synthetic requests, including
"what time is it"; an FP32 encoder did not resolve it. The prototype now uses
the larger **2023-06-26 English Zipformer, chunk 16 / left context 64** below.
It retains the complete time request, but the synthetic timer fixtures still
misrecognize words. The speech worker now caches both models across sessions.
Cortana preloads the recognizer on startup when selected and preloads the keyword
model when wake is enabled. Each capture releases the microphone when it ends.
After idle silence, the keyword engine can return timestamps relative to a reset
decoder. Cortana limits the handoff to recent audio and keeps listening if it only
heard the wake phrase. The more sensitive wake setting caught 12 of 12 quiet
synthetic phrases and 6 of 12 with added noise and reduced level. It did not
trigger on the 46 comparison phrases in either condition. Human wake reliability
still needs measuring.
The local transcript appears in sentence case with one gray listening word, and
the final text appears immediately. Keep the engine opt-in until spoken-command
and hardware acceptance are complete.

The first real use exposed an `XRUN` startup failure that the synthetic tests
missed. The same failure was reproduced with the real default microphone:
the code treated a recoverable WASAPI buffer discontinuity as fatal before
receiving audio. That notification is now counted/logged without aborting;
stalled input, device errors and queue overflow still fail explicitly.
The helper acknowledges microphone release before returning a final result. If
native close fails, Cortana waits for the worker to exit before opening another
capture. Cancellation discards queued captures, and wake startup has a timeout.

Verified: syntax, the full unit suite, local UI workflows in both modes, native
positive/negative wake fixtures and command handoff, and real default-microphone
startup/packet delivery/release for manual and wake capture. Earlier offline,
legacy and packaged checks remain useful baseline evidence. The microphone is
simulated for fixture/UI tests but real in the explicit capture probes; no
recognized microphone content or audio is saved. Spoken-word, audible-output and
Bluetooth acceptance still remain. Reports and screenshots remain in
`.verification`; the unpublished installer remains in `dist`.

The first priority is getting useful, dependable voice input back without losing
Cortana's classic personality, offline commands, or the little details that make
her feel at home on Windows.

## Recommendation: local streaming speech with sherpa-onnx

**Make `sherpa-onnx-node` the first replacement prototype and the proposed new
default, subject to the acceptance checks below.** The prototype uses CPU
inference and `sherpa-onnx-streaming-zipformer-en-2023-06-26`, chunk 16 / left
context 64, with an INT8 encoder and FP32 decoder/joiner. The engine and this model are
Apache-2.0 licensed. The official Node addon has prebuilt Windows packages,
incremental recognition, endpoint detection, and a keyword-spotting API.
No online speech account, API key, GPU, Python installation, or Windows speech
package identity is needed by this recognition engine. [S1-S5]

Here, **streaming/online means processing audio as it arrives, not sending it to
the internet**. This is free-form recognition, unlike the current small WinRT
list of permitted offline phrases. Local recognition keeps audio on the device;
recognized queries can still go to the user's enabled AI or web services under
the existing command routing. It is not an "offline everything" switch.

There is no honest "perfect" choice before testing actual microphones, accents,
noise, and the packaged application. The selected English model dates from 2023;
an actively updated runtime does not make its weights newer or establish its
accuracy. Compare it with a larger English model or Moonshine Voice if it misses
the quality gate. Do not promote a fast but inaccurate prototype.

Keep **Edge/Windows spoken replies unchanged**. Speech recognition turns speech
into text; it does not supply Cortana's voice, original recordings, or personality.

### Why replacing the current backend is justified

- [#28](https://github.com/SoftBluey/Cortana-Electron/issues/28) includes Windows 10
  reports and a maintainer's Windows 11 test detecting speech but returning no
  words. The latest published [8.2.1 release](https://github.com/SoftBluey/Cortana-Electron/releases/tag/v8.2.1)
  explicitly leaves online dictation unresolved.
- Microsoft's current WinRT documentation requires MSIX package identity. The
  normal NSIS installer does not supply it. Earlier project probes with a
  development identity recognized foreground list commands but still failed
  free-form dictation. Identity is one obstacle, not a demonstrated complete fix.
  Changing bindings or wrapping the same API again does not address both. [S6]
- `lib\speech-controller.js` currently hard-codes WinRT. Online consent can stop
  manual dictation before a recognizer is created; that is distinct from capture
  starting and producing no words. Diagnostics should distinguish these paths.

These are project failures and documented platform constraints, **not evidence
that Microsoft's service is globally discontinued or fails on every computer**.
Do not keep the replacement blocked on Microsoft fixing this integration.

### Alternatives considered

| Option | Strengths | Tradeoff and decision |
| --- | --- | --- |
| **sherpa-onnx native Node addon** | Local incremental ASR, configurable endpoints, custom keyword spotting, CPU models, prebuilt native Node-API integration. Stable runtime **2.0.3**, published **22 November 2026**. | Best first fit for this Electron app. Native loading, model quality, cleanup, and microphone capture still need acceptance testing. [S1-S5] |
| **Moonshine Voice** | Current **0.1.6** release and `@moonshine-ai/moonshine-wasm` package; on-device streaming, Windows support, Node >=18 for the WASM package. MIT code and streaming speech-to-text models; some legacy non-English non-streaming models use different terms. | A credible challenger, not an unavailable or abandoned engine. Its WASM worker/model-loading path needs an Electron/offline/CSP prototype. The old `moonshine-js` repository is archived; use the new SDK, not old tutorials. Its microcontroller command recognizer is not evidence of equivalent free-form dictation in a 1 MB model. [S7-S9] |
| **whisper.cpp** | Maintained, MIT, CPU-capable, multilingual; stable **1.9.6**, published **23 November 2026**. Quantization can reduce model size. | Useful optional dictation candidate. Upstream lists unquantized tiny at **75 MiB disk / about 273 MB memory**, base at **142 MiB / about 388 MB**. Its microphone streaming example repeatedly transcribes windows of audio; this is not the same architecture as incremental Zipformer. Endpointing, non-speech output, and latency need separate checks. [S10] |
| **Vosk** | Local streaming, small language models and configurable vocabulary; small English model listed at about **40 MB**, typical small-model runtime memory around **300 MB**. | Good baseline, but the official npm package is still **0.3.39**, last published in **May 2022**, with `ffi-napi`, `ref-napi`, and `mic` dependencies. API release **0.3.50** is from **April 2024**. That Node integration is a weaker maintenance starting point than the current native sherpa addon; this does not prove Vosk itself is abandoned. [S11] |
| **Azure Speech SDK** | Supported service, streaming, language options, documented JavaScript audio-stream input. It is separate from Windows WinRT online dictation. | Reasonable future opt-in cloud provider, not the default: credentials, service availability, audio transmission, quotas/billing, and capture still need handling. Never silently upload local recognition failures to it. [S12] |
| **Picovoice Cheetah / Porcupine** | Local streaming recognition and wake-word tooling, with Windows/Node support. | Cheetah's quickstart requires a Picovoice account and secret AccessKey even though inference is local. Review product/model distribution terms before considering it; not a key-free default. [S13] |
| **Browser Web Speech API** | Familiar JavaScript interface; newer on-device recognition capabilities exist in supporting browsers. | Browser support and language-pack availability are not proof of support in packaged Electron. Server-based defaults can send audio remotely. Do not equate this with a freely redistributable Google Home/Assistant recognition service. [S14] |

## Lightweight and updatable: count the whole solution

The npm wrapper's tiny size is misleading without its native platform package
and model. Metadata checked for the proposed starting configuration:

| Component | Reported uncompressed size | Meaning |
| --- | ---: | --- |
| `sherpa-onnx-win-x64@2.0.3` | **23,449,661 bytes** (22.4 MiB) | Native package, not just the JavaScript wrapper. |
| Selected English model files | **74,206,711 bytes** (70.8 MiB) | Chunk 16 / left context 64 INT8 encoder, FP32 decoder/joiner and `tokens.txt`. |
| Full `node-cpal@1.0.0` npm package | **20,363,834 bytes** (19.4 MiB) | Includes multiple platforms/backends; these are not all shipped. |
| Packaged Windows capture package | **947,392 bytes** (0.9 MiB) | Required JS/metadata and the default Windows x64 capture binary only. |

The model revision checked is
`672fbf1b30579d6585301139bb363f42a0ad4a24`. The selected files are:

```text
encoder-epoch-99-avg-1-chunk-16-left-64.int8.onnx
decoder-epoch-99-avg-1-chunk-16-left-64.onnx
joiner-epoch-99-avg-1-chunk-16-left-64.onnx
tokens.txt
```

The original 20M archive was **127,887,156 bytes**, despite its selected weights
being only about 46 MB; the prototype no longer uses it. Download only the
selected files, not a full multi-variant model archive.

Before local wake was added, the inspected speech payload was **94.1 MiB**.
The added selected keyword-model files/notices total **6,050,878 bytes** (5.8 MiB).
They come from the pinned official GigaSpeech 3.3M keyword-model archive, not
unrestricted dictation; its Cortana phrases are encoded with that model's BPE
vocabulary. Current packaging includes only those selected assets.

Synthetic native inference has used roughly **200-250 MiB process memory**.
Wake preloads the command model for handoff, so its memory is not just the small
keyword model. These measurements used a **Ryzen 7 5700, eight cores, 64 GB RAM**;
they are not low-end acceptance or a minimum system specification. A four-core/
8 GB PC remains a test target, not a promised minimum. Model loading, sustained
wake CPU use and memory pressure still need representative measurements. [S2-S4, S15]

For maintainable updates:

1. Pin the reviewed runtime and matching native platform packages in the lockfile.
   Keep optional platform dependencies in packaging. Verify DLL and `.node` loading
   outside ASAR as needed; "Node-API" is not packaged Electron acceptance evidence.
2. Bundle one reviewed English model through `extraResources` for a usable first
   offline launch. Record its immutable revision, exact file set, licenses,
   SHA-256 hashes, and compatible runtime/configuration. Do not ship training
   files, duplicate FP32/INT8 variants, or developer tools.
3. Keep optional model/language downloads explicit. Show size and license, verify
   hashes, stage atomically, and retain the last usable model on failure. Never
   accept arbitrary executable/model paths from web content.
4. Review runtime and model updates separately; run the same regression corpus
   before changing defaults. No runtime `@latest` downloads or executable
   self-updater are needed. The existing verified-release notification/opening
   flow remains the application update mechanism.

## Integration direction

Keep the existing `SpeechController` lifecycle and renderer event contract,
including `speech-ready`, `speech-error`, and final
`speech-result: { final: true, text }`. Extract only the backend-specific work;
do not build a general plugin framework or re-enter command routing differently.

- **Isolate inference.** The native streaming `decode` call is synchronous. Put
  model loading/decoding in an Electron `utilityProcess`, not the UI or main
  event loop. Handle readiness, exit, timeout, and a bounded shutdown explicitly.
  A helper is crash isolation, not a claim that the application is sandboxed. [S16]
- **Prove capture, not just transcription of a WAV.** A practical first capture
  candidate is `node-cpal`'s WASAPI backend and bounded convenience input delivery.
  It supports device IDs and explicit close, requires Node >=22, and adds another
  native dependency. Do not perform decoding inside its synchronous real-time
  audio callback. Compare its packaged reliability with Electron
  `getUserMedia`/AudioWorklet capture before committing to the capture dependency.
  The documented CPAL Windows prebuild is x64; it does not establish ARM64 support.
  [S15, S17]
- **Native compatibility is not just Node compatibility.** Use namespaced Windows
  paths for native model readers at long worktree/resource paths. Fixture WAV
  loading must request JS-owned buffers; native external ArrayBuffers are not
  compatible with Electron's V8 memory cage. Do not disable that protection.
- **Browser capture has a specific integration blocker.** `main.js` currently
  grants permission requests only for local speaker selection, not microphone
  capture. If choosing Web Audio, extend the existing exact local-page/main-frame
  permission guard for audio-only, user-authorized capture; keep remote frames
  and camera requests denied. Verify hidden-window operation with the current
  background throttling. Do not weaken CSP or enable Node in the renderer.
- **One coordinated microphone.** Manual activation, wake, Settings, TTS,
  suspension, device changes, and quit must share cancellation/generation guards.
  Stop actual tracks/streams, not just callbacks, before speech playback and after
  manual input. Bound pending permissions and discard/close late streams.
- **A real microphone picker.** Persist the selected input separately from
  `speakerId`, validate against the capture backend's inventory, preserve a
  disconnected choice, and show the actual device/fallback. CPAL device IDs are
  not Chromium's 64-character speaker IDs. Enumerating devices must not start
  capture. Respect Windows desktop microphone privacy.
- **Honor the audio format.** Convert/downmix/resample actual captured audio to
  the model's 16 kHz mono input; do not assume every headset supplies that format.
  Bound PCM queues and report overload rather than accumulating memory silently.
- **Preserve privacy and routing.** Keep raw audio in memory only, with no
  transcript/query/audio logging in diagnostics. Keep privileged operations and
  validated named capabilities in main/preload/`lib\ui-bridge.js`. Final text
  should use the same custom-action, built-in skill, optional AI, and search
  precedence as typed input.
- **Migrate deliberately.** Preserve preferences, first-run completion, Notebook,
  reminders, and voices. Explain the local-engine change; do not enable wake,
  change microphone permissions, or fall back to cloud silently. Keep WinRT as
  an explicitly labelled legacy/diagnostic choice during migration if useful.
  Do not remove all dynwinrt/bindings: Windows media controls also use them.

## Bluetooth: the remaining half of #23

The Speaker picker shipped, but it cannot undo Bluetooth Classic's A2DP/HFP
tradeoff. Microsoft documents that opening a headset microphone switches to
hands-free audio. Windows 10 can expose separate Stereo and Hands-Free outputs;
Windows 11 generally unifies them. A2DP stereo output cannot supply the headset
microphone. This explains the reporter's quality loss and endpoint changes;
another recognizer alone does not fix the Bluetooth transport. [S18]

Default to microphone-button/shortcut capture with **wake off**. Close the
headset microphone when finished so Windows can return to stereo. A separately
selected PC/USB microphone can avoid occupying the headset's microphone, but
must be tested rather than promised.

**An audio wake word necessarily requires ongoing capture while enabled.**
Local keyword spotting reduces compute and avoids uploading idle audio; it does
not make an always-listening headset microphone stop affecting its profile.
Button activation is the route for users who do not want continuous capture.
The existing shortcut works with buttons that can be remapped to keyboard input.
The reported `AT+BVRA` HFP signal is not evidence of a generic Windows
user-application event; obtain headset/driver details and prove a supported
activation path before promising raw Bluetooth-button support.

Keep the listening-related speaker pop documented as unresolved until tested
on affected hardware. Disabling cues or passing an audio mock is not that test.

## Issue priorities

All **six open issues** were read with their discussions. "Open" and "closed"
describe GitHub state at this snapshot, not whether every requested behavior
has passed acceptance.

| Priority | Issue | Current evidence | Next bounded action |
| --- | --- | --- | --- |
| **P0** | [#28: No voice input](https://github.com/SoftBluey/Cortana-Electron/issues/28) | Recognition remains broken in project reports; Windows 10 and 11 are affected. Voice monotony is also raised, but is a separate TTS concern. | Prototype local free-form ASR, prove actual capture and packaging, then reproduce/retest with affected reporters before calling it fixed. |
| **P1** | [#23: devices and headset activation](https://github.com/SoftBluey/Cortana-Electron/issues/23) | Speaker selection works for the reporter. Input selection, HFP quality loss, and the raw assistant button remain. Staying open in Settings is intentional. | Pair the new capture backend with a microphone picker and deterministic release. Investigate the actual button separately; do not redo the shipped speaker picker. |
| **P1: follow-up** | [#20: offline use, display, and replies](https://github.com/SoftBluey/Cortana-Electron/issues/20) | Typed local commands and Windows TTS exist. The reporter confirmed clearer text on 3 December; offline retesting was still pending. | Get a current reproduction for missing audible replies/offline behavior. Separate input failure, unavailable voices, output routing, and display scaling. Do not treat the whole original request as an unfixed command or font defect. |
| **P2** | [#30: Spanish, plus French](https://github.com/SoftBluey/Cortana-Electron/issues/30) | Translation offers exist; the UI and command grammar remain English. A Home Hub request was added in comments. | Start a reviewed Spanish string catalog with English fallback; include command parsing, numbers/dates, ASR model, TTS language, and both window modes. Scope French separately. A voice or ASR language pack alone is not localization. |
| **P2** | [#31: Collections](https://github.com/SoftBluey/Cortana-Electron/issues/31) | Notes, tasks, named lists, and recurring reminders already overlap with the request. Dedicated rich collections and sync do not exist. | Add a local Notebook collection of typed items/links/categories first, preserving old data and atomic saves. Reuse existing routing and URL validation. Item-linked reminders are a later explicit extension; no automatic page fetching or cross-device sync in the first increment. |
| **Separate community prototype** | [#33: Linux](https://github.com/SoftBluey/Cortana-Electron/issues/33) | On 8 December the maintainer invited a contributor to demonstrate feasibility, while keeping Windows stability first. | Welcome a scoped prototype, not a release promise. Local ASR helps, but Windows TTS fallback, media/volume, app discovery, startup, accent handling, PowerShell helpers, bindings generation, and packaging still need platform alternatives or honest unavailable states. |

### Related closed issues still inform the plan

- **[#24](https://github.com/SoftBluey/Cortana-Electron/issues/24)** was consolidated
  into #28 and #30, not fixed by closing it.
- **[#32](https://github.com/SoftBluey/Cortana-Electron/issues/32)**: Cortana's
  dismiss/snooze controls shipped. Windows Clock alarm dismissal did not. No
  supported general Clock-dismissal integration was established in this research;
  do not present UI automation or an undocumented API as a dependable solution.
- **[#22](https://github.com/SoftBluey/Cortana-Electron/issues/22)**: both timer
  phrasings already work. Microsoft To Do/Clock sync remains unimplemented.
  Graph does offer supported To Do and Outlook calendar APIs: a small, opt-in
  integration is feasible to investigate after voice stability. It needs app
  registration, delegated consent, secure token storage, offline/retry/conflict
  behavior, and no silent upload of local Notebook data. Today's calendar
  command opens an `.ics` file for the user to save; it is not account sync. [S19]
- **[#29](https://github.com/SoftBluey/Cortana-Electron/issues/29)** and
  **[#6](https://github.com/SoftBluey/Cortana-Electron/issues/6)**: do not put
  Windows Search replacement, shell patchers, a separate automatic updater,
  broad Office integration, or a family Home Hub on the next-release critical
  path. The maintainer explicitly considers Search replacement non-optimal.
  Prefer supported, separately scoped integrations and existing tray/shortcut
  activation. Shared family data requires its own consent and synchronization design.
- **[#21](https://github.com/SoftBluey/Cortana-Electron/issues/21)**: unnecessary
  hidden animation work was resolved and the reporter confirmed it. Do not
  reintroduce continuous inference with wake disabled or keep every model loaded
  at startup. Electron retaining some memory is not itself a regression.
- **[#34](https://github.com/SoftBluey/Cortana-Electron/issues/34)**: Eva setup and
  voice expectations need clear, trustworthy support instructions. Detect and
  preserve existing voices; do not make the recognition migration install or
  replace Windows voice assets. Better response wording/prosody can be evaluated
  separately, without claiming rights to original recordings or promising an
  exact Jen Taylor voice. Keep the classic experience rather than a chat redesign.

## Delivery sequence and acceptance

1. **Prove the engine and capture choices.** In an isolated profile, feed public
   or consented prerecorded fixtures into the native helper. Compare quality and
   resource use, then deliberately test live capture. Check required DLLs/CPU
   compatibility on a machine without developer tools. Fail early on missing
   models, missing native packages, or unsupported formats.
2. **Complete manual voice acceptance.** The microphone picker, readiness and
   capture startup are implemented; verify actual spoken requests on affected devices.
   Keep the listening states, cancellation, diagnostics, and device recovery. Preserve
   typed-command behavior and existing speaker/TTS settings.
3. **Tune opt-in local wake.** The pinned keyword model, tokenized Cortana phrases,
   bounded in-memory handoff and coordinated cancellation are implemented.
   Measure missed/false wakes, idle CPU and Bluetooth profile behavior on hardware;
   do not infer those results from a positive synthetic fixture.
4. **Promote the default only after installed-app acceptance.** Exercise fresh
   install and upgrade with disposable data, both window modes, offline launch,
   and affected hardware. Update the README's speech claims only to match the
   verified result. Localization/Collections can then follow in small increments;
   community Linux work need not block this.

The following are **proposed pass criteria, not benchmark results**. Record the
CPU, RAM, Windows build, audio devices, package versions, corpus, and model hashes.
Start with a Windows 11 x64, four-core/8 GB, CPU-only reference machine; test
Windows 10 and ARM64 separately before claiming support there.

| Area | Gate before changing the default |
| --- | --- |
| Quality | At least 200 varied command utterances across speakers/accents; >=95% correct intent and required slots. Report free-form word-error rate, with <=15% on a declared held-out quiet corpus, plus separate noisy/headset results. Include names, timer durations, reminder dates, and unsupported-language feedback. |
| Latency | Warm partial result p95 <=750 ms; final result p95 <=1.5 s after speech ends; sustained real-time factor <=0.5. Measure cold start separately. |
| Footprint | Initial ASR runtime/model/capture payload <=100 MiB uncompressed, excluding Electron; budget and report optional wake weights separately. Incremental active speech-process memory <=300 MiB on the reference configuration. |
| Idle and wake | With wake off: no microphone capture and <=0.5 percentage-point average CPU increase over the baseline in a five-minute hidden-window comparison. Wake must have a separately reported CPU/memory budget; target <=2% average CPU, >=95% detection and <=1 false activation per eight hours of negative audio. |
| Lifecycle | Capture releases within one second of cancel/end; no overlapping captures or stale results in 100 repeated/interrupted cycles. Cover pending permission, helper crash/hang, TTS, unplug/reconnect, sleep/resume, navigation, and quit. |
| Privacy and failure | Recognition works with outbound requests blocked and never falls back to cloud without explicit consent. Denied/busy/missing input, corrupt/missing model, and save failure produce actionable feedback; diagnostics contain stages/codes, not speech or keys. |
| Product acceptance | Real Electron and packaged NSIS checks in classic and movable modes; audible replies and stereo recovery on the affected headset, plus keyboard/focus/scrolling/reduced-motion checks where UI changes apply. Unmocked capture is required to close #28; affected hardware acceptance is required to change the speaker-pop claim. |

For implementation work, use `npm run check`, relevant Node regression tests,
the normal full unit suite, and real workflows in both window modes. Extend the
existing disposable-profile smoke/offline helpers rather than using a personal
profile. Unit mocks, prerecorded inference, UI automation, packaged initialization,
and hardware acceptance establish different things; report them separately.

## What this investigation verified

The initial research checkout was clean and matched published **v8.2.1** at commit
`0d5ac0acdfce863b066a276a61fb2c7b727c1afa`; the annotated release tag was resolved
to that commit, not its moving `target_commitish`. Current implementation,
relevant tests, all open discussions, related closed issues, release notes, and
primary upstream documentation/registry/model metadata were reviewed.

That research phase did not install or benchmark a replacement. The subsequent
authorized implementation installed the pinned dependencies, prepared verified
models, and performed the checks listed at the top. No hardware acceptance was
performed during the first preview. After the user-reported failure, deliberate
real-microphone probes established startup, packet delivery and release, but not
spoken-command accuracy or Bluetooth acceptance. No default was changed, no
release was published and no issue was marked fixed.

The corrected packaged executable passed recognition/wake fixtures and real
manual/wake packet-delivery probes in both window modes. Each live probe received
150 packets (72,000 mono samples at 48 kHz) and released capture before completion.
This establishes the startup failure is resolved in those runs, not that every
spoken request, headset or low-end computer has passed acceptance.

Next: deliberate microphone/Bluetooth testing, recognition-quality comparison
on a representative corpus, and reducing cold-start cost before promotion.
Recheck dependency notices/provenance before publication: node-cpal declares ISC
in npm metadata, but the reviewed package/repository did not supply a separate
license file. Production `npm audit` reports no findings; the 11 moderate
build-tool findings are pre-existing and were not force-upgraded here.

### Primary sources

All sources were checked on 8 December 2026. Issue links above contain the project
reports; upstream benchmarks are not Cortana acceptance results.

- **S1:** [sherpa-onnx 2.0.3 release](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v2.0.3);
  [Node installation/platform requirements](https://k2-fsa.github.io/sherpa/onnx/javascript-api/install.html).
- **S2:** npm metadata for [sherpa-onnx-node 2.0.3](https://registry.npmjs.org/sherpa-onnx-node/2.0.3)
  and [Windows x64 2.0.3](https://registry.npmjs.org/sherpa-onnx-win-x64/2.0.3).
- **S3:** [Selected English model card and license](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26);
  [pinned model files](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26/tree/672fbf1b30579d6585301139bb363f42a0ad4a24);
  [original 20M candidate](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17).
- **S4:** [Upstream model release assets](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models).
  [Keyword model release assets](https://github.com/k2-fsa/sherpa-onnx/releases/tag/kws-models).
- **S5:** [Streaming Node example](https://k2-fsa.github.io/sherpa/onnx/javascript-api/examples/streaming_asr.html);
  [pinned streaming API](https://github.com/k2-fsa/sherpa-onnx/blob/v2.0.3/scripts/node-addon-api/lib/streaming-asr.js);
  [custom keyword spotting](https://k2-fsa.github.io/sherpa/onnx/kws/index.html).
- **S6:** [Microsoft: speech recognition and package identity](https://learn.microsoft.com/en-us/windows/apps/develop/input/speech-recognition).
- **S7:** [Moonshine Voice 0.1.6](https://github.com/moonshine-ai/moonshine/releases/tag/v0.1.6);
  [current quickstart](https://moonshine-voice.readthedocs.io/en/latest/quickstart/);
  [WASM 0.1.6 package](https://registry.npmjs.org/@moonshine-ai%2fmoonshine-wasm/0.1.6).
- **S8:** [Moonshine license](https://github.com/moonshine-ai/moonshine/blob/v0.1.6/LICENSE);
  [Micro scope](https://github.com/moonshine-ai/moonshine/blob/v0.1.6/micro/README.md).
- **S9:** [Archived MoonshineJS repository and deprecation notice](https://github.com/moonshine-ai/moonshine-js).
- **S10:** [whisper.cpp 1.9.6](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.6);
  [memory/quantization documentation](https://github.com/ggml-org/whisper.cpp/blob/v1.9.6/README.md);
  [streaming example](https://github.com/ggml-org/whisper.cpp/blob/v1.9.6/examples/stream/README.md).
- **S11:** [Vosk model sizes, memory and licenses](https://alphacephei.com/vosk/models);
  [npm 0.3.39 metadata](https://registry.npmjs.org/vosk/0.3.39);
  [API releases](https://github.com/alphacep/vosk-api/releases).
- **S12:** [Microsoft Speech SDK JavaScript stream-input example](https://learn.microsoft.com/en-us/javascript/api/overview/azure/microsoft-cognitiveservices-speech-sdk-readme?view=azure-node-latest).
- **S13:** [Picovoice Cheetah Node requirements and AccessKey](https://picovoice.ai/docs/quick-start/cheetah-nodejs/).
- **S14:** [MDN: Web Speech recognition and on-device/server behavior](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition).
- **S15:** [node-cpal API, platforms, callback behavior and cleanup](https://github.com/saeta-eth/node-cpal);
  [npm 1.0.0 metadata](https://registry.npmjs.org/node-cpal/1.0.0).
  [CPAL error categories, including non-invalidating XRUN glitches](https://docs.rs/cpal/0.18.2/cpal/enum.ErrorKind.html).
- **S16:** [Electron utility processes](https://www.electronjs.org/docs/latest/api/utility-process).
- **S17:** [MDN: microphone capture, constraints and permissions](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).
- **S18:** [Microsoft: Bluetooth Classic profiles and endpoint switching](https://learn.microsoft.com/en-us/windows-hardware/drivers/bluetooth/bluetooth-classic-audio).
- **S19:** [Microsoft Graph To Do API](https://learn.microsoft.com/en-us/graph/api/resources/todo-overview?view=graph-rest-1.0);
  [calendar events and delegated permissions](https://learn.microsoft.com/en-us/graph/api/user-list-events?view=graph-rest-1.0).
