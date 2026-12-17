# Electron Cortana, or... Cortana Electron!
Cortana Electron is an independent, community-developed desktop assistant for Windows and Linux, inspired by Microsoft's original Cortana.

This project is not affiliated with, endorsed by, or sponsored by Microsoft.

[Download Cortana Electron](https://github.com/SoftBluey/Cortana-Electron/releases/latest)

## About The Project

As a kid, my Nana got me into tech. What was one thing she let me do? Talk to Cortana. She had a whole Microphone setup for Cortana. I miss those days, and I want Cortana back. (I love you Nana!)
...
So, I decided to try and work on bringing Cortana back, the way I remember.

<p>
  <img width="240" alt="Cortana Electron Home with Cortana’s blue ring and search box" src=".github/screenshots/cortana-home.jpg" />
  <img width="240" alt="Cortana Electron Notebook showing the Organizer shortcuts" src=".github/screenshots/cortana-notebook.jpg" />
  <img width="240" alt="Cortana Electron Collections showing five starter categories" src=".github/screenshots/cortana-collections.jpg" />
</p>

## Getting started

Choose a package from the [latest release](https://github.com/SoftBluey/Cortana-Electron/releases/latest). Windows and Linux downloads are for **x64** (also called **amd64** or **x86_64**) and include the English speech models. Windows 11 x64 is the primary tested desktop. Windows 10 and Windows on ARM still need independent testing. ARM64 is outside the release targets. The pinned Electron runtime no longer provides 32-bit x86 builds for [Linux](https://www.electronjs.org/blog/linux-32bit-support) or [Windows](https://www.electronjs.org/blog/electron-44-0#removed-windows-32-bit-and-linux-32-bit-arm-support).

On Windows, run the unsigned **Setup `.exe`**, then open **Cortana Electron** from the Start Menu. On Linux, use the [DEB, RPM or AppImage instructions](#cortana-on-linux). See the [release notes](https://github.com/SoftBluey/Cortana-Electron/releases) for the test coverage of each release.

The welcome tour lets you choose a voice service, listening sounds, ringing and Home suggestions. Try a joke or ask the time, then give Cortana a name to call you and a city for weather. You can skip setup. If you finished or skipped the previous tour, only the two new pages appear once. You can revisit it under **Settings → System → Take a tour**.

To verify a download, compare its SHA-256 with the entry for the same filename in `SHA256SUMS.txt`. In PowerShell, run `Get-FileHash -Algorithm SHA256 .\Cortana-Electron-Setup-VERSION.exe` with the version from the file. On Linux, put the manifest next to the download and run `sha256sum -c --ignore-missing SHA256SUMS.txt`. Look for `OK` next to your downloaded file.

## Features

**Talking to Cortana.** Type in the search box or click the microphone to speak. On Windows x64, Local speech is the default recognizer. It works offline and the microphone audio stays on your computer. English works out of the box. For Spanish, German, French, Dutch or Polish, choose that language in Settings, then select **Download speech model** under **Settings → Voice** (a one-time download of about 682 MB). Pick your microphone under **Settings → Voice**. For hands-free use, turn on **“Hey Cortana”**, say the wake phrase, then give your command when the listening window appears. Wake listening is off by default. If you switch to Windows online dictation, Microsoft may receive your speech.

**Spoken replies.** Cortana uses Microsoft Edge Neural voices by default. These need an internet connection because the reply text goes to the speech service. For an offline voice such as Microsoft Zira, choose **Windows (offline)** under **Spoken replies**. The voices you see depend on what Windows has installed. The **Speaker** setting lets you choose where you hear Cortana’s replies, chimes and alerts.

**Home.** Click a suggested question to try it. The example changes when you return to Home. To hide it, turn off **Show command suggestions on Home** in **Settings → Personalisation**.

**Search.** Type part of a name and choose **Folders** in the row above the search box. You can also narrow results to apps, settings, documents, photos, videos, music or the web. Click the selected icon again to clear the filter. Cortana checks Desktop, Documents, Downloads, Music, Pictures and Videos and a few levels inside them. The scan has a work limit, so large folders can have more matches. On Windows, optional Everything integration can search your wider index.

**Sidebar.** I’ve kept the dark Windows 10 sidebar as the default. Turn on **Use accent colour on the sidebar** in **Settings → Personalisation** for a tint that follows Cortana’s theme.

**Orb skin.** I kept Cortana’s ring as the default. Under **Settings → Personalisation → Orb skin**, you can switch to Miantuan, a little face that turns into a cloud while she thinks. Both skins use your theme colour and appear in Notebook and Collections too. Click Miantuan while she’s idle to see her wink, hop, flip or do a happy bounce.

**Notebook and My day.** The Notebook keeps your notes, tasks and named lists on this computer. You can add groceries by voice, have Cortana read the list back, then check things off in the Notebook. Open **My day** for today’s reminders, unfinished items and running timers together. In the Notebook, **Organizer** has shortcuts for adding tasks and reminders. **Manage Skills** takes you to the settings for voice, search, weather, custom actions, notifications and AI.

**Collections.** Choose the books icon on the left or open **Notebook → Collections**. Start with Books, Movies & TV, Recipes, Restaurants or Shopping, or give your collection a name of your own. Save a title with an optional note and link. Choose **Add reminder** on an item to set a time. You can edit or remove it there or in Reminders. Removing the item itself leaves its scheduled reminder in Reminders. Links open in your browser. Collections stay on this computer. Cortana doesn't read your browsing history or sync your collections.

**Reminders and timers.** Set a one-time reminder or schedule one to repeat daily, on weekdays or weekly. You can run several timers at once and name each one so it’s easy to cancel the right one. Saved reminders and timers survive restarts. Cortana needs to be running to alert you, including from the tray. If something comes due while she’s closed, you’ll get the alert when you reopen her. When a timer or reminder rings, dismiss it or snooze it. If you tend to miss the first chime, turn on **Keep alerts ringing** in Settings.

**Around the desktop.** Cortana can open apps, look up the time in another city, do arithmetic and check the weather, now or for tonight, tomorrow, the weekend or a day in the coming week. She can change the volume of your default playback device and ask the current player to pause, resume or skip a track if the player supports it. Record an **Assistant keyboard shortcut** in Settings to bring her up from another app. Enable **Shortcut starts listening** if you want to speak as soon as you press it.

**Startup and background operation.** Turn on **Start with Windows** in the installed app to launch quietly in the notification area when you sign in. The background preference controls what happens when you dismiss Cortana. Leave her running in the tray if you want reminders, timers and your shortcut to work with the window closed.

**Search and optional AI.** DuckDuckGo results appear inside Cortana. The browser search engine setting applies when you send a search to your browser. Built-in commands work without an AI account. If you want AI replies for other questions, connect an OpenAI-compatible provider in Settings or choose a local server such as Ollama or LM Studio. Questions handled by AI go to the provider you select. Search suggestions can send what you type to Google before you submit it. See the [privacy notes](PRIVACY.md) for details on speech, search, weather and other online features.

**Music.** Click the music note or ask “What song is playing?” to see the current player, song, artist and album art when shared by Windows media sessions or Linux MPRIS. Try “skip this song” or use the playback buttons. This reads the player on your computer. It can't identify a song playing across the room.

**Updates.** Cortana checks GitHub for stable releases shortly after launch and every six hours while running. A quiet notice above the search box shows the new version. Dismiss it to hide that version’s notice. You can still open **Settings → System** to check again, open the release page or copy its link into your browser. On Windows x64, **Download and install** downloads Setup from the project's GitHub release, checks its size and SHA-256 against the release metadata and opens the unsigned installer. You finish the installation in Setup. **Open update page** remains available and is the usual path on Linux.

**Languages.** Cortana speaks English, Spanish, German, French, Dutch and Polish. She follows your system language, or pick one under **Settings → Personalisation → Language**. Replies, messages, typed and spoken commands work in each language, and the Edge voice switches to one for that language unless you chose a voice yourself. Spoken commands outside English need the one-time speech model download in Voice settings. You can [contribute a translation](CONTRIBUTING.md#translations) through GitHub.

## Things to try

- “Create a shopping list”, then “add milk to my shopping list”.
- “Create a recipes collection”, then “save banana bread to my recipes collection”. Try “remind me about banana bread in my recipes collection tomorrow at 5 pm” in English and confirm the time.
- “Could you put fresh milk on my shopping list?”
- “Remind me to call Jo tomorrow at seven thirty PM.”
- “Timer for half an hour” or “set a timer for two minutes and thirty seconds”.
- “Turn the volume to seventy-five percent” or “skip to the next track”.
- “Remind me to stretch every Friday at 3 pm”. Review the reminder and save it.
- “Set a five minute timer named tea”. Later, ask “show timers”.
- “What time is it in Tokyo?”, “weather in Chicago” or “what’s the weather tomorrow?”
- Type `4+4` or ask “what is four plus four?”
- “Pause music” or “set volume to 30 percent”.
- “Air quality in Delhi”, or just “air quality” for your saved weather city.

## Known limitations and troubleshooting

- **Speaking a command** — Wait for “Listening...” and start speaking. When the words appear, select the arrow to send them immediately or wait for Cortana to finish listening. Press Esc to cancel.
- **Trouble hearing you?** Check the microphone selected in Voice settings. If Windows online dictation fails, try Local speech on x64 or type your request. For a bug report, use **Settings → Troubleshooting → Copy speech diagnostics**. The report omits transcripts and API keys.
- **Speaking in another language?** Local speech follows the app language. English is included; Spanish, German, French, Dutch and Polish need the one-time speech model download in Voice settings, and Dutch and Polish are recognized less accurately than the others. Say “Hey Cortana” or “Cortana” to wake her in any language. Windows recognition uses the Windows speech language instead, and its **Built-in commands** mode is English only. Typed commands work in every language without a download.
- **Bluetooth audio sounds different?** Wake listening keeps the microphone open, which can put a headset in hands-free mode. Switch wake off and use the microphone button or shortcut for individual requests. Some systems also have an unresolved speaker pop when listening starts.
- **Missing a spoken reply?** Check your sound output. If an Edge voice is unavailable, Cortana tries an installed system voice. On Windows, check your installed speech voices. On Linux, check for Speech Dispatcher and a local voice such as eSpeak NG.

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

The package checks cover Ubuntu 24.04 and 26.04, Debian 13, Fedora 45 and openSUSE Leap 16.0 routinely. The full release matrix also checks Arch Linux, openSUSE Tumbleweed, Debian 12, Ubuntu 26.10, AlmaLinux 9 and Linux Mint 22.3 (Cinnamon live userspace). These exercises use clean x64 Linux userspaces and a virtual X11 display. Separate Ubuntu probes cover normal AppImage FUSE startup and a headless Weston Wayland launch. See the [test scope](CONTRIBUTING.md#linux-development-builds-and-compatibility-checks) and the release notes for the results on the shipped packages.

### Install the DEB or RPM

On Ubuntu, Debian and Linux Mint, use the **amd64 `.deb`**. On Fedora, openSUSE and AlmaLinux, use the **x86_64 `.rpm`**. Arch Linux uses the AppImage. Run the command for your distribution from the download folder with the version from the filename.

```sh
sudo apt install ./cortana-electron_VERSION_amd64.deb
sudo dnf install ./cortana-electron-VERSION.x86_64.rpm
sudo zypper install ./cortana-electron-VERSION.x86_64.rpm
```

If Cortana is already open from an AppImage, use its tray menu to quit it. Open
**Cortana Electron** from the app menu. The installed app updates any existing
Cortana sign-in entry to point to the installed executable. In **Settings → System → Start at
sign-in**, you can choose whether Cortana runs in the background when you log in.
The packages install dependencies, a menu entry and an icon. The DEB also loads an AppArmor profile for the installed executable on supported Ubuntu systems. Remove the package with `sudo apt remove cortana-electron`, `sudo dnf remove cortana-electron` or `sudo zypper remove cortana-electron`, using the same manager you installed it with. Your settings and Notebook stay in your home directory.

### Run the portable AppImage

The x64 AppImage runs directly from its file. Use a native installer for a desktop menu entry and icon. Verify the download, then make it executable.

```sh
chmod +x Cortana-Electron-VERSION.AppImage
./Cortana-Electron-VERSION.AppImage
```

Replace `VERSION` with the version in the filename. The AppImage needs an
Electron-compatible desktop and a host policy that permits Chromium to use
unprivileged user namespaces. If FUSE mounting is unavailable, use
`APPIMAGE_EXTRACT_AND_RUN=1` before the launch command. To remove the AppImage, first turn off **Start at sign-in** if you enabled it, then quit Cortana and delete the AppImage file. Chromium's global sandbox
must stay enabled. Cortana's own local renderer currently runs with
`sandbox: false`, context isolation and a named preload bridge.

- **Speech recognition.** Local speech handles dictation and optional **Hey Cortana**.
  Microphone audio is processed on your computer. A recognized command can still
  use web services or the configured AI provider. Native capture requires glibc 2.34
  or newer and uses PulseAudio or PipeWire's PulseAudio compatibility, with ALSA
  as a fallback. Wake listening is off by default.
- **Spoken replies.** Edge voices send reply text to Microsoft's service. The offline
  system-voice option uses Speech Dispatcher and a locally installed voice such as
  eSpeak NG. Local voice playback uses the system default output. Windows Eva and
  Windows recognition are available in the Windows version. On an Ubuntu 26.10
  VM, Speech Dispatcher 0.12.1 played replies through PipeWire's PulseAudio
  compatibility server without reporting completion. Selecting Speech Dispatcher's
  native PipeWire backend (`AudioOutputMethod "pipewire"`) worked in an isolated
  test on that VM.
- **Desktop tools.** App launching uses GIO and detected desktop entries. Volume
  uses `pactl` from `pulseaudio-utils`, which the `.deb` installs. Media controls need
  `dbus-send` and an MPRIS player. Lock, power
  and sign-out use the available systemd services. To start at sign-in, put the
  AppImage in its permanent location before enabling the XDG autostart entry.
  Everything search and Windows accent following are Windows features.

Tray, sign-in, display scaling and audio behavior depend on your desktop and hardware. The automated checks use virtual audio and cover a limited set of display configurations. Microphones, Bluetooth, GPUs and other Wayland compositors need their own checks. The cross-platform icon fallback is a modified subset of Microsoft's MIT-licensed [Fluent UI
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

Thanks to [Bernd the Dev](https://github.com/berndthedev) for the language, voice and speech recognition work and [Zeni](https://github.com/zeniweni) for Now Playing, artwork and more ways to ask Cortana to skip a song.

Come say hi to BlueySoft in [DobiNet, our community Discord](https://discord.gg/PenwDkZNtb). For bugs and feature requests, please use [GitHub Issues](https://github.com/SoftBluey/Cortana-Electron/issues).

The project’s original source code is licensed under the [GNU General Public License v3.0](LICENSE). Third-party materials remain subject to their own licenses and intellectual property rights. The project’s license does not grant rights to Microsoft’s intellectual property. See the [third-party notices](THIRD-PARTY-NOTICES.md).

For intellectual property concerns, contact BlueySoft through the [DobiNet community](https://discord.gg/PenwDkZNtb) and ask for a private follow-up.
