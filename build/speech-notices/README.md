# Local speech components

- sherpa-onnx 2.0.4 is published under Apache-2.0. Each Zipformer distribution has its own model card declaring Apache-2.0. See the installed `resources/THIRD-PARTY-NOTICES.md` for the separate training-data terms. The cards and copies of the Apache license accompany the weights under `resources/speech-models/`.
- The Spanish, German, French, Dutch and Polish recognizer (NVIDIA Nemotron 3.5 ASR Streaming 0.6B) is not in the installer. It is downloaded only when the user asks for it in Voice settings and is stored with its model card and license in the user's cache folder. Its OpenMDW-1.1 license is in `OpenMDW-1.1-LICENSE.txt`.
- ONNX Runtime 1.28.2 uses MIT. See its license and third-party notices in this directory.
- CPAL 0.18.2 uses Apache-2.0. Neon 1.0.0 is available under MIT or Apache-2.0. Their license files are included here.
- node-cpal 1.0.0 declares ISC in its [package metadata](https://registry.npmjs.org/node-cpal/1.0.0). See the [upstream v1.0.0 source](https://github.com/saeta-eth/node-cpal/tree/v1.0.0). The package and source tag do not contain a separate copyright notice.

On Linux x64, the AppImage uses the platform's sherpa-onnx package and the
node-cpal ALSA and PulseAudio backends. Before publishing an AppImage, review
the pinned binaries and launcher for Linux-specific upstream notices, exact
corresponding source and redistribution obligations in the actual artifact.
