#!/usr/bin/env bash
# Run inside a private D-Bus/X11 session as an ordinary user on a disposable host.
set -euo pipefail
if (( EUID == 0 )); then echo 'Run Linux CI as an ordinary user.' >&2; exit 1; fi
export XDG_RUNTIME_DIR
XDG_RUNTIME_DIR=$(mktemp -d)
trap 'rm -rf -- "$XDG_RUNTIME_DIR"' EXIT
export LIBGL_ALWAYS_SOFTWARE=1
dbus-run-session -- xvfb-run -a -s '-screen 0 1440x900x24' bash -euo pipefail -c '
  pulseaudio -n --daemonize=yes --exit-idle-time=-1 --load=module-native-protocol-unix --load="module-null-sink sink_name=cortana_ci"
  pactl set-default-sink cortana_ci
  pactl set-default-source cortana_ci.monitor
  pactl get-default-sink
  pactl get-default-source
  openbox >"$XDG_RUNTIME_DIR/openbox.log" 2>&1 &
  for ((i=0; i<50; i++)); do
    xprop -root _NET_SUPPORTING_WM_CHECK | grep -q "window id" && break
    sleep 0.1
  done
  xprop -root _NET_SUPPORTING_WM_CHECK | grep -q "window id"
  "$@"
' bash "$@"
