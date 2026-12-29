# Working on Cortana Electron

Use this guide to get oriented and make sound decisions. Investigate, implement,
verify and finish ordinary authorized work independently. Choose checks that fit
the change; a wording fix does not need an installer build. Question existing
code when evidence supports a better approach, and keep useful discoveries in the
code, tests or relevant documentation rather than adding ceremony here.

## Project identity

Cortana Electron is a Windows desktop recreation of the classic Cortana assistant,
built with Electron, vanilla JavaScript, HTML and CSS. It combines typed and voice
commands, local Notebook data, reminders and timers, Windows integrations, web
search and optional replies from an OpenAI-compatible provider. Local AI servers
are supported; an online AI account is not required for built-in commands.

Preserve the nostalgic Windows 10 Cortana character: flat, square controls,
Segoe UI typography, accent-coloured original illustrations, circle animations
and familiar interaction patterns. Improve usability without casually replacing
the interface with a modern dashboard or a different assistant identity. Changes
should work in both the classic frameless mode and the movable window mode.

Read [README.md](README.md) for the user-facing overview, setup and known limits.
Keep the Nana story, personal warmth, acknowledgments and Microsoft non-affiliation
notice intact unless the task specifically calls for changing them. Preserve
[LICENSE](LICENSE) (GPL-3.0) and existing asset credits; do not invent ownership or
redistribution rights for Microsoft's artwork or voices.

## Platform support

Windows 11 x64 is the primary development, design and acceptance platform. Linux
x64 is a supported secondary distribution platform. Preserve the Windows interface, both window modes and
existing native integrations. Share the renderer, commands, persistence, speech
controller and local speech worker where practical. Keep desktop services behind
platform checks and use Windows implementations for WinRT, accent colours, Eva,
Everything, startup and Windows packaging.

Evaluate shared changes against both platforms. Keep platform fixtures portable
when they test shared logic and isolate native tests to the platform they exercise.
Windows installation, development and packaging use the normal Node.js and Windows
tooling. Linux builds and optional font maintenance have their own tooling. Record
the actual desktop, packaging and hardware checks before claiming Linux support
for a feature. Keep platform limitations current in the README.

## Where things live

