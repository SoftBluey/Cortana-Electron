# Privacy in Cortana Electron

Cortana keeps your Notebook and settings on your PC. Some features send information to online services. Your speech engine, voice and other settings determine which services are used.

## Speech and spoken replies

- **Local speech** is the default recognizer on Windows x64 and the recognizer on Linux x64. It processes microphone audio on your PC. English uses a model included with the app. Spanish, German, French, Dutch and Polish use a separate speech model (about 682 MB) that Cortana downloads only when you choose **Download speech model** in **Settings → Voice**. The model files and NVIDIA's model card come from Hugging Face (huggingface.co and its download servers) and the license text from GitHub (raw.githubusercontent.com). These services receive ordinary download requests, including your IP address, but no audio, text or settings. The files are checked against pinned checksums and kept in your user cache folder (`%LOCALAPPDATA%\Cortana Electron\speech-models` on Windows, `~/.cache/cortana-electron/speech-models` on Linux). After that, recognition works offline. Delete that folder to remove the model. Turn on **Hey Cortana** to listen for the wake phrase in the background. Wake listening is off by default. A recognized command can still trigger a search, AI request or another online feature.
- **Windows online dictation** uses Microsoft's online speech recognition and can send audio to Microsoft. It depends on your Windows microphone permissions and **Online speech recognition** setting. In **Settings → Voice**, choose Local speech or use the limited **Built-in commands (offline)** mode in Windows recognition. Turn off wake listening or type your commands to control when the app uses the microphone.
- **Edge (online)** is the default for spoken replies. Microsoft receives the text to synthesize, along with the voice and speech options. Reading a list or reminder aloud can send its text too. The app uses temporary audio files for playback. Choose **Windows (offline)** under **Spoken replies** to use an installed voice on Windows, or **System (offline)** on Linux for a local Speech Dispatcher voice. On Windows, the Eva download button opens a OneDrive link in your browser.

## Online features

| Feature | What the app sends |
| --- | --- |
| Optional AI | When enabled, the app sends the query, configured system instructions and model name to the selected endpoint. When the app language is not English, the instructions also ask for replies in that language. If you supplied an API key, it goes in the authorization header. AI is off by default. You can turn it off again or select a local server such as Ollama or LM Studio. |
| Search | Google can receive unfinished text for search suggestions, independently of the browser search engine. Embedded results send your query to DuckDuckGo. Browser searches send it to the engine you selected. When the app language is not English, Google suggestions, DuckDuckGo results and Bing, Google and DuckDuckGo browser searches also receive the language code. |
| Weather and air quality | Open-Meteo receives the city you ask about or the city saved in your profile, followed by the resolved coordinates and, for weather, your unit choices. When the app language is not English, the city lookup also sends the language code. Time lookups for cities use local data. |
| Wikipedia and file search | Wikipedia in the app language receives the article query and the title used for the extract lookup. The optional Everything integration sends file search queries to the Everything service on localhost. |
| Updates and external links | The app checks GitHub for the latest stable release shortly after launch, every six hours while running, after a missed check on resume and when you check manually. Failed checks retry with increasing delays. Dismissing an update stores the version locally. You can open the release page in your browser or copy its URL to the clipboard. Opening external links also connects your browser to those sites. |

Each online service handles the information it receives under its own terms and privacy policy.

## What stays on your PC

Electron's app data folder stores your preferences, custom actions, Notebook profile, notes, tasks, lists, collections, reminders and timers in local JSON files. A saved AI key is stored in the settings JSON. Settings backups may contain the key too. Keep those files private. Calendar export writes a temporary local calendar file for your calendar app. Cortana tries to remove it on the next launch. Interface translations load locally from the app. Cortana does not contact a translation website.

Speech diagnostics are logged locally. **Settings → Troubleshooting → Copy speech diagnostics** copies recent events and environment details to your clipboard for you to review and share. The report can include the Windows build, runtime versions, audio device details, microphone permissions, file paths, speech stages and error details. The report is designed to omit recognized speech and API keys. Review it for personal details before posting, especially paths and device names.
