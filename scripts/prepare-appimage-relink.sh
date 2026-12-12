#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."

version=$(node -p 'require("./package.json").version')
image="$PWD/dist/Cortana-Electron-$version.AppImage"
runtime=.appimage-tools/appimage-1.2.1/runtimes/runtime-x64
runtime_digest=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d
echo "$runtime_digest  $runtime" | sha256sum --strict -c -
chmod u+x "$image"
offset=$("$image" --appimage-offset)
test "$offset" = "$(stat -c %s "$runtime")"
cmp -n "$offset" -- "$runtime" "$image"

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
name=Cortana-Electron-$version-AppImage-runtime-source-x64
bundle=$work/$name
mkdir -p "$bundle/sources"
cp scripts/appimage-relink/{Dockerfile,build-runtime.sh,relink.sh,replace-runtime.sh,sources.tsv,README.md} "$bundle/"
cp -R build/appimage-notices "$bundle/notices"
while IFS=$'\t' read -r hash filename url; do
  curl -fLsS --retry 3 --connect-timeout 15 --max-time 120 "$url" -o "$bundle/sources/$filename"
  printf '%s  %s\n' "$hash" "$filename" >> "$bundle/SOURCES.sha256"
done < "$bundle/sources.tsv"
(cd "$bundle/sources" && sha256sum --strict -c ../SOURCES.sha256)
tar -xOf "$bundle/sources/type2-runtime-dd6cebed.tar.gz" \
  'type2-runtime-dd6cebedcbddde9c82f89b011e8e1d40b6e43868/patches/libfuse/mount.c.diff' > "$bundle/libfuse-mount.c.diff"
printf '1c7fd9e26717545a476b226b083a9f9d05676c180edbd71a04bbd8a73599dc44  %s\n' "$bundle/libfuse-mount.c.diff" | sha256sum --strict -c -

# Alter a string in the FUSE mount path. The new string must be present in the
# relinked ELF and the replacement runtime must extract the original AppImage.
cat > "$work/verification.patch" <<'PATCH'
--- a/lib/mount.c
+++ b/lib/mount.c
@@ -134 +134 @@
-		fprintf(stderr, "Error: $%s not set\n", envVar);
+		fprintf(stderr, "Cortana relink verification: $%s not set\n", envVar);
PATCH
bash "$bundle/relink.sh" "$work/rebuilt" "$work/verification.patch"
LC_ALL=C grep -aqF 'Cortana relink verification: $%s not set' "$work/rebuilt"
bash "$bundle/replace-runtime.sh" "$image" "$work/rebuilt" "$work/relinked.AppImage"
rebuilt_offset=$("$work/relinked.AppImage" --appimage-offset)
test "$rebuilt_offset" = "$(stat -c %s "$work/rebuilt")"
cmp -- <(tail -c "+$((offset + 1))" "$image") \
  <(tail -c "+$((rebuilt_offset + 1))" "$work/relinked.AppImage")
(
  cd "$work"
  ./relinked.AppImage --appimage-extract > extraction.log
  test -x squashfs-root/AppRun
)
cp "$work/rebuilt.toolchain.txt" "$bundle/verified-toolchain.txt"
(
  printf 'Source commit: %s\n' "$(git rev-parse HEAD)"
  printf 'Upstream runtime SHA-256: %s\n' "$runtime_digest"
  printf 'Validated AppImage: '
  sha256sum "$image" | sed "s@  $PWD/dist/@  @"
  printf '%s\n' 'Relink with a modified libfuse: passed' 'Original SquashFS payload byte comparison and extraction: passed'
) > "$bundle/verification.txt"
tar --sort=name --mtime="@$(git log -1 --format=%ct)" --owner=0 --group=0 --numeric-owner \
  -C "$work" -czf "dist/$name.tar.gz" "$name"
(cd dist && sha256sum "$name.tar.gz" > "$name.tar.gz.sha256")
