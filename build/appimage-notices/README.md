# AppImage runtime notices

These license texts come from the checksum-pinned Electron Builder
`appimage@1.2.1` bundle used by `scripts/package-app.cjs`. The bundle
identifies all seven components below in `LICENSES/MANIFEST.tsv` and
provides additional source information in `LICENSES/SOURCES.md`.

| Component in the x64 runtime | Source or build information |
| --- | --- |
| AppImage Type 2 runtime 20251108 | [Source and build scripts](https://github.com/AppImage/type2-runtime/tree/20251108) |
| libfuse 3.15.0 | [Source release](https://github.com/libfuse/libfuse/releases/tag/fuse-3.15.0) and [runtime patch](https://github.com/AppImage/type2-runtime/blob/20251108/patches/libfuse/mount.c.diff) |
| squashfuse 0.5.2 | [Source release](https://github.com/vasi/squashfuse/tree/0.5.2) |
| musl 1.2.5, zstd 1.5.6, zlib 1.3.1 and mimalloc 2.1.7 | [Alpine 3.21 packages](https://pkgs.alpinelinux.org/packages?branch=v3.21) and the runtime build scripts above |

The type2-runtime release identifies the x86-64 runtime with SHA-256
`2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d`.
The release downloads include a versioned AppImage runtime source and relinking
archive, with the exact libfuse source and patch. See the
[Cortana Electron releases](https://github.com/SoftBluey/Cortana-Electron/releases).
See the [tool bundle](https://github.com/electron-userland/electron-builder-binaries/releases/tag/appimage%401.2.1)
and [runtime release](https://github.com/AppImage/type2-runtime/releases/tag/20251108).
