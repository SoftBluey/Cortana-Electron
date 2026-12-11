#!/usr/bin/env bash
set -euo pipefail
image=("$RUNNER_TEMP"/packages/*.AppImage)
qa="$RUNNER_TEMP/fuse/.verification"
mkdir -p "$qa"
test -c /dev/fuse
test "$(pactl get-default-sink)" = cortana_ci
speech-dispatcher -d
parec --device=cortana_ci.monitor --raw --format=s16le --rate=16000 --channels=1 > "$qa/output.pcm" &
monitor=$!
trap 'kill "$monitor" 2>/dev/null || true' EXIT
timeout -k 5s 80s "${image[0]}" --diagnostic-smoke --skip-speech --diagnostic-system-voice --ozone-platform=x11 --diagnostic-dir="$qa"
kill "$monitor"
wait "$monitor" || true
trap - EXIT
python3 - "$qa/output.pcm" <<'PY'
import array, pathlib, sys
samples = array.array("h", pathlib.Path(sys.argv[1]).read_bytes())
if sum(abs(sample) > 100 for sample in samples) < 1600:
    raise SystemExit("Less than 100 ms of non-silent output reached the virtual speaker")
PY
jq -e '.systemVoiceCompleted and .packaged and .renderer.initialized and .features.isolated and (.error == null)' "$qa"/cortana-smoke-*/smoke-result.json
rejection=0
timeout -k 5s 30s env APPIMAGE_EXTRACT_AND_RUN=1 "${image[0]}" --no-sandbox --diagnostic-smoke --skip-speech --diagnostic-dir="$qa" >"$qa/rejected.log" 2>&1 || rejection=$?
if (( rejection != 1 )); then cat "$qa/rejected.log"; exit 1; fi
grep -F 'Chromium sandboxing is required' "$qa/rejected.log"
weston --backend=headless-backend.so --use-pixman --socket=cortana-ci --idle-time=0 >"$qa/weston.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
export WAYLAND_DISPLAY=cortana-ci
for ((i=0; i<50; i++)); do [[ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]] && break; sleep .1; done
test -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY"
env -u DISPLAY bash scripts/smoke-linux-installed.sh --wayland
echo 'Passed normal FUSE AppImage execution, system speech through a virtual speaker, sandbox rejection and installed DEB under headless Weston.' >> "$GITHUB_STEP_SUMMARY"
