# Working on Cortana Electron

Follow [Build it yourself](README.md#build-it-yourself) to get a checkout running. The interface is plain HTML, CSS and JavaScript. Start in `index.html` and `style.css` for layout or `renderer.js` for interactions and command routing. Native services and saved data live on the main-process side in `main.js`. The Linux desktop adapter lives in `lib/linux.js`. The renderer calls those services through the named capabilities in `preload.js`.

## Before submitting

- Confirm you have the rights to submit your contribution. By submitting original code, you agree to license it under the project’s [GPL-3.0 terms](LICENSE).
- Identify third-party code, artwork, audio, models and data. Give the source, applicable license and required notices, and check redistribution permission before including the material.
- Remove personal information, credentials and API keys from contributions, screenshots and diagnostic reports. Review copied diagnostics before posting.

## Trying a change

`npm start` opens Cortana with your normal app profile. For work on reminders, Notebook data or preferences, the workflow checks are a convenient way to try changes with disposable data. They keep reports under `.verification/`.

| To check | Run from the repository root |
| --- | --- |
| JavaScript syntax and unit tests | `npm run check`, then `npm test` |
| Interface workflows in the movable window | `npm run smoke -- --workflows` |
| The same workflows in the classic window | `npm run smoke -- --workflows --classic` |
| Notebook, reminders and timers | `npm run smoke:productivity` |
| The welcome tour | `npm run smoke:tour` |
| Commands, persistence and a local AI fixture | `npm run checkup` |

For changes to weather, web search or online voices, `npm run checkup -- --live` adds calls to public services. To exercise the app with HTTP and HTTPS blocked in the test process, run `npx --no-install electron scripts/offline-smoke.cjs --label=offline`. The offline check simulates audio and desktop actions.

On Linux with XWayland, pass `--ozone-platform=x11` to Electron verification
commands so they keep their original process and exit status.

## Translations

Interface text is translated through `locales/*.json`. `locales/en.json` is the
English source: each key is the exact English text, and its value is the same
text. Keys come from `index.html` and from literal `localize('...')` and
`plural('...', '...', count)` calls in `renderer.js`, `main.js`, `preload.js`
and `lib/`. After changing user-facing text, run
`node scripts/extract-strings.cjs` to regenerate it; `npm test` fails while it
is out of date.

- Use whole sentences with named placeholders, such as
  `localize('Added {item} to your {list} list.', { item, list })`. Never join
  translated fragments, because word order differs between languages.
- Use `plural('{count} minute', '{count} minutes', count)` for counts. Plural
  keys get `#one`, `#few`, `#many` and `#other` variants so languages such as
  Polish can use all their forms.
- Format dates and numbers with `CortanaI18n.locale()`.
- The first argument must be a string literal so the extractor can find it.
  Keep stored values, IDs, logs and user content untranslated.

Cortana uses the Language setting, or the system language when it is set to
Automatic, and falls back to English for any missing or empty string. Changing
the language restarts Cortana.

Cortana ships English, Spanish, German, French, Dutch and Polish. To
contribute without a website, submit a pull request with a UTF-8 JSON object
such as `locales/it.json`. Keep the English keys and placeholders such as
`{version}` and `{time}` intact. Translate the values as plain text. A partial
file is fine.

Commands in other languages go through `lib/command-language.js`. Each
`lib/commands/<code>.js` rewrites a native command into the canonical English the
built-in grammar already understands, and returns `null` for anything else so
custom actions, AI questions and web searches keep the user's own words. User
content (list items, reminder text, names, cities) stays as typed. Spoken
commands go through the same modules once the speech model has recognised them.
`test/fixtures/canonical-commands.json` lists the canonical commands, and
`test/helpers/command-route.cjs` shows which handler a sentence reaches in any
language. Each language has its own `test/commands-<code>.test.cjs`, and
`test/command-examples.test.cjs` checks that every example command quoted in a
translation works in that language. To add a language, add it to
`LANGUAGES` in `lib/i18n.js`, its locale file, a command module and its tests, and
add it to a model's `languages` in `SPEECH_MODELS` (`lib/speech-model.js`).

### Running a translation website

Weblate is optional. The app reads only the files bundled with each build.
People receive reviewed translations when they install a build containing them.
A website outage has no effect on startup, language selection or update checks.

1. Create a Weblate project and a component for this repository's `main`
   branch. Use [GitHub pull requests](https://docs.weblate.org/en/latest/vcs.html)
   and a separate translation branch or fork. Limit the integration to this
   repository. Keep the bot credentials on the service.
2. Select [JSON file](https://docs.weblate.org/en/latest/formats/json.html),
   English as the source language, `locales/*.json` as the file mask and
   `locales/en.json` as the monolingual base. Generate English in the repo.
   Have Weblate pull changes after merges using a webhook or periodic sync.
3. Review the translated JSON in a PR. Check the keys and placeholders,
   run `node scripts/extract-strings.cjs --check` and `npm test`, then try
   the language in both window modes, including longer labels. Merge the
   reviewed files before building.

### Retiring or moving the site

Pause edits, commit and push pending translations from Weblate, then review
the last PR and check that the wanted files are on `main`. Export any work
still in review. Git alone won't preserve suggestions, accounts or translation
memory. Keep a private [Weblate backup](https://docs.weblate.org/en/latest/admin/backup.html)
if you might restore the service. Remove the webhook, revoke the integration's
repository access and tokens, and point contributors to GitHub PRs before
retiring the host. Leave `locales/` in the repo and package. No app migration
or emergency release is needed.

## Windows 10 design references

The home orb, greeting and search box keep the classic assistant layout.
[Microsoft's October 2017 preview](https://blogs.windows.com/windows-insider/2017/10/13/announcing-windows-10-insider-preview-build-17017-pc/)
introduced Collections and described a Home focused on tips and search.
[Build 17063](https://blogs.windows.com/windows-insider/2017/12/19/announcing-windows-10-insider-preview-build-17063-pc/)
introduced the Organizer and Skills tabs and combined Lists with Collections.
Compare the rail, profile row, tabs, quick actions and collection tiles with
[these Windows 10 screenshots](https://pureinfotech.com/windows-10-redstone-4-version-1803-new-features/).

The recreation keeps Collections available separately in the narrow assistant
window. Its illustrated category shortcuts create local collections on demand.
The profile uses the local nickname, and Skills links to working preferences.
Check both window modes with the productivity smoke helper, including keyboard
navigation and the draft left behind after a failed save.

## Linux development builds and compatibility checks

The [Linux verification workflow](.github/workflows/linux-build.yml) runs on branch pushes and pull requests. Windows checks and installer builds run locally. After pushing, open the commit's Actions run and check the source, package, desktop and distribution job summaries. A failed setup or package download can prevent later checks from running. The first failing step and its log identify how far the job got.

| Environment (x86-64) | Routine checks |
| --- | --- |
| Ubuntu 22.04 hosted VM | Locked install, syntax, unit tests, movable and classic Electron workflows, reduced-motion opening, Notebook/productivity, tour, checkup, offline commands and restart persistence. Xvfb, Openbox, D-Bus and virtual PulseAudio devices provide a disposable desktop. |
| Ubuntu 24.04 and 26.04, Debian 13 | Required DEB installation, dependencies, desktop entry/icon, packaged renderer, settings saved to disk, native speech fixture and removal. Each also launches the extracted AppImage. |
| Fedora 45, openSUSE Leap 16.0 | Required RPM installation and the same packaged probes. Debian 13 and Fedora 45 also check a clean source installation and native modules in a separate image. |
| Debian 12, Ubuntu 26.10, AlmaLinux 9, Arch Linux, openSUSE Tumbleweed | Extended userspace probes. Arch runs the AppImage. The remaining entries also test their native installer. |
| Linux Mint 22.3 Cinnamon edition | Extended DEB and AppImage probes using the official live ISO userspace. Its size makes it an on-demand check. |
| Ubuntu 22.04 hosted desktop probes | Normal FUSE-mounted AppImage, Speech Dispatcher synthesis measured at a virtual speaker, rejection of disabled Chromium sandboxing, and installed DEB under the headless Weston Wayland compositor. |

The build compiles no custom Electron runtime. It packages the locked x64 distribution on Ubuntu 22.04, checks the payload and hashes both bundled speech models. Each distribution uses the same checksummed packages, a fresh tester account and the hosted kernel. Its packaged probe has no access to the development checkout. The speech test decodes a checksum-pinned WAV without physical capture. X11 tests exercise classic placement. Native Wayland uses the movable window.

Ordinary pushes and pull requests use the required matrix. A manual **full** run includes every required and extended entry. All selected entries must pass, and the matrix keeps running after individual failures so their results remain visible. The extended environments are outside routine verification.

The QA jobs retain selected screenshots and status reports for seven days. Each QA artifact name ends with the attempt number, for example `-a2`. When rerunning a failed job, use the QA report from its successful attempt and keep the successful reports from earlier attempts for jobs that reused their outputs. The three-day **candidate** artifact holds the exact packages under test, and full runs build the AppImage relinking source companion in a parallel **appimage-source** job. A main-branch push or a manual, non-diagnostic run can promote the packages after the source, packaging, desktop, every selected compatibility job and (for full runs) the AppImage source job succeed. The promoted artifact starts with **validated-required-** or **validated-full-** and contains the AppImage, DEB, RPM and `SHA256SUMS-linux.txt` for fourteen days. Pull requests and single-distribution diagnostics cannot promote packages.

To request a run, open **Actions → Linux verification → Run workflow** and select the branch. Use **required** for routine checks, **full** to include the extended matrix, or enter one distribution ID. With the GitHub CLI:

```sh
gh workflow run linux-build.yml --ref main -f scope=full
gh workflow run linux-build.yml --ref main -f distro=fedora-45
gh run list --workflow linux-build.yml
gh run view RUN_ID --log-failed
gh run download RUN_ID --pattern 'validated-*'
```

For a release, dispatch `scope=full` with an empty distribution field on the ref containing the reviewed release commit. Verify the run's head SHA, the individual job results and QA reports for every distribution listed in the matrix. Download the **validated-full-** artifact from that exact run and check it with `sha256sum --strict -c SHA256SUMS-linux.txt`. Use those binaries alongside the locally verified Windows x64 Setup from the same commit and version. If a merge or version update changes the intended release SHA, repeat both builds and their verification.

The full run also packages the AppImage runtime source and relinking materials.
It checks the AppImage runtime's bytes against the pinned upstream runtime, relinks
with a modified libfuse, compares the application payload byte for byte, and tests
extraction with the replacement. Verify the companion archive's `.sha256` file
and the AppImage digest in its `verification.txt`. Offer the source archive and
its checksum alongside the AppImage on the same release page. When changing the
runtime, update both the packaging tool pin and the [relinking inputs](scripts/appimage-relink/sources.tsv),
then repeat the full check. See [runtime relinking](scripts/appimage-relink/README.md)
for the build and replacement instructions.

Windows Setup uses the pinned `nsis@1.2.1` toolset with the NSIS 3.12 security
fixes. Run `npm run dist` on Windows so quoted build arguments reach the native
compiler directly. Cortana's update notification opens the GitHub release page, so the
Windows package omits Electron Builder's separate automatic-updater elevation
helper. Installer elevation uses the NSIS installer itself.

Prepare the FFmpeg and Windows Setup source companion from the reviewed checkout
using Bash, GNU tar, `sha256sum`, `curl` and `7z`. For example, in Git Bash:

```sh
bash scripts/prepare-release-sources.sh .verification/release-sources .verification/release-source-cache
```

Verify the resulting archive's `.sha256` file and offer the companion beside the
packages. The script can reuse verified downloads from its cache; if a fresh
Gitiles download of Chromium's FFmpeg tarball has a different gzip wrapper, it
verifies the extracted file tree digest instead. Refresh the pins and
[build and replacement guide](scripts/release-sources/README.md) when Electron
or the NSIS toolset changes.

To assemble and checksum-verify all ten release assets (including `SHA256SUMS.txt`
and the `git archive` project source tarball) without manually gluing filenames
together:

```sh
node scripts/prepare-release-assets.cjs \
  --linux-dir .verification/validated-full-linux \
  --win-setup dist/Cortana-Electron-Setup-X.Y.Z.exe \
  --third-party-dir .verification/release-sources \
  --out .verification/release-assets \
  --notes .verification/release-notes.md
```

The helper checks that `package.json`, `Package.appxmanifest`, `HEAD` and
`origin/main` agree, writes LF-terminated `SHA256SUMS.txt`, verifies every file
and prints the suggested `gh release create --draft` command.

A separate [Windows checks workflow](.github/workflows/windows-check.yml) runs
`npm ci`, `npm run check`, `node scripts/extract-strings.cjs --check` and
`npm test` on pull requests and `main` pushes. Installer builds, signing and
hardware speech checks remain local.

To reproduce the source job on a disposable Ubuntu desktop, install Node 22.12+, Xvfb, xauth, Openbox, x11-utils, D-Bus, PulseAudio and its utilities, then run `bash scripts/ci/linux-session.sh bash scripts/validate-linux.sh --source`. Development builds also need `rpmbuild` (the `rpm` package on Ubuntu). For a distribution-specific package failure, use the matching ID and the exact candidate from that run. The workflow's rootfs helper is intended for a disposable Linux VM with Docker, mount namespaces and sudo.

To add or refresh a distribution, update [the matrix](scripts/ci/distributions.json), choose its package family in [the distro setup](scripts/ci/distro.sh), and run the full matrix. OCI references pin the publisher's x86-64 manifest digest. Distro package managers resolve current signed updates, so the base and the resulting package versions can age independently. Refresh rolling digests deliberately, especially after keyring or repository changes. The Mint ISO checksum comes from the [Mint-signed checksum list](https://linuxmint.com/verify.php). Verify the signature with the project's published key whenever changing the ISO. Promote an extended entry only after observing successful independent runs.

Mint editions sharing an Ubuntu base and Pop!_OS can benefit from the corresponding Ubuntu result. Manjaro has its own package promotion cycle. Treat these family relationships as partial evidence. Use a real session for GNOME, Plasma, Cinnamon, Xfce or COSMIC tray and launcher behavior, portals, hotkeys, autostart, multi-monitor placement, scaling, GPU drivers, Bluetooth, audible speech and microphone/wake acceptance. The WinRT and Windows voice fixture suite runs locally on Windows.

The workflow uses standard GitHub-hosted Linux runners with read-only repository access and pinned actions. GitHub provides standard runner compute free for public repositories. Artifact storage and cache limits depend on the account plan. Retention is short and the only shared application cache contains speech models rechecked against the source manifest. See [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) and [Actions limits](https://docs.github.com/en/actions/reference/limits).

## Legacy Cortana fonts and icons

Source and installed builds use the same runtime font lookup. Segoe UI,
Segoe MDL2 Assets, Cortana MDL2 Assets and Segoe UI Soundlines are used when
available on the system. The bundled MIT-licensed icon subset and the
existing text font stack cover systems without those faces. The app
selects the legacy icon families explicitly, including on Windows 11.

Source runs use `build/Cortana-1607`. The Windows and Linux packagers copy
the nine font files and three images into `resources/Cortana-1607`. Both
the packager and runtime verify sizes and SHA-256 against `lib/classic-assets.js`.
A missing or changed file stops packaging. The runtime can still display
the interface if files are damaged after installation. No profile folder
or environment variable is required. Source runs alone support a
`CORTANA_1607_ASSETS` override for testing.

Run `npx --no-install electron scripts/desktop-smoke.cjs` with and without
`--classic` to check the included assets. The separate `--installed-fonts`
and `--bundled-icons` tests deliberately disable them to exercise fallbacks.

## Validating on a Linux VM

From the Windows checkout you want to test, run:

```powershell
node scripts/sync-linux.cjs --host your-ssh-alias --run xvfb
```

Set `CORTANA_LINUX_HOST` to reuse the SSH alias, or pass `--host` each time.
The default remote root is `~/cortana-validation`. Override it with `--root`
or `CORTANA_LINUX_ROOT`. The script needs Git, tar, SSH and SCP on Windows.
It sends tracked files as they exist in the working tree, including modified
files and deletions. List each related untracked file with its own
`--include path/to/file`. Each run creates a new snapshot, verifies a SHA-256
manifest on the VM, and prints its path and Git base. Keep real profiles,
credentials and generated dependencies outside the snapshot.

Run the same checks directly from a disposable Linux checkout:

```sh
bash scripts/validate-linux.sh --xvfb
```

Use `--desktop` to exercise the active graphical session or `--build` for a
clean install, syntax checks, unit tests and packaging. The desktop mode uses
X11 or XWayland and tests the AppImage's normal display selection and classic
corner placement. All modes record results under the printed `.verification`
directory. The graphical checks reuse the app's smoke scripts and report
screenshots, native dependency checks and packaged offline inference. Test
a fresh profile, tray behavior and audible input/output manually on the
intended desktop. On hosts with restrictive AppArmor, configure an
administrator-approved namespace profile for the test executables before
running Electron. See [Ubuntu AppImage startup](README.md#ubuntu-appimage-startup)
for the installed app.

For an Ubuntu installer change, install the exact built `.deb` on the testing VM
with `sudo apt install ./cortana-electron_VERSION_amd64.deb`. Run
`bash scripts/smoke-linux-installed.sh --desktop` as the desktop user. The same
script supports `--xvfb` for CI and `--wayland` for a native Wayland launch. Check the app menu
entry, icon, notification source, classic placement and the start-at-sign-in
setting in a disposable profile. Confirm reinstall and removal of the package
entry and its scoped AppArmor profile. Use the XDG config and cache variables
to isolate manual launch tests from the desktop user's existing profile.

Linux packaging downloads the checksum-pinned Electron Builder AppImage
toolset 1.2.1 to `.appimage-tools/`. It uses the static runtime and avoids
the bundled zstd conflict with newer Ubuntu host tools. A deliberately
configured `APPIMAGE_TOOLS_PATH` overrides this download. Windows packaging
uses its existing installer toolchain.

## Working on speech

On Windows the first source launch prepares the WinRT bindings. On Windows and Linux it also downloads the recognition and wake models. To fetch the models separately, run `npm run speech:prepare`. It checks the files against their pinned hashes and reuses them from `.speech-models/` on subsequent runs. Add `-- --language=de` (or `es`, `fr`, `nl`, `pl`, `all`) to also fetch the 682 MB multilingual model that recognizes the other app languages. Setup bundles only the English models; installed copies download the multilingual model from Voice settings into the user cache folder.

`npm run speech:smoke` runs samples synthesized with a Windows voice through the native recognizer and exercises the UI with a disposable profile. Add `-- --classic` to check the classic window. After building with `npm run dist`, use `npm run speech:smoke -- --packaged --native-only` to check that the packaged native modules and models load.

For a microphone startup or release problem, `npm run speech:smoke -- --capture-probe --native-only` briefly opens the real default microphone and reports capture and release stages. For a misheard command, include the recognition engine, how you started listening, and what you expected to happen. The app’s **Copy speech diagnostics** button provides a report you can review before posting. Settings files can contain provider keys, so keep them out of bug reports.

The [speech research notes](ROADMAP.md) cover the WinRT dictation experiments, model comparisons and Bluetooth findings. They also explain which observations came from recorded samples and which still need someone at a microphone or listening on a headset.

## Eva verification

The Windows build copies `voice/eva` into `resources/voice/eva`. Keep the 25 model files and the 870 decoded en-US assistant WAVs byte-for-byte intact. The index digest in `lib/eva-bank.js` pins the recording set. `lib/eva-model.json` pins the model and the read-only token helper. Keep the helper LF-terminated and review its digest after any edit. The Windows afterPack hook verifies the copied files. No external extraction folder, installed Eva token, Python, codec, download or registry edit is needed to speak.

In English, use **Settings → Voice → Preview Eva**. Select **Windows (offline)** and **Microsoft Eva Mobile** for regular replies. The helper uses Windows PowerShell 5.1 and Windows SAPI to synthesize plain text from the app's voice data. At pitch 1, verified phrases and dynamic slots can share a single audio file, microphone hold, output device and cancellation lifecycle. Other pitches synthesize the whole reply. Speed is applied by the media player. Edge still takes precedence when selected and available.

Only map complete phrases with known wording. For dynamic values, mark the last safe phone boundary before the example value and listen for leakage. Preserve the actual data in one native speech segment. Recheck the full reply when changing a cut.

Run `node --test test/eva.test.cjs test/speech-output.test.cjs` for portable fixtures and bank verification. On Windows, run `npx --no-install electron scripts/eva-smoke.cjs` and repeat with `--classic`. These checks hide registered Eva entries from the test renderer, mute app output, use a disposable profile and save pre-playback WAVs for review in `.verification`. For the packaged app use `--diagnostic-smoke --skip-speech --diagnostic-eva --mute-audio`. This tests media playback for fixed and mixed replies without opening the microphone.

To produce a Windows package without `voice/eva` (for example, if those assets need to be omitted), set `CORTANA_WITHOUT_EVA=1` before running `npm run dist`. That excludes `voice/eva` from the packaged resources and skips Eva verification during `afterPack`; at runtime Cortana hides the Eva preview row, omits the bundled voice entry, and falls back to Edge or the default Windows voice while preserving any saved Eva preference.
