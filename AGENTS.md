# Working on Cortana Electron

Cortana Electron recreates the classic Windows 10 assistant in Electron and
plain JavaScript, HTML and CSS. Preserve the flat controls, Segoe UI, original
illustrations, circle animations and familiar behavior in both classic and
movable window modes. Keep the README's Nana story, acknowledgments and
Microsoft non-affiliation notice. The application is GPL-3.0. Preserve
[LICENSE](LICENSE), third-party credits and existing assets.

Windows 11 x64 is the primary development and acceptance platform. Linux x64 is
the supported secondary platform. Share commands, UI, storage and speech
coordination while keeping desktop services behind platform checks.

## Code map

| Files | Responsibilities |
| --- | --- |
| `main.js` | Window and tray lifecycle, privileged IPC, persistence, scheduling, desktop and network services. |
| `preload.js`, `lib/ui-bridge.js` | Named `window.cortana` capabilities. The renderer's `ipcRenderer` variable is a wrapper for those capabilities. |
| `renderer.js`, `index.html`, `style.css` | UI, command routing, speech playback, CSP and animation. Preserve browser script load order. |
| `lib/speech-controller.js`, `lib/local-speech*.js`, `lib/speech-model.js` | Recognition and wake lifecycle, isolated native worker and verified model inputs. |
| `lib/linux.js`, `speech.ps1`, `media.ps1`, `synthesize-speech.ps1` | Linux desktop services, Windows audio devices and Windows voice playback. |
| `lib/preferences.js`, `lib/startup.js`, `lib/recurrence.js`, `lib/timers.js`, `lib/alerts.js`, `lib/first-run.js` | Saved settings, login startup, local-time scheduling, alerts and onboarding migrations. |
| `package.json`, `package-lock.json`, `build/installer.nsh`, `winapp.yaml`, `Package.appxmanifest` | Packaging, dependencies, Start Menu shortcut and Windows identity and binding inputs. |
| `assets/`, `lib/`, `scripts/`, `test/` | Source artwork and sound, shared helpers, diagnostics and tests. |

Keep changes focused, follow surrounding JavaScript style and reuse existing
modules and dependencies. Some helpers run in both Node and the renderer.
Preserve their loading contracts and the case of asset paths.

## Development and verification

Start with the working-tree status and the affected implementation, callers and
tests. Preserve other work and useful evidence. Use Node.js 22.12 or newer and
`npm ci` for the locked install. Keep optional development dependencies on
Windows for WinRT code generation. `npm start` uses the normal app profile.

Choose checks that match the change. Documentation can usually be checked by
reviewing the diff, links and commands. For application logic, use
`npm run check`, `npm test` and a focused regression check as appropriate. For
UI or lifecycle work, use a real Electron smoke test and exercise the relevant
window modes. Native and installer changes call for testing the actual affected
binary or package. Keep test profiles and reports under `.verification/`.
See [CONTRIBUTING.md](CONTRIBUTING.md) for commands, Linux VM setup, and the
required, full and single-distribution Actions runs.

Windows verification and installer builds run locally. Linux builds and
distribution checks use GitHub Actions. Use the configured Linux VM for
targeted desktop or hardware checks. On XWayland, use `--ozone-platform=x11`
when needed to preserve the verification process and exit status. Keep
Chromium sandboxing enabled. Obtain approval for privileged VM changes.

## Behavior to preserve

- Use Electron's `app.getPath('userData')` for settings, Notebook, reminders,
  timers and speech diagnostics. Keep personal data and credentials out of
  fixtures, reports and artifacts. Preserve atomic, serialized writes and
  migration compatibility. Commit state after storage succeeds, retain drafts
  and schedules on failure, and back up corrupt data before recovery writes.
- Recurring reminders follow local calendar time. Deliver one overdue alert and
  advance a missed repeat. Persist a restored timer's removal before alerting.
  Preserve versioned tour completion across restart and preference reset.
- Direct queries try custom actions, assistant skills, other built-ins, optional
  AI and web fallback in that order. Explicit built-in results bypass custom
  actions. Preserve request and speech cancellation across navigation, animation
  loading and interrupted replies. Preserve authored GIF timing, color and
  transparency. Keep decoding off the UI path and hidden animation paused.
- Keep privilege in the main process, renderer Node integration disabled,
  context isolation enabled, and the CSP and navigation restrictions intact.
  The current renderer uses `sandbox: false`. Validate IPC inputs in main and
  expose named capabilities only. Treat remote content as untrusted and preserve
  URL, path and command checks. Keep Everything loopback-only and retain parsed
  loopback detection for local AI. Keep Notebook content out of AI requests
  unless authorized. Exclude API keys, transcripts and query contents from
  speech diagnostics.
- Keep local capture and inference in the owned utility process. Preserve
  opt-in wake, selected input validation, the same-capture wake handoff and
  cancellation before TTS. Wait for microphone release or worker exit before
  starting another capture. Preloading stays microphone-free. Keep the compact
  window's dismissal and expansion coordinated with wake and command dispatch.
- Keep pinned model files, hashes and notices in sync with packaging. Generate
  `.winapp/` through the existing tools, using matching WinRT runtime and code
  generator versions. Preserve saved voice preferences during fallback.
  Windows startup belongs to the installed app, respects disabled Startup Apps
  entries, and needs rollback on save failure. Keep native tests explicit about
  real microphone access and hardware limits.

## Release work

Preparation, merge, version changes, tags, releases (including drafts), asset
uploads and deployment have separate authorization. Commit or merge approval
does not grant push or publication approval.

Use the actual previous published stable tag and the reviewed target for release
notes. Keep version, app identity and package metadata consistent. Public
targets are Windows x64 NSIS and Linux x64 AppImage, DEB and RPM. Use local
Windows evidence and the full Linux `validated-full-` artifact from the
reviewed release commit. Reuse evidence that applies and rebuild when the intended
release SHA changes. Record build provenance and check artifact hashes. Keep
optional AppX, personal profiles and internal QA out of public downloads. Updates
open a verified stable release page.

Preserve [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md), packaged license texts,
model cards, Electron credits and [PRIVACY.md](PRIVACY.md). Review the affected
materials when dependencies, models, assets or distribution methods change,
or when a concrete new concern arises. Provide applicable corresponding source
and replacement or relinking materials with downloads, including the AppImage
companion. Record specific gaps and distinguish known obligations from questions
that require external permission. Refer to existing documented uncertainties
without reopening them routinely or claiming clearance. Keep internal research
outside release artifacts.

## Commits and handoff

Use concise imperative commit subjects and preserve the maintainer's Git
identity. Commit only when authorized. For a commit Codex materially contributes
to, add this trailer once, separated from the body by a blank line:

```text
Co-authored-by: Codex <267193182+codex@users.noreply.github.com>
```

Apply the trailer only to Codex contributions. Preserve existing credits and
history. Keep dependencies, build output, generated bindings and local QA out
of commits. Report what changed, what was verified and any remaining limits,
distinguishing fixtures, real application checks and hardware acceptance.
