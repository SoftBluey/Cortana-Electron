#!/usr/bin/env bash
set -euo pipefail
cd "$HOME"
format=$1 version=$2
export LIBGL_ALWAYS_SOFTWARE=1 XDG_RUNTIME_DIR
XDG_RUNTIME_DIR=$(mktemp -d)
Xvfb -displayfd 3 -screen 0 1440x900x24 -nolisten tcp 3>"$XDG_RUNTIME_DIR/display" &
xpid=$!
trap 'kill "$xpid" 2>/dev/null || true' EXIT
for ((i=0; i<100; i++)); do
  [[ -s "$XDG_RUNTIME_DIR/display" ]] && break
  sleep .1
done
export DISPLAY=":$(cat "$XDG_RUNTIME_DIR/display")"
wait_pactl() {
  local i
  for ((i=0; i<100; i++)); do
    if "$@" 2>/dev/null; then return 0; fi
    sleep .1
  done
  "$@"
}
if command -v pulseaudio >/dev/null; then
  pulseaudio -n --daemonize=yes --exit-idle-time=-1 --load=module-native-protocol-unix
else
  pipewire >"$XDG_RUNTIME_DIR/pipewire.log" 2>&1 &
  wireplumber >"$XDG_RUNTIME_DIR/wireplumber.log" 2>&1 &
  pipewire-pulse >"$XDG_RUNTIME_DIR/pulse.log" 2>&1 &
  wait_pactl pactl info >/dev/null
fi
wait_pactl pactl load-module module-null-sink sink_name=cortana_ci
wait_pactl pactl set-default-sink cortana_ci
wait_pactl pactl load-module module-remap-source master=cortana_ci.monitor source_name=cortana_virtual_mic
wait_pactl pactl set-default-source cortana_virtual_mic
probe() {
  local label=$1 backend=$2
  shift 2
  local qa="$HOME/$label/.verification"
  mkdir -p "$qa"
  cp /qa/sample.wav "$qa/"
  echo "Running $label"
  timeout -k 5s 80s "$@" --ozone-platform="$backend" --diagnostic-smoke --skip-speech \
    --diagnostic-expected-sha256=c8b3baa4cf2d40ca2c784ceca2648722df1068811a6d05123ee40573a4fc09ab \
    --diagnostic-screenshot --diagnostic-settings --diagnostic-dir="$qa" --diagnostic-local-wave="$qa/sample.wav"
  python3 - "$qa" "$version" "$backend" "$label" <<'PY'
import json, pathlib, sys
qa, version, backend, label = sys.argv[1:]
report, = pathlib.Path(qa).glob("cortana-smoke-*/smoke-result.json")
data = json.loads(report.read_text())
assert data["packaged"] and not data.get("error"), data.get("error")
assert data["features"]["version"] == version and data["features"]["isolated"]
assert data["settingsPersisted"]
assert data["features"]["timers"] and data["features"]["lists"]
assert data["features"]["media"]["success"] and data["localSpeech"]["inputCount"] > 0
assert data["renderer"]["initialized"] and data["renderer"]["notebookReady"]
assert data["localSpeech"]["fixtureMatched"] and data["microphoneTestSkipped"]
assert data["window"]["backend"] == backend
if label == "installed-classic":
    bounds, area = (data["window"][key] for key in ("bounds", "workArea"))
    assert abs(bounds["x"] - area["x"]) <= 2, (bounds, area)
    assert abs(bounds["y"] + bounds["height"] - area["y"] - area["height"]) <= 2, (bounds, area)
screen = report.with_name("window.png").read_bytes()
assert screen.startswith(b"\x89PNG\r\n\x1a\n") and len(screen) > 1000
pathlib.Path("/results", label + ".png").write_bytes(screen)
PY
  printf '%s\tpassed\n' "$label" >> /results/status.tsv
}
probe appimage-extracted x11 env APPIMAGE_EXTRACT_AND_RUN=1 /packages/*.AppImage
if [[ $format != portable ]]; then
  probe installed-classic x11 '/opt/Cortana Electron/cortana-electron' --classic
fi