| Area | Responsibility |
| --- | --- |
| `main.js` | Electron startup/window/tray lifecycle, validated IPC handlers, settings and Notebook storage, reminder scheduling, application/file discovery, network integrations, TTS and native service wiring. |
| `renderer.js` | UI state and navigation, search and command routing, Notebook/settings/reminder views, speech playback, `GifRenderer` and `AnimationManager`. |
| `preload.js`, `lib/ui-bridge.js` | Named `window.cortana` capabilities and the renderer's compatibility wrapper. The renderer's `ipcRenderer` variable is this wrapper, not unrestricted Electron IPC. |
| `index.html`, `style.css` | UI markup, Content Security Policy, shared styling, motion and responsive behaviour. Browser helper scripts load before `renderer.js`; preserve their dependency order. |
| `lib/speech-controller.js` | Shared WinRT/local recognition lifecycle, wake/manual coordination, cancellation, timeouts, resource disposal and diagnostic error details. |
| `lib/local-speech.js`, `lib/local-speech-worker.js`, `lib/speech-model.js`, `lib/speech-download.js` | Local recognition in the app language and opt-in wake, isolated native capture/inference, validated device selection, bounded wake handoff, pinned model/checksum manifests and verified on-request model downloads. |
| `lib/linux.js` | Linux desktop entry lookup and GIO launch, volume, MPRIS, system actions and XDG autostart. |
| `lib/edge-tts.js` | Edge speech connection compatibility. Uses a pinned node-edge-tts client for synthesis and its v2 protocol; verify live synthesis and packaged loading when updating the client. |
| `lib/preferences.js`, `lib/startup.js` | Serialized/atomic persistence, validation/migrations, and installed-app Windows startup state and rollback. |
| `lib/lists.js`, `lib/collections.js`, `lib/recurrence.js`, `lib/timers.js`, `lib/first-run.js` | Named-list and collection parsing/data rules, calendar recurrence, persistent named timers, and the welcome tour. |
| `lib/command-phrases.js` | Maps conversational English to built-in commands for speech, typing and search results. Keep custom triggers and fallback requests on the original text. |
| `lib/alerts.js` | Queues fired reminders and timers, parses alert commands, and keeps an alert active until its snooze is saved. |
| `lib/windows-clock.js`, `create-clock-item.ps1`, `dismiss-clock-alert.ps1` | Windows Clock creation, live banner lookup and dismissal via UI Automation. Only remove a finished timer after matching its session tag, full name, duration and reset state. Package both scripts on Windows. Use the “in Cortana” suffix or disable `useWindowsClock` in disposable profiles for tests that must stay local. |
| `lib/i18n.js`, `locales/` | Interface translations. English text is the message key; `main.js` picks the language from the Language setting or the system, `preload.js` receives it over IPC, and `lib/i18n.js` translates the markup before `renderer.js` runs. Wrap new user-facing text in `localize()`/`plural()` and regenerate `locales/en.json` with `scripts/extract-strings.cjs`. |
| `lib/updater.js`, `lib/windows-update.js`, `lib/release.js` | GitHub checks, retries, cache validation and stable release verification. Keep browser and clipboard actions tied to the verified release in main. |
| `lib/command-language.js`, `lib/commands/` | Rewrites es/de/fr/nl/pl commands into canonical English before `CortanaPhrases.normalize`; unknown text passes through unchanged. Test routing with `test/helpers/command-route.cjs`. |
| Other `lib/` helpers | GIF decoding/worker loading, audio input and voice policies, AI endpoint normalization, shortcut parsing, weather and air quality commands. Several expose both CommonJS exports and browser globals. |
| `speech.ps1`, `media.ps1` | Read-only audio endpoint inventory and default playback-device volume/mute control. Recognition runs through the local worker or WinRT. |
| `synthesize-speech.ps1` | Renders an installed Windows voice to a temporary WAV for playback through a selected speaker. |
| `assets/` | Original GIF illustrations, icons and audio cues used by development and packaged builds. Treat these as source assets. |
| `website/` | Static site for `cortana.blueysoft.com` (homepage, `/privacy`, `/terms`). Excluded from Electron installers (`!website/**` in `package.json`) and auto-deployed from `main`. |
| `build/installer.nsh` | NSIS hook for the installed launch target and the managed Start Menu shortcut during upgrades. |
| `package.json`, `package-lock.json`, `winapp.yaml`, `Package.appxmanifest` | Runtime/dependencies, Electron Builder packaging and Windows binding/identity inputs. |
| `test/`, `scripts/` | Node unit/regression tests, syntax checks, real Electron workflow checks, packaging prerequisites and optional native diagnostics. |

There is no frontend bundler or framework migration needed for ordinary changes.
Follow the surrounding JavaScript style; avoid repository-wide formatting churn.
Use existing modules and dependencies first. Extract cohesive helpers when useful,
preserving their Node/browser loading contracts.

## Development and verification

Start with `git status --short`, the affected implementation, its callers, tests
and relevant history. Preserve uncommitted work and generated evidence belonging
to other tasks. Do not reset, clean or overwrite unrelated files to simplify work.
For significant or destructive changes, establish a suitable backup or recovery
path first. Fix causes, and include nearby improvements when they directly support
the task; avoid speculative rewrites and unrelated cleanup.

Use Node.js **22.12 or newer**, as specified by `package.json` and the
README. Windows 11 x64 is the documented tested environment; Windows 10 and ARM64
need their own acceptance evidence. Use the lockfile for reproducible installs.
On Windows use `npm ci` with optional dependencies enabled for the pinned WinRT
tools. On Linux the binding step exits early. Asset filenames are case-sensitive.
With a Wayland session and XWayland, use `--ozone-platform=x11` for verification
commands so the runner keeps the original process and exit code.

