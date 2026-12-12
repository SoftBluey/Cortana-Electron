#!/usr/bin/env bash
set -euo pipefail
if (( $# != 3 )); then
  echo 'Usage: bash replace-runtime.sh ORIGINAL_APPIMAGE REBUILT_RUNTIME OUTPUT_APPIMAGE' >&2
  exit 2
fi
original=$(realpath -e -- "$1")
runtime=$(realpath -e -- "$2")
output=$(realpath -m -- "$3")
if [[ -e $output || -L $output ]]; then
  echo 'Choose a new output path.' >&2
  exit 2
fi
offset=$("$original" --appimage-offset)
[[ $offset =~ ^[1-9][0-9]*$ ]]
test "$(dd if="$original" bs=1 skip="$offset" count=4 status=none)" = hsqs
test "$("$runtime" --appimage-offset)" = "$(stat -c %s "$runtime")"
temporary=$(mktemp -- "$(dirname -- "$output")/.cortana-appimage-XXXXXXXX")
trap 'rm -f -- "$temporary"' EXIT
cat -- "$runtime" > "$temporary"
tail -c "+$((offset + 1))" -- "$original" >> "$temporary"
chmod 755 "$temporary"
ln -T -- "$temporary" "$output"
