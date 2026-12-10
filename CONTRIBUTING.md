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
commands so they keep their original process and exit status. The cross-platform
workflow checks the Debian package payload and launches the AppImage on a Linux runner. Real Linux desktop,
microphone and speaker checks still need the intended hardware.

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

On Windows the first source launch prepares the WinRT bindings. On Windows and Linux it also downloads the recognition and wake models. To fetch the models separately, run `npm run speech:prepare`. It checks the files against their pinned hashes and reuses them from `.speech-models/` on subsequent runs. Setup bundles the models for installed users.

`npm run speech:smoke` runs samples synthesized with a Windows voice through the native recognizer and exercises the UI with a disposable profile. Add `-- --classic` to check the classic window. After building with `npm run dist`, use `npm run speech:smoke -- --packaged --native-only` to check that the packaged native modules and models load.

For a microphone startup or release problem, `npm run speech:smoke -- --capture-probe --native-only` briefly opens the real default microphone and reports capture and release stages. For a misheard command, include the recognition engine, how you started listening, and what you expected to happen. The app’s **Copy speech diagnostics** button provides a report you can review before posting. Settings files can contain provider keys, so keep them out of bug reports.

The [speech research notes](ROADMAP.md) cover the WinRT dictation experiments, model comparisons and Bluetooth findings. They also explain which observations came from recorded samples and which still need someone at a microphone or listening on a headset.
