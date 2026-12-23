#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
  printf 'Usage: bash scripts/prepare-release-sources.sh OUTPUT_DIRECTORY DOWNLOAD_CACHE\n' >&2
  exit 2
fi
mkdir -p -- "$1" "$2"
out=$(cd -- "$1" && pwd -P)
cache=$(cd -- "$2" && pwd -P)
cd -- "$(dirname -- "$0")/.."
node -e '
  const app = require("./package.json");
  const lock = require("./package-lock.json");
  if (app.devDependencies.electron !== "45.8.2" || app.build.toolsets.nsis !== "1.2.1" ||
      lock.packages["node_modules/app-builder-lib"].version !== "26.18.0") {
    throw new Error("Update the release source pins and instructions for the changed toolchain.");
  }
'
version=$(node -p 'require("./package.json").version')
name=Cortana-Electron-$version-third-party-source
work=$(mktemp -d "$out/.sources-XXXXXXXX")
trap 'if [[ ${work:?} == "$out"/.sources-* ]]; then rm -rf -- "$work"; fi' EXIT
bundle=$work/$name
mkdir -p "$bundle/sources"

ffmpeg_archive=chromium-ffmpeg-9db86ce5.tar.gz
# Gitiles re-gzips +archive downloads non-deterministically; if the raw tarball
# digest differs, verify the extracted content tree of all 11,114 files instead.
ffmpeg_tree_hash=d5695af43bb6bd20558ff8f99e77e3e257314d648019fd63be12d8daef43feef

verify_source() {
  local expected=$1 filename=$2 target=$3
  if printf '%s  %s\n' "$expected" "$target" | sha256sum --strict -c - >/dev/null 2>&1; then
    printf '%s: OK\n' "$target"
    return 0
  fi
  if [[ $filename == "$ffmpeg_archive" ]]; then
    node -e '
      const fs = require("node:fs");
      const path = require("node:path");
      const crypto = require("node:crypto");
      const os = require("node:os");
      const { execFileSync } = require("node:child_process");
      const [tarPath, expectedTree] = process.argv.slice(1);
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cortana-ffmpeg-verify-"));
      try {
        execFileSync("tar", ["-xzf", tarPath, "-C", tmp]);
        const files = [];
        const walk = dir => {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.isFile()) files.push(full);
          }
        };
        walk(tmp);
        const lines = files.map(file => {
          const digest = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
          return digest + "  " + path.relative(tmp, file).replace(/\\/g, "/");
        }).sort();
        const actualTree = crypto.createHash("sha256").update(lines.join("\n") + "\n").digest("hex");
        if (actualTree !== expectedTree) {
          throw new Error(`FFmpeg tree hash mismatch: expected ${expectedTree}, got ${actualTree}`);
        }
        console.log(`${tarPath}: OK (verified extracted tree of ${files.length} files)`);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    ' "$target" "$ffmpeg_tree_hash"
    return 0
  fi
  printf '%s  %s\n' "$expected" "$target" | sha256sum --strict -c -
}

while IFS=$'\t' read -r hash filename url; do
  if [[ ! -f $cache/$filename ]]; then
    curl -fLsS --retry 3 --max-time 120 "${url%$'\r'}" -o "$work/$filename"
    verify_source "$hash" "$filename" "$work/$filename"
    cp -- "$work/$filename" "$cache/$filename"
  else
    verify_source "$hash" "$filename" "$cache/$filename"
  fi
done < scripts/release-sources/sources.tsv

cp scripts/release-sources/{README.md,sources.tsv} "$bundle/"
cp build/third-party-licenses/{NSIS-COPYING.txt,LGPL-2.1.txt} "$bundle/"
cp "$cache"/{chromium-ffmpeg-9db86ce5.tar.gz,electron-45.8.2-source.tar.gz,nsis-3.12-source.tar.gz,nsis-windows.sh,7z1900-src.7z} "$bundle/sources/"

# Copy the corresponding plug-in sources without the loose distribution DLLs.
7z x -y "-o$work/stdutils" "$cache/StdUtils.2018-10-27.zip" 'Contrib/StdUtils/StdUtils.2018-10-27.Sources.tar' >/dev/null
mv -- "$work/stdutils/Contrib/StdUtils/StdUtils.2018-10-27.Sources.tar" "$bundle/sources/"
7z x -y "-o$work/nsis7z" "$cache/Nsis7z_19.00.7z" 'Contrib/nsis7z/*' >/dev/null
mv -- "$work/nsis7z/Contrib/nsis7z" "$bundle/sources/nsis7z-19.00"
(cd "$bundle" && find sources -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum -b > SOURCES.sha256)

LC_ALL=C tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
  --mode='u+rwX,go+rX,go-w' -C "$work" -czf "$work/$name.tar.gz" "$name"
(cd "$work" && sha256sum -b "$name.tar.gz" > "$name.tar.gz.sha256")
mv -- "$work/$name.tar.gz" "$work/$name.tar.gz.sha256" "$out/"