For cross-platform changes, use the configured Linux test VM over SSH. Set
`CORTANA_LINUX_HOST` to its SSH alias and optionally set `CORTANA_LINUX_ROOT`
to a home-relative directory. From the active Windows checkout, run
`node scripts/sync-linux.cjs --run xvfb`. It sends a checksum-verified snapshot
of the working files to a new directory. Pass `--include` for each relevant
untracked source file. Use `--run desktop` for a deliberate real-session check
and `--run build` when graphical testing is blocked. Keep local SSH
configuration outside the repository. See [the contributor guide](CONTRIBUTING.md#validating-on-a-linux-vm)
for reports, manual checks and Ubuntu prerequisites. Use the VM for real desktop,
audio, hardware and integration checks. Ask before privileged
VM changes. Keep Chromium sandboxing enabled.

Run commands from the repository root:

| Command | Purpose and limits |
| --- | --- |
| `npm ci` | Install locked dependencies; `postinstall` runs `electron-builder install-app-deps`. |
| `npm start` | Start source development. The prestart check ensures matching WinRT bindings and prepares the pinned local speech models. This uses the normal app profile. |
| `npm start -- --speech-debug` | Opt-in speech stage logging for deliberate troubleshooting. |
| `npm run speech:prepare` | Download/verify pinned English recognition and wake models into ignored `.speech-models/`; required before local source listening, not microphone capture itself. |
| `npm run speech:smoke` | Native recognition/wake fixtures and disposable-profile UI checks; no microphone by default. Add `--classic`, `--native-only --benchmark`, or `--packaged --native-only` as appropriate. `--capture-probe --native-only` deliberately opens real default capture briefly without recording audio/transcripts. |
| `npm run check` | JavaScript syntax checks across app files, `lib`, `scripts` and `test`; not a linter or type checker. |
| `npm test` | Node's built-in test runner over `test/*.test.cjs`. Some tests extract renderer code into a VM; passing these alone does not establish real UI/native behaviour. |
| `npm run smoke -- --workflows` | Real Electron UI workflows in a disposable profile; default is movable mode. Microphone actions are simulated. |
| `npm run smoke -- --workflows --classic` | Corresponding workflows in classic window mode. |
| `npm run checkup` | Broader integration coverage: commands, cancellation, persistence, timers, reminders and a local AI fixture. Desktop actions are intercepted. |
| `npm run checkup -- --live` | Adds explicit public-service checks for weather, search, Wikipedia, Edge synthesis, release checks and Everything availability. Does not prove microphone recognition or audible output. |
| `npx --no-install electron scripts/offline-smoke.cjs --label=offline` | Blocks test-process HTTP(S) and exercises offline commands, timer routing and voice-failure feedback. Audio and desktop actions are simulated. Add `--classic` for classic mode. |
| `npm run smoke:productivity` | List, reminder, timer, My day and related integration checks. |
| `npm run smoke:tour` | Welcome-tour interaction and persistence checks. |
| `npm run generate-bindings` | Force regeneration of Windows bindings when needed. |
| `npm run dist` | Verify/bundle the local speech model, ensure bindings and build the Windows NSIS or Linux DEB, RPM and AppImage packages into `dist/`. Publishing and auto-detected updater metadata are disabled. |
| `npm run dist:msix` | Build the optional AppX target despite the script's name; this is not the normal public installer path. |

Choose verification by impact:

- **Documentation only:** check wording, links, referenced paths and commands, and
  the final diff. App launches and builds usually add no value.
- **Logic or persistence:** run syntax checks and relevant tests; normally run the
  full unit suite for application changes. Add regression coverage for the defect
  or meaningful failure path, rather than tests that simply restate the code.
- **UI, IPC or lifecycle:** add real Electron checks and inspect affected screens
  in both window modes. Include focus, scrolling, keyboard access, long content,
  reduced motion and interrupted/repeated navigation when relevant.
- **Native integrations, dependencies or packaging:** inspect compatibility and
  security implications, run suitable integration checks, and verify the packaged
  app. Use `npm audit` where dependency/release work warrants it; investigate
  findings before changing versions rather than using a blanket forced fix.

Focused helpers can be run with the installed Electron, for example:
`npx --no-install electron scripts/motion-smoke.cjs --classic`.
Other helpers are `opening-smoke.cjs`, `performance-smoke.cjs`, `close-smoke.cjs`
and `weather-update-smoke.cjs` under `scripts/`. Read a helper before choosing its
flags: the weather/update helper contacts live weather unless `--offline` is used.
Tour upgrade coverage includes
`npm run smoke:tour -- --existing --legacy-complete --reset-tour`; also exercise
fresh install, finish, skip and restart when changing tour migrations.

Workflow reports, screenshots and disposable profiles go under `.verification/`.
Use distinct `--label=` values on helpers that support them to retain useful
evidence. The absence of `--live` skips checkup's explicit service probes; ordinary
application initialization can still make network requests. Existing smoke
fixtures disable wake capture and startup registration; keep that isolation when
extending them. Do not point persistence tests at someone's normal profile.

## Preserve data and established behaviour

- Runtime files live under Electron's `app.getPath('userData')`: `settings.json`,
  `notebook.json`, `reminders.json`, `timers.json` and `speech-diagnostics.jsonl`.
  Resolve the actual path rather than assuming a particular installation folder.
  Settings can contain API keys and custom commands: never commit or copy personal
  profiles into reports, fixtures or release assets.
- Preserve serialized mutations and atomic writes. Report success and update
  committed state only after storage succeeds. Unreadable data must stay protected
  from replacement; corrupt settings require a successful backup before recovery
  writes. Failed reminder edits/deletions must retain their previous schedule,
  and failed saves must leave user drafts available to retry.

### UI, motion and copy standards

- Reuse existing Windows 10 (1607) controls and tokens instead of inventing one-off
  widgets: `.toggle-switch` (with `role="switch"`, `data-on`/`data-off`, and
  `.slider`) for boolean settings, unified flat `0px` `<select>` elements using
  `--select-arrow-svg`, flat `#1a1a1a`/`#343434` buttons, `#171717` for dark panes
  (reserving `#000` for the orb stage), Segoe MDL2 / Cortana Icons instead of
  color emoji or CJK symbols, and `#confirm-alert` instead of `window.confirm()`.
  Keep styles in `style.css` rather than inline `style="..."` patches.
- Route pane and overlay transitions through `contentMotion()` and bottom banners
  through `showAlertPanel()` / `hideAlertPanel()`. Never tear down and recreate
  interactive controls (`replaceChildren()` / `innerHTML`) on toggle or filter
  changes — patch state in place so CSS transitions and keyboard focus survive.
- Avoid badge soup, translucent card chrome, and driver/library jargon in primary
  UI. Keep Settings hints concise (one sentence focused on user impact) and tuck
  advanced hardware setup behind collapsed `<details>`. Use Sentence case and US
  English for UI labels, first person (“I/me”) in conversational replies and
  onboarding, and regenerate `locales/en.json` with `node scripts/extract-strings.cjs`
  (plus sync `locales/*.json`) whenever user-facing strings change.
- Keep old Notebook Tasks/profile fields and saved preferences compatible.
  First-run completion is a versioned migration marker, not just a boolean.
  Finish/skip must survive restarts and preference resets. Do not tie showing the
  tour to every future app version without a deliberate migration decision.
- Recurring reminders use local calendar time, including daylight-saving changes.
  Missed repeats deliver one overdue alert and advance; restored overdue timers
  alert once after their removal is persisted. These alerts require Cortana to
  run. Test restart/resume and write failures when changing scheduling.
- Direct queries prioritize custom actions, then assistant skills, other built-in
  commands, optional AI and web fallback. Explicit built-in search-result actions
  must bypass custom-action routing. Reuse `executeAssistantSkill` for a matched
  skill rather than re-entering `processQuery` and changing precedence.
- Keep request-generation and speech-output cancellation guards. A slow response,
  animation load or completed utterance must not overwrite a newer request,
  revive cancelled speech or replace the Notebook after navigation.
- Preserve original GIF pixels, proportions, transparency, tint and authored frame
  timing. Keep decode work off the UI path and hidden/inactive animations paused.
  First paint should not wait for the online voice list.

## Desktop, speech and security boundaries

The main process owns privileged operations. Keep `nodeIntegration: false`,
`contextIsolation: true`, the Content Security Policy and navigation restrictions.
The window currently uses `sandbox: false`; do not describe it as fully sandboxed.
Expose only named capabilities through `preload.js` and update `lib/ui-bridge.js`
alongside them. Electron 45 only exposes `clipboard` in the main process, so do
not import `clipboard` in `preload.js`; write to the clipboard through a
validated IPC handler in `main.js`. Validate inputs in the main process as well as the UI. Treat web,
AI and search content as untrusted text; preserve URL/path/command validation and
do not expose a generic IPC or shell execution bridge to remote content.

AI replies are optional and built-in commands work independently. Preserve
OpenAI-compatible endpoint normalization and parsed loopback detection for offline
local servers. Keep personal Notebook/profile content out of AI requests unless
the user explicitly requests a feature that sends it. Never log API keys,
recognized speech or personal query contents in speech diagnostics.

Service integrations include DuckDuckGo embedded results, Google suggestions,
Open-Meteo weather, Wikipedia, Edge TTS and GitHub releases. The browser search
engine preference is separate from embedded results. Optional Everything file
search uses a local HTTP service; preserve its loopback-only access. Check offline,
timeout and unavailable-service behaviour when changing these integrations.

Windows recognition uses `@microsoft/dynwinrt` and generated bindings. Keep the
runtime and code generator versions matched, and inspect `winapp.yaml` and
`package.json` binding inputs together. `.winapp/` is generated and ignored;
`scripts/ensure-bindings.cjs` checks an input signature before restoring it.
Regenerate through the existing tooling rather than editing generated bindings.

The default Windows x64 path uses pinned `sherpa-onnx-node` and `node-cpal` dependencies
in an owned `utilityProcess` that caches verified models across sessions. Keep
native work off main/renderer and retain named IPC only. Wait for the worker to
acknowledge microphone release before final results or another capture. If close
fails, wait for worker exit. Preloading must never open the microphone.
The microphone picker applies only to local recognition; unavailable saved
inputs must not silently become a different microphone. Local wake stays opt-in,
uses its pinned keyword model and hands the command to the same capture.
It must not reopen WinRT capture as a fallback. Recoverable CPAL `XRUN` and
real-time scheduling warnings are logged/coalesced, not treated as fatal input
failures; stalls, queue overflow and unavailable/denied devices remain explicit errors.

Keep the model revision, exact file set, hashes and licenses consistent across
`lib/speech-model.js`, preparation and `extraResources`. Models are generated/
downloaded assets under ignored `.speech-models`, never personal profile data.
`SPEECH_MODELS` maps each app language to one model: English is bundled; the
multilingual Nemotron model (es/de/fr/nl/pl, selected per stream with the
`language` option) is never bundled or added to `extraResources`. Installed
copies download it only after an explicit click in Voice settings, through the
`download-speech-model` IPC, into `%LOCALAPPDATA%\Cortana Electron\speech-models`
or `$XDG_DATA_HOME/cortana-electron/speech-models` (default `~/.local/share`), outside
`userData` and wipeable caches (existing complete copies under `~/.cache` are still read). Each file is checksum-verified before it is renamed into place.
`npm run speech:prepare -- --language=<code>|all` fetches it into `.speech-models`
for source runs. The English wake model serves every language.
Only the required Windows capture binary belongs in the package. Use Windows
namespaced paths for native readers and JS-owned fixture buffers for Electron's
memory cage. Keep dependency notices/provenance review separate from local
prototype success.

Maintain one coordinated microphone lifecycle, bounded native operations,
unsubscription/disposal and cancellation before TTS. Wake listening is opt-in.
The compact window cancels a pending command on dismissal and re-arms wake
once hidden. Complete the expansion before dispatching the voice command.
Recognition failures and the physical speaker pop are documented unresolved
problems on affected systems: mocks, initialized bindings and a successful build
are not evidence that either is fixed. Confirm real results on affected hardware
before changing those claims. `scripts/probe-winrt.cjs` opens the real default
microphone; use it only for deliberate speech testing within the task's scope.
Use `--window --commands --duration=30000 --label=NAME` for a foreground local
grammar probe. Omit `--commands` for dictation; `--single` compares RecognizeAsync
with the normal continuous controller. `--extend-silence` changes only the probe's
initial-silence limit. Reports record stages and optional `--test-phrase` match
booleans, never transcripts. Identity and foreground command success do not prove
that dictation or background wake capture work.
For deliberate comparisons of the Microsoft online service, `--single --web-search`
selects its WebSearch topic grammar; `--window --system-ui` compares the system's
RecognizeWithUIAsync path. These are diagnostic options, not shipping fallbacks.

Edge TTS has a system-voice fallback. Keep the user's saved engine/voice choice
when falling back, including unavailable Eva preferences. Prefer regular Zira over
Zira Desktop when resolving a local default. Updates must not install or replace
Windows voice assets or silently change speech consent/audio settings.

The Windows package carries `voice/eva` as app data outside ASAR. Use its
process-local SAPI token without writing voice registrations. Keep the language
gate in `lib/voice-policy.js`, exact wording in `lib/eva-phrases.json` and
phone cuts in `lib/eva-prompts.js`. Main verifies files with `lib/eva-bank.js`
and assembles a single WAV with `lib/eva-audio.js`. Never accept recording paths
from the renderer or use automatic transcripts as substitution rules. Keep raw
traces, profiles and generated samples private. See [Eva verification](CONTRIBUTING.md#eva-verification)
for the source and packaged checks.

Windows startup belongs to the installed NSIS app and uses its own executable
and `--hidden`. Development and diagnostic runs must not register Electron for
startup. Respect entries disabled in Windows Startup Apps; explicit re-enabling
must be verified, and save failures must attempt rollback and report actual state.
Optional `identity:dev` registers a development identity and modifies the local
Electron executable; `identity:remove` restores a version-matched backup. These
are deliberate diagnostic tools, not prerequisites for normal users or tests.

## Release preparation and publication

Use investigation → implementation → verification → documentation → release
preparation → publication → follow-up as a flexible lifecycle. Preparation and
publication are separate actions. Do not bump versions, create releases (including
drafts), publish tags, replace assets, alter published versions or deploy without
explicit authorization. A commit/merge authorization does not authorize pushing,
release publication or production changes.

When preparing **or evaluating** release notes:

1. Identify the actual previous **published** release and the intended target.
   Read [GitHub releases](https://github.com/SoftBluey/Cortana-Electron/releases),
   including historical notes and asset lists. Distinguish drafts/prereleases from
   stable publications. Do not assume the highest local tag or README version is
   the previous public release, or that a release's moving `target_commitish`
   identifies its exact source; resolve its tag to a commit.
2. Compare that release's commit against the exact target commit/tree. After
   substituting verified refs for `PREVIOUS_TAG` and `TARGET_REF`, use
   `git log --oneline PREVIOUS_TAG..TARGET_REF` and
   `git diff PREVIOUS_TAG TARGET_REF`, then inspect relevant files and commits.
   If refs or source provenance are missing, obtain the evidence or state the
   limitation. A comparison with an intermediate working copy is insufficient.
3. Separate genuinely new features, improvements to existing features, confirmed
   fixes, internal maintenance and remaining issues. A feature's presence today
   does not make it new. Check each claim against both versions and the relevant
   behaviour. Exclude uncommitted/later changes from tagged-release claims.
4. Write user-focused notes, using **New**, **Improved**, **Fixed** and **Still
   working on it** where useful. Explain practical effects and supported examples.
   Keep partial fixes and untested claims explicit. Do not silently rewrite
   historical notes; make corrections only for a specific justified reason/task.

Historical developer reports are available through Git, for example
`git ls-tree -r --name-only v8.0.0 docs` and
`git show v8.0.0:docs/release-8.0.0.md`. They are historical evidence, not current
verification. `docs/` was removed in later development; avoid restoring a large
duplicated guide collection. `CHANGELOG.md` is ignored and is not a maintained,
tracked changelog here; do not rely on one being available.

For an authorized release, verify source/package/lockfile versions and the
identity/manifest for each target being shipped. Runtime version display and
update comparison use `package.json`; the standalone `Package.appxmanifest` can
lag and is not proof of the version inside an Electron Builder artifact.
Keep `com.blueysoft.cortana-electron` and the product identity stable unless an
intentional migration is part of the task.

Inspect `package.json`'s explicit `build.files` and `extraResources` whenever
adding runtime files: the packaged app needs `lib/**`, `.winapp/bindings/**`,
assets, the shared icon font and its license, all 12 verified 1607 resources via `scripts/package-fonts.cjs`, `speech.ps1`, `media.ps1` and `synthesize-speech.ps1` in the expected locations. Source development
success does not establish that packaged asset resolution or native loading works.
Inspect the actual `app.asar`/resources, launch the packaged app with isolated
data, and verify relevant installer/upgrade behaviour without touching a user's
working installation. `--diagnostic-smoke --skip-speech` provides a packaged
initialization probe; omitting `--skip-speech` can open real capture.

The public downloads are Windows x64 NSIS Setup, Linux x64 AppImage, amd64 DEB
and x86_64 RPM, unified SHA-256 checksums and applicable source and licensing
materials. Build both platforms from the same reviewed commit and version.
Electron no longer ships 32-bit x86 binaries. Keep the pinned runtime and native
capabilities. ARM64 requires separate implementation and acceptance.
Keep unsigned AppX
builds, internal recordings, profiles and QA reports local. AppX package identity
requires a trusted signing/distribution path for normal installation; the NSIS
build does not supply that identity for supported WinRT dictation. Do not imply
that either packaging or the debug identity helper resolves the known speech
failure. Preserve honest signing and platform-testing limitations.

### Third-party notices, source and privacy

Preserve the project's license and the existing packaged license texts,
attribution, upstream notices, modification records, model cards and
Electron/Chromium credits. Keep THIRD-PARTY-NOTICES.md and its disclosures
current when the work directly affects them. Keep a record of build provenance
and distribute matching project source and applicable source or relinking
companions with the release packages.

When settings or online integrations change, check PRIVACY.md and
`website/privacy/index.html` against the data actually sent, its destination and
defaults. Preserve the packaged privacy notice.

Keep `website/` current during releases and major feature changes: although the
homepage fetches the latest release tag and Windows Setup link from GitHub
automatically, routinely verify and update any fallback versioning, feature
descriptions, platform support, screenshots, or legal/privacy copy on
`website/` whenever anything becomes outdated. Keep `website/` excluded from
packaged Electron builds.

Begin legal or licensing audits only when explicitly requested. Report newly
discovered material concerns to the maintainer and keep existing uncertainties
documented. Keep private research outside release artifacts and public commits.
Route rights complaints received through DobiNet privately to the maintainer
and preserve the relevant evidence.

Before authorized publication, check artifact versions, hashes and provenance
against the reviewed target. When uploading is authorized, verify the resulting
release's tag, notes, visibility, filenames and downloaded checksums. Verify its
user-facing download/update links and watch for reported regressions within the
authorized follow-up scope. On Windows x64 an explicit click can download and launch Setup. Verify the asset
name, origin, length and GitHub digest in main before launch. Linux keeps the
release-page flow. Exercise the download with installer launch intercepted.
The [Linux verification workflow](.github/workflows/linux-build.yml) builds Linux
x64 packages once and tests them in clean distribution userspaces. Ordinary
changes use the required scope. Official releases require a full run on the
exact release commit, individual required and extended job and QA checks, and
the corresponding `validated-full-` artifact. Windows verification and installer
generation remain local. See [CONTRIBUTING.md](CONTRIBUTING.md#linux-development-builds-and-compatibility-checks)
for the procedure. Verify desktop identity, hardware audio and start-at-sign-in
on the intended desktop before shipping. Release publication and public asset
uploads remain separately authorized actions.

## Writing, commits and durable context

Write clearly, warmly and concretely. Keep the README and announcements useful to
users: explain what changed for them, retain Cortana's personality, and avoid
corporate filler, inflated claims or invented tests/features. Use technical detail
where it helps developers assess a change. Keep documentation consistent with the
implementation and public release history.

Follow the existing commit style: concise, informative imperative subjects such as
`Fix tour completion tracking on upgrade`, with a body when rationale or validation
needs explanation. Commit only when the session authorizes it, preserving the
maintainer's configured primary Git author identity. When Codex creates or amends
a commit it materially contributed to, include this exact trailer once, separated
from the body by a blank line:

```text
Co-authored-by: Codex <267193182+codex@users.noreply.github.com>
```

This attribution rule applies only to Codex. **If you are not Codex, do not add
the Codex trailer.** Preserve legitimate existing co-author credits, including
Codex credits already present. Do not attribute entirely human work to Codex,
change Git identity to Codex, or rewrite older commits merely to add credit.
Inspect the final message/trailers before committing. Do not amend others'
history, force-push or merge protected branches without authorization.

Finish with what changed, why, what was actually verified and any material limits
or remaining work. Distinguish unit/mocked checks, real Electron checks, packaged
checks and hardware acceptance. Keep build output (`dist/`), dependency folders,
generated bindings and `.verification/` out of commits. Leave useful local
evidence intact. Update this guide when architecture or workflow changes, keeping
temporary status, test counts and large historical narratives elsewhere.
