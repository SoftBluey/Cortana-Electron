#!/usr/bin/env bash
# Exercise the installed Debian package as the desktop user. Install it with APT first.
set -euo pipefail

case "${1:---xvfb}" in
  --xvfb|--desktop|--wayland) mode=${1:---xvfb} ;;
  *) printf 'Usage: bash scripts/smoke-linux-installed.sh [--xvfb|--desktop|--wayland]\n' >&2; exit 2 ;;
esac
if (( EUID == 0 )) || [[ -n ${ELECTRON_DISABLE_SANDBOX:-} ]]; then
  printf 'Run as the desktop user with Chromium sandboxing enabled.\n' >&2
  exit 1
fi

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
program='/opt/Cortana Electron/cortana-electron'
resources=${program%/*}/resources
desktop_name=$(node -p "require('./package.json').desktopName")
desktop_file=/usr/share/applications/$desktop_name
icon=/usr/share/icons/hicolor/256x256/apps/cortana-electron.png
version=$(node -p "require('./package.json').version")

[[ $(dpkg-query -W -f='${Status}' cortana-electron) == 'install ok installed' ]]
test -x "$program" && test -r "$desktop_file" && test -r "$icon"
test "$(stat -c '%u' "$program")" = 0
grep -Fx 'Name=Cortana Electron' "$desktop_file"
grep -Fx "StartupWMClass=${desktop_name%.desktop}" "$desktop_file"
grep -Fx 'Icon=cortana-electron' "$desktop_file"
cmp "$icon" "$resources/assets/cortana-linux.png"

runner=()
args=(--classic)
backend=x11
if [[ $mode == --xvfb ]]; then
  runner=(xvfb-run -a -s '-screen 0 1440x900x24')
  args+=(--ozone-platform=x11)
else
  if [[ -z ${DISPLAY:-} && -z ${WAYLAND_DISPLAY:-} ]]; then
    while IFS= read -r setting; do
      case "$setting" in
        DISPLAY=*|XAUTHORITY=*|XDG_RUNTIME_DIR=*|DBUS_SESSION_BUS_ADDRESS=*|XDG_SESSION_TYPE=*|WAYLAND_DISPLAY=*)
          export "$setting" ;;
      esac
    done < <(systemctl --user show-environment)
  fi
  if [[ $mode == --wayland ]]; then
    test -n "${WAYLAND_DISPLAY:-}"
    backend=wayland
    args=(--ozone-platform=wayland)
  else
    test -n "${DISPLAY:-}"
  fi
fi

mkdir -p .verification
report=$(mktemp -d "$PWD/.verification/installed-linux-XXXXXXXX")
qa=$report/.verification
mkdir "$qa"
printf 'Installed-package report: %s\n' "$report"
ldd "$program" > "$report/linkage.txt"
if grep -F 'not found' "$report/linkage.txt"; then exit 1; fi

timeout --foreground 75s "${runner[@]}" "$program" --diagnostic-smoke --skip-speech --diagnostic-screenshot \
  --diagnostic-dir="$qa" "${args[@]}" </dev/null > "$report/launch.log" 2>&1
shopt -s nullglob
deadline=$((SECONDS + 55))
while (( SECONDS < deadline )); do
  results=("$qa"/cortana-smoke-*/smoke-result.json)
  if (( ${#results[@]} == 1 )) && [[ -s ${results[0]%/*}/window.png ]]; then break; fi
  sleep 1
done
(( ${#results[@]} == 1 ))
node - "${results[0]}" "$version" "$backend" <<'NODE'
const report = require(process.argv[2]);
const { backend, bounds, workArea } = report.window || {};
const aligned = backend !== 'x11' || (Math.abs(bounds.x - workArea.x) <= 2 &&
  Math.abs(bounds.y + bounds.height - workArea.y - workArea.height) <= 2);
if (!report.packaged || !report.renderer?.initialized || !report.features?.isolated ||
    report.features.version !== process.argv[3] || backend !== process.argv[4] || !aligned || report.error) {
  console.error('Installed app failed its launch, isolation or placement check.', report.error || report.window);
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({ version: report.features.version, backend, bounds, workArea }));
}
NODE
cp "${results[0]}" "$report/installed.json"
cp "${results[0]%/*}/window.png" "$report/window.png"
