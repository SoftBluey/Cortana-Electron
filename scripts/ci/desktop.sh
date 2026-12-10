#!/usr/bin/env bash
set -euo pipefail
image=("$RUNNER_TEMP"/packages/*.AppImage)
qa="$RUNNER_TEMP/fuse/.verification"
mkdir -p "$qa"
test -c /dev/fuse
timeout -k 5s 80s "${image[0]}" --diagnostic-smoke --skip-speech --ozone-platform=x11 --diagnostic-dir="$qa"
jq -e '.packaged and .renderer.initialized and .features.isolated and (.error == null)' "$qa"/cortana-smoke-*/smoke-result.json
if timeout 30s env APPIMAGE_EXTRACT_AND_RUN=1 "${image[0]}" --no-sandbox --diagnostic-smoke --skip-speech --diagnostic-dir="$qa" >"$qa/rejected.log" 2>&1; then exit 1; fi
grep -F 'Chromium sandboxing is required' "$qa/rejected.log"
weston --backend=headless-backend.so --use-pixman --socket=cortana-ci --idle-time=0 >"$qa/weston.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
export WAYLAND_DISPLAY=cortana-ci
for ((i=0; i<50; i++)); do [[ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]] && break; sleep .1; done
test -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY"
bash scripts/smoke-linux-installed.sh --wayland
echo 'Passed normal FUSE AppImage execution, sandbox rejection and installed DEB under headless Weston.' >> "$GITHUB_STEP_SUMMARY"
