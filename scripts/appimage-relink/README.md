# Rebuild and replace the Cortana Electron AppImage runtime

The x64 Cortana Electron AppImage starts with AppImage Type 2 runtime release
20251108, commit `dd6cebedcbddde9c82f89b011e8e1d40b6e43868`. The shipped ELF
statically links libfuse 3.15.0 with the upstream AppImage patch to
`lib/mount.c`. That patch selects the FUSE helper through `FUSERMOUNT_PROG`.
Its most recent commit was `f5636118` on November 24, 2024.

The original libfuse source, the complete runtime source including its upstream
build scripts and patch, and the squashfuse, zstd, zlib, mimalloc and musl
source archives are in `sources/`. The libfuse patch is also available at the
top level. Each input is listed in `SOURCES.sha256`. The relevant runtime
license texts are in `notices/`, including the [LGPL-2.1 text](notices/libfuse/LGPL2.txt).
You may modify the LGPL-covered parts for your own use and reverse-engineer the
combined runtime to debug those modifications under the terms of LGPL-2.1.
Cortana Electron's application source remains under GPL-3.0.

On an x86-64 Linux system with Docker and GNU coreutils, extract the companion
archive. Build the runtime with the original AppImage libfuse patch, or pass
your own patch in `patch -p1` format to apply on top of it.

```sh
bash relink.sh "$PWD/runtime-x86_64"
bash relink.sh "$PWD/runtime-modified-x86_64" "$PWD/my-libfuse-change.patch"
bash replace-runtime.sh ./Cortana-Electron-8.4.0.AppImage ./runtime-modified-x86_64 ./Cortana-Electron-modified.AppImage
./Cortana-Electron-modified.AppImage
```

The builder pulls a pinned Alpine x64 image and installs signed build tools.
It compiles from the bundled sources offline inside a disposable container.
The replacement script copies the unchanged SquashFS application payload to a
new file. Keep Chromium sandboxing enabled. On an AppArmor-restricted system,
the new path needs the same administrator-approved namespace policy as any other
AppImage. See [Ubuntu AppImage startup](https://github.com/SoftBluey/Cortana-Electron/blob/main/README.md#ubuntu-appimage-startup).

`verification.txt` ties the bundle to the validated AppImage digest and records
the modified-library relink test. `verified-toolchain.txt` records the package
versions used in that test. The original upstream runtime hash identifies the
shipped bytes. A user rebuild can have a different hash, including when its
compiler or Alpine patch revisions differ. The original AppImage and this
companion archive should be available together from the same release page.
