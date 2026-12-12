# FFmpeg and Windows Setup source materials

This companion covers the FFmpeg shared libraries in Electron 45.6.0 and the
open-source Windows installer components described below. Cortana Electron's
application source and the AppImage runtime companion are separate downloads.
Check these files with `sha256sum --strict -c SOURCES.sha256`. `sources.tsv`
identifies the original upstream downloads and their SHA-256 digests.

## FFmpeg

The Windows package uses `ffmpeg.dll`. The Linux packages use `libffmpeg.so`.
They come from Electron 45.6.0, commit
`9625a12dad58798ec40064167d6c9cd2d64e7e43`, with Chromium 156.0.8078.114.
The FFmpeg source archive is Chromium's fork at
`9db86ce5b5b454dfc96c435f9f0723012980c37f` with its GN build files and license
texts. Electron's source archive supplies its `DEPS`, patch series under
`patches/ffmpeg/`, configuration under `build/args/` and build instructions under
`docs/development/`. The shipped builds use shared FFmpeg with Chrome branding
and proprietary codecs enabled. [Electron source](https://github.com/electron/electron/tree/v45.6.0) · [Chromium DEPS](https://github.com/chromium/chromium/blob/156.0.8078.114/DEPS) · [FFmpeg license information](https://ffmpeg.org/legal.html)

To rebuild on Windows or Linux x64, follow the platform prerequisites and
manual Electron checkout instructions in the bundled `build-instructions-gn.md`.
From a fresh checkout root, resolve the exact Electron revision before the
build hooks apply Electron's patches.

```sh
gclient config --name src/electron --unmanaged https://github.com/electron/electron
gclient sync --with_branch_heads --with_tags --revision src/electron@9625a12dad58798ec40064167d6c9cd2d64e7e43
cd src
gn args out/Release
```

Set these arguments in the editor and save the file.

```gn
import("//electron/build/args/release.gn")
target_cpu = "x64"
```

Build the `third_party/ffmpeg:ffmpeg` target with
`ninja -C out/Release third_party/ffmpeg:ffmpeg`. The published release also
offers `ffmpeg-v45.6.0-win32-x64.zip` and `ffmpeg-v45.6.0-linux-x64.zip` as
alternate shared libraries built with `build/args/ffmpeg.gn`. These alternate
libraries use different codec settings. [Electron v45.6.0 downloads](https://github.com/electron/electron/releases/tag/v45.6.0)

With Cortana closed, work on a disposable copy of the package. Replace
`ffmpeg.dll` beside `Cortana Electron.exe` on Windows or `libffmpeg.so` beside
`cortana-electron` on Linux with the corresponding x64 shared library. For an
AppImage, run `--appimage-extract`, replace `squashfs-root/libffmpeg.so`, and
launch `squashfs-root/AppRun` on a system that allows Chromium's sandbox for
that location. Keep the application sandbox requirements in effect.
LGPL rights include modifying FFmpeg for personal use and reverse engineering
the combined work to debug those modifications. [LGPL-2.1 §6](https://opensource.org/license/lgpl-2-1)

## Windows Setup

- **NSIS 3.12.** The source archive includes the compiler, System and nsExec
  plug-in sources, compression sources and build instructions in `INSTALL`.
  The pinned Electron Builder bundle uses the Unicode NSIS build with
  `NSIS_MAX_STRLEN=8192`. `nsis-windows.sh` records the official inputs and
  plug-in pins. The Cortana source archive supplies the installer hook,
  configuration and `npm ci` lockfile for Electron Builder 26.18.0. [Pinned NSIS bundle and recipe](https://github.com/electron-userland/electron-builder-binaries/tree/427d76149394b945fa4e370b3ba42a0276a76879/packages/nsis)
- **StdUtils 1.14.** `StdUtils.2018-10-27.Sources.tar` is the exact upstream
  source archive from the pinned plug-in release. It includes the Visual Studio
  solution and the author's LGPL-2.1-or-later clarification for an unmodified
  plug-in called through the standard NSIS interface. [StdUtils release](https://github.com/lordmulder/stdutils/releases/tag/1.14)
- **nsis7z 19.00.** Overlay `sources/nsis7z-19.00/CPP` on the extracted
  `sources/7z1900-src.7z` tree. Build the Win32 Unicode release from
  `CPP/7zip/Bundles/Nsis7z/Nsis7z.sln`. The plug-in distribution describes its
  LGPL terms in `DOC/nsis7z.txt`. The 7-Zip inputs and plug-in also carry
  their upstream license notices. The Setup's x64 application payload uses
  an x86 Unicode NSIS stub and plug-ins. [nsis7z release](https://nsis.sourceforge.io/Nsis7z_plug-in) · [7-Zip source archive](https://www.7-zip.org/a/7z1900-src.7z)

To test a rebuilt plug-in, copy the pinned bundle's Windows `Plugins` directory
into a disposable build directory and replace the corresponding DLL under
`Plugins/x86-unicode`. Point `ELECTRON_BUILDER_NSIS_RESOURCES_DIR` at the parent
of `Plugins`, then run `npm run dist` from the matching Cortana source checkout.
Electron Builder uses that plug-in directory for the rebuilt Setup. Test it
in a disposable Windows x64 environment.

The Setup also contains SpiderBanner and WinShell. Their redistribution terms
are recorded as unverified in the project notices. This companion covers the
identified open-source materials above.
