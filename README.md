# Electron Cortana, or... Cortana Electron!
Cortana Electron is an independent, community-developed desktop assistant for Windows and Linux, inspired by Microsoft's original Cortana.

This project is not affiliated with, endorsed by, or sponsored by Microsoft.

[Website](https://cortana.blueysoft.com) · [Download Cortana Electron](https://github.com/SoftBluey/Cortana-Electron/releases/latest) · [Privacy Policy](https://cortana.blueysoft.com/privacy)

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

[Download the latest release](https://github.com/SoftBluey/Cortana-Electron/releases/latest) for your computer.

- **Windows 10 or 11** — Run the **Setup .exe**, then open **Cortana Electron** from the Start menu. The installer is unsigned, so Windows may ask you to confirm before it opens.
- **Linux** — Choose the [DEB, RPM or AppImage](#cortana-on-linux) for your distribution.

The downloads are for 64-bit Intel and AMD computers (x64). There’s no 32-bit or ARM64 build.

Once you’ve opened Cortana, try asking her “What can you do?” You can type it or click the microphone and ask her yourself. English speech works straight away. You don’t need an AI account.

The welcome tour lets you pick a voice, try a command and tell Cortana what to call you. You can skip it and come back later under **Settings → System → Take a tour**.

<details>
<summary>How do I check my download?</summary>

To verify a download, compare its SHA-256 with the entry for the same filename in `SHA256SUMS.txt`. In PowerShell, run `Get-FileHash -Algorithm SHA256 .\Cortana-Electron-Setup-VERSION.exe` with the version from the file. On Linux, put the manifest next to the download and run `sha256sum -c --ignore-missing SHA256SUMS.txt`. Look for `OK` next to your downloaded file.

</details>

## Features

### Talking to Cortana

**Languages.** Cortana speaks English, Spanish, German, French, Dutch and Polish. She’ll use your computer’s language unless you pick another one in **Settings → Personalisation → Language**. You can type in any of them straight away. To speak to her in a language other than English, go to **Settings → Voice → Download speech model**. It’s a one-time download of about 682 MB.

**Listening.** Choose your microphone in **Settings → Voice**. Local speech works offline and keeps the audio on your computer. If you’d like to talk to Cortana hands-free, turn on **Hey Cortana**. Say her name and wait for the little listening window before you ask your question. Wake listening is off by default. If you choose Windows online dictation, Microsoft may receive your speech.

**Spoken replies.** On Windows, Cortana defaults to **Windows (offline)** with **Microsoft Eva Mobile** so spoken replies work offline out of the box (falling back to installed Windows voices like Zira if Eva isn’t present or outside English). You can switch to **Edge (online)** under **Spoken replies** (the default on Linux) if you prefer Microsoft’s Edge neural voices, which send reply text to Microsoft. You can also pick a **Speaker** for replies, chimes and alerts.

**Eva on Windows.** With English selected, Eva is selected by default on Windows and **Settings → Voice → Preview Eva** lets you test her voice at any time. Leave **Speech Pitch** at **1** to hear her original recordings mixed with newly spoken details. Try “What time is it?” or “Set a reminder”. Other pitches use regular Eva synthesis. The Windows build includes the English voice and recordings, so you don’t need a separate Eva installer.

### Make her your own

**Listening animation.** Miss the little string of letters that used to shuffle as you spoke? Turn on **Show letters while listening** in **Settings → Personalisation**. The sound lines are still the default. Neither animation changes the words Cortana hears.

**Home.** Click a suggested question to try it, or choose **See all tips** to browse the other examples. The suggestion changes when you return to Home. To hide the examples, turn off **Show command suggestions on Home** in **Settings → Personalisation**. Choose **Apps**, **Documents** or **Web** to narrow your search before typing. Click the same button again or press Esc to clear the filter.

**Greetings.** Under **Settings → Personalisation → Idle Greeting**, **Standard** mixes different greetings throughout the day and sometimes uses the name you saved in the Notebook. Choose **Specific** for a favourite greeting or **Custom** to write your own.

**Search.** Try typing part of an app’s name. You’ll see its icon when Cortana can find it. The row above the search box lets you narrow results to apps, settings, documents, folders, photos, videos, music or the web. Cortana looks a few folders deep in Desktop, Documents, Downloads, Music, Pictures and Videos. She may miss files in very large folders. On Windows, you can also connect Everything to search its index.

You can still select text in answers, web result snippets and text fields. Dragging across buttons, labels and other controls won't highlight them.

**Sidebar.** I’ve kept the dark Windows 10 sidebar as the default. Turn on **Use accent colour on the sidebar** in **Settings → Personalisation** for a tint that follows Cortana’s theme.

**Orb skin.** I kept Cortana’s ring as the default. Under **Settings → Personalisation → Orb skin**, you can switch to Miantuan, a little face that turns into a cloud while she thinks and puts on headphones when you ask what’s playing. Both skins use your theme colour and appear in Notebook and Collections too. Click Miantuan while she’s idle to see her wink, hop, flip or do a happy bounce.

### Keeping track of things

**Notebook and My day.** The Notebook keeps your notes, tasks and named lists on this computer. You can add groceries by voice, have Cortana read the list back, then check things off in the Notebook. Open **My day** for today’s reminders, unfinished items and running timers together. In the Notebook, **Organizer** has shortcuts for adding tasks and reminders. **Manage Skills** takes you to the settings for voice, search, weather, custom actions, notifications and AI.

**Collections.** Choose the books icon on the left or open **Notebook → Collections**. Start with Books, Movies & TV, Recipes, Restaurants or Shopping, or give your collection a name of your own. Save a title with an optional note and link. Choose **Add reminder** on an item to set a time. You can edit or remove it there or in Reminders. Removing the item itself leaves its scheduled reminder in Reminders. Links open in your browser. Collections stay on this computer. Cortana doesn't read your browsing history or sync your collections.

**Reminders and timers.** Open **Notebook → Reminders** to see what's coming up, with the next reminder first. Choose **Add reminder** at the bottom to set a one-time reminder or schedule one to repeat daily, on weekdays or weekly. You can run several timers at once and name each one so it’s easy to cancel the right one. Saved reminders and timers survive restarts. Cortana needs to be running to alert you, including from the tray. If something comes due while she’s closed, you’ll get the alert when you reopen her. When a timer or reminder rings, dismiss it or snooze it. If you tend to miss the first chime, turn on **Keep alerts ringing** in Settings.

**Windows Clock.** On Windows 11 with English Clock and notifications, “set an alarm for 7 am” and “set a five minute timer named Tea” create them in Windows Clock in the background. When the banner appears, say “stop timer” or “dismiss the alarm”. You don’t need the timer name. “Which timer is ringing?” and “show timers” read the names on live timer banners. If several timers are ringing, try “stop the Tea timer” or “stop timer two” for Timer (2). Cortana handles her own ringing timer first. Turn off **Use Windows Clock for alarms and timers** in **Settings → Notifications** to use Cortana's built-in alarms and timers by default instead.

**Finished Clock timers.** Cortana adds a short identifier such as [Cortana a3b45c67] to timer names in Clock and leaves it out when speaking. When she dismisses a timer she created in this session, she tries to remove just that card. Clock must still be open and the name, duration and reset state must match. A timer you restart, rename or dismiss yourself can remain in Clock.

**Keeping items in Cortana.** End the request with “in Cortana” to use Cortana’s own timers and reminders. This also happens automatically if Clock isn’t installed, for timers of 24 hours or more, and for alarms that require a specific later date or sub-minute precision. While a Clock timer is counting down, manage it in Clock. Cortana can list and cancel her own running timers. If a save can’t be confirmed, check Clock before retrying to avoid duplicates.

### Around the desktop

**Music.** Click the music note or ask “What song is playing?” Cortana shows you the song, artist and album art if your player shares them. Try “skip this song” or use the playback buttons. She can tell you what’s playing on your computer, but she can’t identify a song playing across the room.

**Shortcuts.** Record an **Assistant keyboard shortcut** in Settings to bring Cortana up from another app. Turn on **Shortcut starts listening** to speak as soon as you press it.

**Bluetooth headsets.** Try the assistant button on your headset. If nothing happens, open **Settings → Voice** and choose a fallback button. That button takes over the usual media action until you turn it off. On Linux you can also assign `cortana-electron --listen` to a desktop shortcut. If you lose sound when the microphone turns on, try **Settings → Voice → Speaker while listening**.

**Keeping Cortana running.** Turn on **Start with Windows** in the installed app to have her ready when you sign in. Leave her running in the tray if you want reminders, timers and your shortcut to work with the window closed.

**Search and optional AI.** DuckDuckGo results appear inside Cortana. The browser search engine setting applies when you send a search to your browser. Built-in commands work without an AI account. If you want AI replies for other questions, connect an OpenAI-compatible provider in Settings or choose a local server such as Ollama or LM Studio. Questions handled by AI go to the provider you select. Search suggestions can send what you type to Google before you submit it. See the [privacy notes](PRIVACY.md) for details on speech, search, weather and other online features.

**Updates.** When a new version is available, you’ll see it above the search box. If you dismiss the notice, you can still find it under **Settings → System**. On Windows, choose **Download and install** to have Cortana download and verify the installer from GitHub. You finish the update in Setup. You can also choose **Open update page** to get the download yourself. On Linux, updates open the release page.

Want to help Cortana speak another language? [Here’s how to contribute a translation.](CONTRIBUTING.md#translations)

## Things to try

- “Create a shopping list”, then “add milk to my shopping list”.
- “Create a recipes collection”, then “save banana bread to my recipes collection”. Try “remind me about banana bread in my recipes collection tomorrow at 5 pm” in English and confirm the time.
- “Remind me to call Jo tomorrow at seven thirty PM.”
- “Timer for half an hour” or “set a timer for two minutes and thirty seconds”.
- “Turn the volume to seventy-five percent” or “skip to the next track”.
- “Remind me to stretch every Friday at 3 pm”. Review the reminder and save it.
- “Set a five minute timer named tea”. When it rings, say “stop timer”.
- “What time is it in Tokyo?”, “weather in Chicago” or “what’s the weather tomorrow?”
- Type `4+4` or ask “what is four plus four?”
- “Air quality in Delhi”, or just “air quality” for your saved weather city.

## Known limitations and troubleshooting

- **Speaking a command** — Wait for “Listening...” and start speaking. When the words appear, select the arrow to send them immediately or wait for Cortana to finish listening. Press Esc to cancel.
- **Trouble hearing you?** Check the microphone selected in Voice settings. If Windows online dictation fails, try Local speech on x64 or type your request. For a bug report, use **Settings → Troubleshooting → Copy speech diagnostics**. The report omits transcripts and API keys.
- **Speaking in another language?** Local speech follows the app language. English is included; Spanish, German, French, Dutch and Polish need the one-time speech model download in Voice settings, and Dutch and Polish are recognized less accurately than the others. Say “Hey Cortana” or “Cortana” to wake her in any language. Windows recognition uses the Windows speech language instead, and its **Built-in commands** mode is English only. Typed commands work in every language without a download.
- **Bluetooth audio sounds different?** A headset can switch to hands-free audio when its microphone opens. Cortana may keep it in that mode through her reply to avoid cutting off the sound. For stereo playback, try a separate microphone and turn off wake listening. Some systems still make a pop when listening starts.
- **Headset button still not working?** Some systems keep button presses for themselves. The optional **Direct Bluetooth RFCOMM listener** is for a separate microphone. It needs Handsfree Telephony disabled for that headset on Windows, or Python 3 and a free BlueZ hands-free profile on Linux. Leave it off if you need the headset microphone. In **Settings → Voice**, the Windows shortcut opens Devices and Printers. On Linux, **Set up** changes Bluetooth audio roles for your account and restarts WirePlumber, which can disconnect headphones. **Undo setup** removes Cortana’s configuration and checks whether stereo playback returned. Reconnect your headphones if needed.
- **Missing a spoken reply?** Check your sound output. If an Edge voice is unavailable, Cortana tries an installed system voice. On Windows, check your installed speech voices. On Linux, check for Speech Dispatcher and a local voice such as eSpeak NG.

## Built with

The interface uses HTML, CSS and vanilla JavaScript inside [Electron](https://www.electronjs.org/). Local recognition uses [sherpa-onnx-node](https://www.npmjs.com/package/sherpa-onnx-node), with [node-cpal](https://www.npmjs.com/package/node-cpal) for microphone input. [dynwinrt](https://www.npmjs.com/package/@microsoft/dynwinrt) connects to Windows recognition and media controls, and [node-edge-tts](https://www.npmjs.com/package/node-edge-tts) supplies the online voices.

## Build it yourself

On Windows, install [Node.js](https://nodejs.org/) **22.12 or newer** and Git, then run these commands in a terminal.

```sh
git clone https://github.com/SoftBluey/Cortana-Electron
cd Cortana-Electron
npm ci
npm start
```

The first source run needs internet access to restore the Windows bindings and download about 88 MiB for the English speech models. Model preparation uses the Windows `tar.exe` command. To build the Windows installer, run `npm run dist` from the repository root. You’ll find the Setup executable in `dist/`.

See the [contributor guide](CONTRIBUTING.md) for development checks and speech troubleshooting, or the [roadmap](ROADMAP.md) for research and planned work.

## Cortana on Linux

You can use the same commands, Notebook, reminders, timers, search and optional AI on Linux. For the classic corner window and global shortcut, use X11 or a Wayland desktop with XWayland. Cortana normally selects XWayland when it’s available. On native Wayland, use the movable window.

See [Linux verification](CONTRIBUTING.md#linux-development-builds-and-compatibility-checks) for the distributions we check and the [release notes](https://github.com/SoftBluey/Cortana-Electron/releases) for each version.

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

Replace `VERSION` with the version in the filename. If FUSE is unavailable, put `APPIMAGE_EXTRACT_AND_RUN=1` before the launch command. If Ubuntu blocks startup, see [Ubuntu AppImage startup](#ubuntu-appimage-startup). Keep Chromium’s sandbox enabled.

Move the AppImage somewhere you’ll keep it before turning on **Start at sign-in**. To remove it, turn that setting off, quit Cortana and delete the file.

### Sound and desktop controls on Linux

- **Microphone.** Local speech and “Hey Cortana” use PulseAudio or PipeWire’s PulseAudio support, with ALSA as a fallback. You’ll need glibc 2.34 or newer.
- **Offline replies.** Install Speech Dispatcher and a voice such as eSpeak NG. Replies use your default speaker. If Speech Dispatcher keeps waiting after a reply on Ubuntu 26.10, try its native PipeWire setting (`AudioOutputMethod "pipewire"`).
- **Desktop controls.** Cortana opens apps with GIO. Volume needs `pactl` from `pulseaudio-utils`. Music controls need `dbus-send` and a player that supports MPRIS. Lock, power and sign-out depend on the systemd services on your desktop. Everything search, Windows accent colours, Eva and Windows speech recognition are Windows features.

Tray behaviour, sign-in, display scaling, Bluetooth and microphone support can vary by desktop and hardware.

The cross-platform icon fallback is a modified subset of Microsoft's MIT-licensed [Fluent UI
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

Thanks to [Bernd the Dev](https://github.com/berndthedev) for the translations, commands, voices and speech recognition in five more languages. [Zeni](https://github.com/zeniweni) built the [Windows Clock integration](https://github.com/SoftBluey/Cortana-Electron/pull/69), including alarm and timer creation and dismissal, and [reorganized Settings](https://github.com/SoftBluey/Cortana-Electron/pull/70). Thank you, Zeni, for those contributions and for Now Playing, artwork, more ways to skip a song, Bluetooth headset support, [headset setup and stereo recovery](https://github.com/SoftBluey/Cortana-Electron/pull/78) and the Linux window placement fix.

Come say hi to BlueySoft in [DobiNet, our community Discord](https://discord.gg/PenwDkZNtb). For bugs and feature requests, please use [GitHub Issues](https://github.com/SoftBluey/Cortana-Electron/issues).

The project’s original source code is licensed under the [GNU General Public License v3.0](LICENSE). Third-party materials remain subject to their own licenses and intellectual property rights. The project’s license does not grant rights to Microsoft’s intellectual property. See the [third-party notices](THIRD-PARTY-NOTICES.md).

For intellectual property concerns, contact BlueySoft through the [DobiNet community](https://discord.gg/PenwDkZNtb) and ask for a private follow-up.
