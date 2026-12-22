# Third-party notices for Cortana Electron 9.3.1

The project distributes its own application code under GNU GPL version 3. The installer puts the project license in `resources/LICENSE.txt`. BlueySoft's earlier MIT notice is preserved for copies of code originally distributed on those terms. Each third-party component retains its own terms. This notice grants no rights in Microsoft branding, artwork, sounds, voices or online services.

On Windows and Linux, look beside the executable for `LICENSE.electron.txt` and `LICENSES.chromium.html`. Look under `resources/` for this notice and the directories below. In the source tree the two notice directories are under `build/`. See the [GitHub releases page](https://github.com/SoftBluey/Cortana-Electron/releases) for release-specific downloads and source information. Keep the full texts, copyright lines, disclaimers and attribution notices when redistributing the applicable components.

## Desktop runtime and JavaScript packages

Electron 45.6.0 is MIT licensed, copyright Electron contributors and GitHub Inc. Its Chromium 156.0.8078.114 distribution includes separately licensed software such as Chromium, V8 and FFmpeg. Chromium pins the FFmpeg fork to `9db86ce5b5b454dfc96c435f9f0723012980c37f`, and Electron applies its own patch series. Preserve the version-matched Chromium credits and comply with the source and replacement obligations applicable to included LGPL components. [Electron license](https://github.com/electron/electron/blob/v45.6.0/LICENSE) · [Chromium dependency pins](https://github.com/chromium/chromium/blob/156.0.8078.114/DEPS) · [FFmpeg source](https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/9db86ce5b5b454dfc96c435f9f0723012980c37f) · [Electron's FFmpeg patches](https://github.com/electron/electron/tree/v45.6.0/patches/ffmpeg) · [FFmpeg licensing](https://ffmpeg.org/legal.html)

FFmpeg is a separate shared library (`ffmpeg.dll` on Windows and `libffmpeg.so`
on Linux). The release companion `Cortana-Electron-9.3.1-third-party-source.tar.gz`
provides the corresponding source, Electron's patches and build inputs, and
replacement instructions. You may modify FFmpeg for your own use and reverse
engineer the combined work to debug those modifications under the LGPL terms.
The companion's README describes how to rebuild and replace the library.
[LGPL-2.1](https://opensource.org/license/lgpl-2-1)

These versions are from the Windows x64 application payload and lockfile. The 25 upstream package license files accompany their packages inside `resources/app.asar`.

| Shipped packages | Declared license |
| --- | --- |
| @microsoft/dynwinrt 0.1.0-preview.24 (Leilei Zhang and Xiang Hong), gifuct-js 2.1.2, node-edge-tts 1.2.12 (SchneeHertz), ws 8.23.1 | MIT |
| city-timezones 1.3.4 (Kevin Roberts) | MIT in package metadata. See `third-party-licenses/city-timezones-MIT.txt`. The origin and separate rights in `data/cityMap.json` are unconfirmed. |
| agent-base 7.1.4, ansi-regex 5.0.1, ansi-styles 4.3.0, color-convert 2.0.1, color-name 1.1.4, debug 4.4.3, emoji-regex 8.0.0, escalade 3.2.0, https-proxy-agent 7.0.6, is-fullwidth-code-point 3.0.0, js-binary-schema-parser 2.0.3, ms 2.1.3, require-directory 2.1.1, string-width 4.2.3, strip-ansi 6.0.1, wrap-ansi 7.0.0, yargs 17.7.3 | MIT |
| cliui 8.0.1, get-caller-file 2.0.5, y18n 5.0.8, yargs-parser 21.1.1 | ISC |
| node-cpal 1.0.0 | ISC in upstream metadata. See `speech-notices/node-cpal-ISC.txt`. |
| sherpa-onnx-node 2.0.3, sherpa-onnx-win-x64 2.0.3 | Apache-2.0. Full text in `speech-models/zipformer-en-streaming/LICENSE.txt`. |

## Native speech and model files

- The sherpa-onnx native addon and C API ship with ONNX Runtime 1.28.2. Retain Microsoft's MIT license and the separately licensed component notices in `speech-notices/ONNX-Runtime-*`. Additional upstream notices for Kaldi-derived components, OpenFst, simple-sentencepiece, Kiss FFT, utf8proc, nlohmann/json and hclust-cpp are in `third-party-licenses/Sherpa-dependency-notices.txt`. [sherpa-onnx release source](https://github.com/k2-fsa/sherpa-onnx/tree/v2.0.3) · [ONNX Runtime notices](https://github.com/microsoft/onnxruntime/blob/v1.28.2/ThirdPartyNotices.txt)
- The Windows capture addon uses CPAL 0.18.2 (Apache-2.0) and Neon 1.0.0 (MIT or Apache-2.0). Preserve their texts in `speech-notices/` and the additional crate texts in `third-party-licenses/Rust-dependency-notices.txt`. The upstream package declares ISC without a separate holder notice. [node-cpal source and Cargo lock](https://github.com/saeta-eth/node-cpal/tree/v1.0.0)
- **English recognition.** The converted Zipformer encoder, decoder, joiner and token vocabulary come from csukuangfj's June 2023 model at revision `672fbf1b30579d6585301139bb363f42a0ad4a24`. Its card and the linked Zengwei checkpoint declare Apache-2.0. The source names LibriSpeech, distributed by OpenSLR under CC BY 4.0. Credit to Vassil Panayotov, Guoguo Chen, Daniel Povey and Sanjeev Khudanpur for LibriSpeech. The installer includes selected model files and their card. [Pinned model](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26/tree/672fbf1b30579d6585301139bb363f42a0ad4a24) · [Source checkpoint](https://huggingface.co/Zengwei/icefall-asr-librispeech-streaming-zipformer-2023-05-17) · [Corpus and attribution](https://www.openslr.org/12/)
- **English wake phrase.** The encoder, decoder, joiner and tokens come from the k2-fsa release archive `sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2`. The included pkufool card declares Apache License 2.0 and names GigaSpeech XL as training data. The app adds its own `keywords.txt`. SpeechColab's separate database access terms restrict use of the corpus to noncommercial research and education. Downstream weight rights under those terms remain an open question. Training audio from either corpus is outside the selected payload. [Model card](https://www.modelscope.cn/models/pkufool/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01) · [Release archive index](https://github.com/k2-fsa/sherpa-onnx/releases/tag/kws-models) · [Database terms](https://huggingface.co/datasets/speechcolab/gigaspeech/blob/main/README.md)
- **Spanish, German, French, Dutch and Polish recognition (downloaded on request, not in the installer).** NVIDIA's Nemotron 3.5 ASR Streaming 0.6B, as the sherpa-onnx int8 export with 560 ms chunks by csukuangfj2 at revision `ab43d895f5985b1bbab8b6eac8607fcdc05343f3`. NVIDIA's model card declares the OpenMDW License Agreement 1.1, which permits use and redistribution while requiring the agreement and notices of origin to be kept. The card names NVIDIA's proprietary Riva multilingual training set, NVIDIA Granary, Multilingual LibriSpeech, Mozilla Common Voice, FLEURS and VoxPopuli/Europarl-ASR as training data, with some labels generated by other ASR models. Under OpenMDW, clearing any separate rights of others remains the user's responsibility. When the user downloads it, the app stores the encoder, decoder, joiner, tokens, the export README, NVIDIA's model card (`MODEL_CARD.md`, revision `ea30d66debe3740a08b573244286791d423d6b3e`) and the OpenMDW-1.1 text as `LICENSE.txt` together in the user's cache folder. A copy of the agreement is also in `speech-notices/OpenMDW-1.1-LICENSE.txt`. [Pinned export](https://huggingface.co/csukuangfj2/sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11/tree/ab43d895f5985b1bbab8b6eac8607fcdc05343f3) · [NVIDIA model card](https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b/blob/ea30d66debe3740a08b573244286791d423d6b3e/README.md) · [OpenMDW-1.1](https://github.com/OpenMDW/openmdw/blob/b26b32b34ad2edcc29a7707abb68dcfb25a538c1/1.1/LICENSE.OpenMDW-1.1)
- Each bundled model directory contains its upstream README and an Apache-2.0 license text copied by the preparation script from sherpa-onnx v2.0.3. The cards identify the publishers' weight licenses. Preserve applicable upstream credits and identify modifications in redistributed derivatives. [Apache-2.0 §4](https://www.apache.org/licenses/LICENSE-2.0)

## Linux packages

The Linux x64 target uses `sherpa-onnx-linux-x64` and the ALSA and PulseAudio
backends from the locked `node-cpal` package. The generated AppImage uses Electron Builder's statically linked AppImage
runtime from the [pinned 1.2.1 tool bundle](https://github.com/electron-userland/electron-builder-binaries/releases/tag/appimage%401.2.1).
The AppImage uses the Type 2 runtime release 20251108 and statically links
libfuse 3.15.0 with AppImage's `mount.c` patch. The linked libfuse library is
covered by GNU LGPL 2.1. The full license and credits are in
`resources/appimage-notices/libfuse/`. You may modify the library and relink
the runtime for your own use, including reverse-engineering the combined
runtime to debug your modifications under LGPL-2.1. The release companion
`Cortana-Electron-9.3.1-AppImage-runtime-source-x64.tar.gz` includes the
corresponding libfuse source and patch, the work that links it in source form,
the remaining runtime source inputs and scripts to rebuild and replace it.
See the [runtime notices](build/appimage-notices/README.md) and
[relinking instructions](scripts/appimage-relink/README.md).
SquashFS tools are used to build the image. The shared Electron, model and
asset obligations above still apply.
The Debian package uses Electron Builder's FPM 1.17.0 tool bundle at build time
and includes its generated desktop entry and AppArmor profile. FPM and its Ruby
runtime are build tools. System dependencies are resolved by the package manager.
The Linux desktop icon is the unmodified 256-pixel image from the existing
`assets/icon.ico` file.

Both packages include a modified 29-glyph subset of Microsoft's Fluent UI System Icons,
remapped to Cortana's icon code points. The music symbol combines two notes and
the closed book is scaled for the Notebook button. The input font and glyph map are
at [revision 67e6dec](https://github.com/microsoft/fluentui-system-icons/tree/67e6dec1ee956af3ab4c746a2b3bb6a2e5520a44/fonts).
The [MIT notice](fonts/LICENSE-fluent-system-icons.txt) and the font ship together.
The [generation script](scripts/build-icon-font.py) records the remapping.

The Windows and Linux builds include Microsoft Windows 10 version 1607
resources in `Cortana-1607`. These include Segoe UI, Segoe MDL2 Assets,
Cortana MDL2 Assets, Cortana Search, Segoe UI Soundlines, the Explorer
tray ring, folder icon and music placeholder. The Fluent System Icons
license covers only the fallback subset described above. This notice
does not grant redistribution rights to the Windows resources.
[Microsoft font redistribution FAQ](https://learn.microsoft.com/en-us/typography/fonts/font-faq)

## Windows installer

Windows x64 Setup uses NSIS 3.12 from Electron Builder's `nsis@1.2.1` bundle. The NSIS distribution contains separately licensed compression modules and plug-ins. The NSIS terms ship as `third-party-licenses/NSIS-COPYING.txt`. StdUtils is by LoRd_MuldeR and carries LGPL-2.1-or-later with a clarification for verbatim library use through the NSIS plug-in interface. The included LGPL text is in `third-party-licenses/LGPL-2.1.txt`. [Pinned bundle](https://github.com/electron-userland/electron-builder-binaries/releases/tag/nsis%401.2.1) · [Bundle build script](https://github.com/electron-userland/electron-builder-binaries/blob/nsis%401.2.1/packages/nsis/build.sh) · [NSIS terms](https://nsis.sourceforge.io/License) · [StdUtils terms and clarification](https://nsis.sourceforge.io/StdUtils_plug-in)

The source companion includes NSIS 3.12, StdUtils 1.14 and nsis7z 19.00 with its
7-Zip source inputs, licenses and rebuild instructions. WinShell's upstream
page describes it as freeware. Redistribution grants for WinShell and
SpiderBanner remain unverified. [Bundle inputs](https://github.com/electron-userland/electron-builder-binaries/blob/nsis%401.2.1/packages/nsis/assets/nsis-windows.sh) · [WinShell](https://nsis.sourceforge.io/WinShell_plug-in) · [SpiderBanner](https://nsis.sourceforge.io/SpiderBanner_plug-in) · [nsis7z](https://nsis.sourceforge.io/Nsis7z_plug-in)

The open-source texts establish the stated grants and obligations for the identified components. Exact corresponding source, patches and build configuration for all native binaries and installer plug-ins still require verification.

## Artwork, voices and online services

Cortana, Microsoft, Windows, Bing and Edge are Microsoft brand names. The Windows package copies the project's `assets/` directory, including material traced to the original Cortana. Some illustrations depict third-party characters. Redistribution permission for this artwork, branding, icons and audio has not been established. The source history identifies extracted Windows 10 animations and a Windows document icon. The installer also carries themed artwork, chimes and other graphics whose individual authorship or grant may be unclear. The screenshot in the project README depicts the interface. [Microsoft brand guidelines](https://www.microsoft.com/en-us/legal/intellectualproperty/trademarks) · [Copyright permissions](https://www.microsoft.com/en-us/legal/intellectualproperty/copyright/permissions)

The Windows package includes Microsoft Eva Mobile en-US model data and 870 recordings decoded from its Windows 10 version 1607 VoiceAssistant bank. The app uses the built-in Windows speech engine with a process-local voice token. Other offline Windows voices come from the system. Online spoken replies send text to a Microsoft consumer service. The open-source client license covers the client code. Authorization for third-party use of the service remains unverified. Rights to use that service or redistribute Microsoft voice files require their own basis. [Microsoft Services Agreement](https://www.microsoft.com/en-us/servicesagreement)

Weather data is provided by Open-Meteo under CC BY 4.0. Air quality readings come from Open-Meteo's Air Quality API, which is based on Copernicus Atmosphere Monitoring Service (CAMS) forecasts, including the CAMS European air quality ENSEMBLE data. Wikipedia extracts come from their respective articles and contributors, subject to the applicable article license and attribution terms. [Open-Meteo terms](https://open-meteo.com/en/terms) · [Open-Meteo data attribution](https://open-meteo.com/en/licence) · [Open-Meteo Air Quality API and CAMS citation](https://open-meteo.com/en/docs/air-quality-api) · [Wikimedia terms of use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use)
