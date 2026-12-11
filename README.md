# Electron Cortana, or... Cortana Electron!
Cortana Electron is an independent, community-developed Windows desktop assistant inspired by Microsoft's original Cortana.

This project is not affiliated with, endorsed by, or sponsored by Microsoft.

[Download Cortana Electron for Windows](https://github.com/SoftBluey/Cortana-Electron/releases/latest)

## About The Project

As a kid, my Nana got me into tech. What was one thing she let me do? Talk to Cortana. She had a whole Microphone setup for Cortana. I miss those days, and I want Cortana back. (I love you Nana!)
...
So, I decided to try and work on bringing Cortana back, the way I remember.

<img width="378" height="660" alt="Cortana Electron" src="https://github.com/user-attachments/assets/845eca5a-4a70-4358-8837-0a9818e35b58" />

## Getting started

Grab the **Setup `.exe`** from the [latest release](https://github.com/SoftBluey/Cortana-Electron/releases/latest), run it, then open **Cortana Electron** from the Start Menu. The installer includes the English speech models. Windows 11 x64 is the tested setup. Windows 10 and Windows on ARM still need testing. See the [release notes](https://github.com/SoftBluey/Cortana-Electron/releases) for changes in each version.

On first launch, the welcome tour shows you around. Give Cortana a name to call you and a city for weather, or skip the tour and get straight to the assistant. You can revisit it under **Settings → System → Take a tour**.

For Linux x64 setup and requirements, see [Cortana on Linux](#cortana-on-linux).

## Features

**Talking to Cortana.** Type in the search box or click the microphone to speak. On Windows x64, Local English is the default recognizer. It works offline and the microphone audio stays on your computer. Pick your microphone under **Settings → Voice**. For hands-free use, turn on **“Hey Cortana”**, say the wake phrase, then give your command when the listening window appears. Wake listening is off by default. If you switch to Windows online dictation, Microsoft may receive your speech.

**Spoken replies.** Cortana uses Microsoft Edge Neural voices by default. These need an internet connection because the reply text goes to the speech service. For an offline voice such as Microsoft Zira, choose **Windows (offline)** under **Spoken replies**. The voices you see depend on what Windows has installed. The **Speaker** setting lets you choose where you hear Cortana’s replies, chimes and alerts.

**Notebook and My day.** The Notebook keeps your notes, tasks and named lists on this computer. You can add groceries by voice, have Cortana read the list back, then check things off in the Notebook. Open **My day** for today’s reminders, unfinished items and running timers together.

**Reminders and timers.** Set a one-time reminder or schedule one to repeat daily, on weekdays or weekly. You can run several timers at once and name each one so it’s easy to cancel the right one. Saved reminders and timers survive restarts. Cortana needs to be running to alert you, including from the tray. If something comes due while she’s closed, you’ll get the alert when you reopen her. When a timer or reminder rings, dismiss it or snooze it. If you tend to miss the first chime, turn on **Keep alerts ringing** in Settings.

**Around the desktop.** Cortana can open apps, look up the time in another city, do arithmetic and check the weather. She can change the volume of your default playback device and ask the current player to pause, resume or skip a track if it supports that Windows media command. Record an **Assistant keyboard shortcut** in Settings to bring her up from another app. Enable **Shortcut starts listening** if you want to speak as soon as you press it.

**Startup and background operation.** Turn on **Start with Windows** in the installed app to launch quietly in the notification area when you sign in. The background preference controls what happens when you dismiss Cortana. Leave her running in the tray if you want reminders, timers and your shortcut to work with the window closed.

**Search and optional AI.** DuckDuckGo results appear inside Cortana. The browser search engine setting applies when you send a search to your browser. Built-in commands work without an AI account. If you want AI replies for other questions, connect an OpenAI-compatible provider in Settings or choose a local server such as Ollama or LM Studio. Questions handled by AI go to the provider you select. Search suggestions can send what you type to Google before you submit it. See the [privacy notes](PRIVACY.md) for details on speech, search, weather and other online features.

## Things to try

- “Create a shopping list”, then “add milk to my shopping list”.
- “Remind me to stretch every Friday at 3 pm”. Review the reminder and save it.
- “Set a five minute timer named tea”. Later, ask “show timers”.
- “What time is it in Tokyo?” or “weather in Chicago”.
- Type `4+4` or ask “what is four plus four?”
- “Pause music” or “set volume to 30 percent”.

## Known limitations and troubleshooting

- **Trouble hearing you?** Check the microphone selected in Voice settings. If Windows online dictation fails, try Local English on x64 or type your request. For a bug report, use **Settings → Troubleshooting → Copy speech diagnostics**. The report omits transcripts and API keys.
- **Bluetooth audio sounds different?** Wake listening keeps the microphone open, which can put a headset in hands-free mode. Switch wake off and use the microphone button or shortcut for individual requests. Some systems also have an unresolved speaker pop when listening starts.
- **Missing a spoken reply?** Check the selected speaker. If an Edge voice is unavailable, Cortana tries an installed Windows voice. For offline replies, make sure Windows has a speech voice installed.

## Built with

The interface uses HTML, CSS and vanilla JavaScript inside [Electron](https://www.electronjs.org/). Local recognition uses [sherpa-onnx-node](https://www.npmjs.com/package/sherpa-onnx-node), with [node-cpal](https://www.npmjs.com/package/node-cpal) for microphone input. [dynwinrt](https://www.npmjs.com/package/@microsoft/dynwinrt) connects to Windows recognition and media controls, and [node-edge-tts](https://www.npmjs.com/package/node-edge-tts) supplies the online voices.

## Build it yourself

For the tested Windows 11 x64 setup, install [Node.js](https://nodejs.org/) **22.12 or newer** and Git, then run these commands in a terminal.

```sh
git clone https://github.com/SoftBluey/Cortana-Electron
cd Cortana-Electron
npm ci
npm start
```

The first source run needs internet access to restore the Windows bindings and download about 88 MiB for the English speech models. Model preparation uses the Windows `tar.exe` command. To build the Windows installer, run `npm run dist` from the repository root. You’ll find the Setup executable in `dist/`.

See the [contributor guide](CONTRIBUTING.md) for development checks and speech troubleshooting, or the [roadmap](ROADMAP.md) for research and planned work.

## Cortana on Linux

Linux x64 is a secondary platform. Cortana uses the same typed commands, Notebook,
reminders, timers, search and optional AI features. Use an X11 desktop or a Wayland
session with XWayland for the classic corner placement and global shortcut. Under
Wayland with XWayland available, Cortana relaunches using X11 unless you choose an
explicit Electron display backend with `--ozone-platform`.

### Install on Ubuntu

Use the x64 `.deb` to install Cortana on Ubuntu. Open it with your package
installer, or run this from the download folder after substituting the version
shown in the filename:

```sh
sudo apt install ./cortana-electron_VERSION_amd64.deb
```

If Cortana is already open from an AppImage, use its tray menu to quit it. Open
**Cortana Electron** from the app menu. The installed app updates any existing
Cortana sign-in entry to point to the installed executable. In **Settings → System → Start at
sign-in**, you can choose whether Cortana runs in the background when you log in.
The package registers the app menu, icon and notification identity, installs
its dependencies and loads an AppArmor profile for the installed executable
on supported Ubuntu systems. Remove the package with `sudo apt remove
cortana-electron`. Your settings and Notebook stay in your home directory.

### Run the portable AppImage

The x64 AppImage runs directly from its file. Use the `.deb` for desktop menu
and icon integration on Ubuntu. Compare the file's SHA-256 with
`SHA256SUMS-linux.txt` when provided, then make it executable.

```sh
chmod +x Cortana-Electron-VERSION.AppImage
./Cortana-Electron-VERSION.AppImage
```

Replace `VERSION` with the version in the filename. The AppImage needs an
Electron-compatible desktop and a host policy that permits Chromium to use
unprivileged user namespaces. If FUSE mounting is unavailable, use
`APPIMAGE_EXTRACT_AND_RUN=1` before the launch command. Chromium's global sandbox
must stay enabled. Cortana's own local renderer currently runs with
`sandbox: false`, context isolation and a named preload bridge.

- **Speech recognition.** Local English handles dictation and optional **Hey Cortana**.
  Microphone audio is processed on your computer. A recognized command can still
  use web services or the configured AI provider. Native capture requires glibc 2.34
  or newer and uses PulseAudio or PipeWire's PulseAudio compatibility, with ALSA
  as a fallback. Wake listening is off by default.
- **Spoken replies.** Edge voices send reply text to Microsoft's service. The offline
  system-voice option uses Speech Dispatcher and a locally installed voice such as
  eSpeak NG. Local voice playback uses the system default output. Windows Eva and
  Windows recognition are available in the Windows version. Copying Windows voice
  or speech components into Wine raises separate security and license questions.
- **Desktop tools.** App launching uses GIO and detected desktop entries. Volume
  uses `pactl` from `pulseaudio-utils`, which the `.deb` installs. Media controls need
  `dbus-send` and an MPRIS player. Lock, power
  and sign-out use the available systemd services. To start at sign-in, put the
  AppImage in its permanent location before enabling the XDG autostart entry.
  Everything search and Windows accent following are Windows features.

Linux desktop, audio and desktop-service behaviour depend on the distribution.
For first-time acceptance, test the shipping package on the intended desktop. The
Linux icon fallback is a modified subset of Microsoft's MIT-licensed [Fluent UI
System Icons](https://github.com/microsoft/fluentui-system-icons). The [license
text](fonts/LICENSE-fluent-system-icons.txt) accompanies the font.

To build from source on Linux, install Git, Node.js 22.12 or newer and `tar`, then
run `npm ci` and `npm start`. The first launch downloads the pinned speech
models. With `rpmbuild` installed, run `npm run dist` to build the x64 DEB, RPM and AppImage.
For development downloads and distribution coverage, see [Linux verification](CONTRIBUTING.md#linux-development-builds-and-compatibility-checks).

### Ubuntu AppImage startup

Start the AppImage from a terminal if it closes immediately from the file manager.
If it reports that Chromium sandboxing is required, Ubuntu's AppArmor policy
may be blocking the user namespaces Chromium needs. An administrator can grant
that permission to the verified AppImage at a fixed location:

1. Compare the download with its published checksum. Copy it to a fixed,
   administrator-owned location such as `/opt/cortana-electron/Cortana-Electron.AppImage`.

   ```sh
   sudo install -Dm755 ./Cortana-Electron-VERSION.AppImage /opt/cortana-electron/Cortana-Electron.AppImage
   ```
2. Create `/etc/apparmor.d/cortana-electron-appimage` with
   `sudoedit /etc/apparmor.d/cortana-electron-appimage`. Use the exact executable
   path as the profile attachment.

   ```text
   abi <abi/4.0>,
   include <tunables/global>
   profile cortana-electron-appimage /opt/cortana-electron/Cortana-Electron.AppImage flags=(unconfined) {
     userns,
   }
   ```

3. Load the profile with
   `sudo apparmor_parser -r /etc/apparmor.d/cortana-electron-appimage`,
   then launch the AppImage at that path.

The profile grants the namespace permission to that executable and keeps
Ubuntu's system-wide restriction in place. See [Chromium's AppArmor guidance](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md)
for details.

## Community and license

Come say hi to BlueySoft in [DobiNet, our community Discord](https://discord.gg/PenwDkZNtb). For bugs and feature requests, please use [GitHub Issues](https://github.com/SoftBluey/Cortana-Electron/issues).

The project’s original source code is licensed under the [GNU General Public License v3.0](LICENSE). Third-party materials remain subject to their own licenses and intellectual property rights. The project’s license does not grant rights to Microsoft’s intellectual property. See the [third-party notices](THIRD-PARTY-NOTICES.md).

For intellectual property concerns, contact BlueySoft through the [DobiNet community](https://discord.gg/PenwDkZNtb) and ask for a private follow-up.
