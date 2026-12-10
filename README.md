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

## Community and license

Come say hi to BlueySoft in [DobiNet, our community Discord](https://discord.gg/PenwDkZNtb). For bugs and feature requests, please use [GitHub Issues](https://github.com/SoftBluey/Cortana-Electron/issues).

The project’s original source code is licensed under the [GNU General Public License v3.0](LICENSE). Third-party materials remain subject to their own licenses and intellectual property rights. The project’s license does not grant rights to Microsoft’s intellectual property. See the [third-party notices](THIRD-PARTY-NOTICES.md).

For intellectual property concerns, contact BlueySoft through the [DobiNet community](https://discord.gg/PenwDkZNtb) and ask for a private follow-up.
