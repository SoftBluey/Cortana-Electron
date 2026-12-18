#!/usr/bin/env bash
# Run the existing Cortana checks using an X server and a disposable app profile.
set -uo pipefail

case "${1:---xvfb}" in
  --build|--packages|--source|--xvfb|--desktop) mode="${1:---xvfb}" ;;
  *) printf 'Usage: bash scripts/validate-linux.sh [--build|--packages|--source|--xvfb|--desktop]\n' >&2; exit 2 ;;
esac

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." || exit 1
root=$PWD
verification=$root/.verification
mkdir -p -- "$verification" || exit 1
report=$(mktemp -d "$verification/linux-XXXXXXXX") || exit 1
status=$report/status.tsv
printf '%s\n' "Verification reports: $report"
printf 'check\tresult\n' > "$status"

run() {
  local name=$1 code
  shift
  printf 'Running %s\n' "$name"
  if "$@" > "$report/$name.log" 2>&1; then
    printf '%s\tpassed\n' "$name" >> "$status"
  else
    code=$?
    printf '%s\tfailed (%d)\n' "$name" "$code" >> "$status"
    tail -n 30 "$report/$name.log" >&2
    return "$code"
  fi
}

if [[ -f ../snapshot.json && -f ../SHA256SUMS ]]; then
  cp -- ../snapshot.json "$report/source.json"
  (cd .. && run snapshot sha256sum --strict --check --quiet SHA256SUMS) || exit 1
fi
node --version > "$report/node.txt" || exit 1
npm --version > "$report/npm.txt" || exit 1
run npm-ci npm ci || exit 1
if [[ $mode != --packages ]]; then
  run syntax npm run check || exit 1
  run unit npm test || exit 1
fi
verify_payload() {
  node -e '
    const pack = require("./lib/classic-assets");
    Promise.all(pack.files.map(entry => pack.readVerified("dist/linux-unpacked/resources/Cortana-1607", entry)))
      .catch(error => { console.error(error); process.exitCode = 1; });
  ' || return 1
  local asar=dist/linux-unpacked/resources/app.asar
  local unpacked=$asar.unpacked/node_modules
  local entry
  for entry in LICENSE.electron.txt LICENSES.chromium.html; do
    test -s "dist/linux-unpacked/$entry" || return 1
  done
  for entry in LICENSE.txt PRIVACY.md THIRD-PARTY-NOTICES.md \
    speech-models/{zipformer-en-streaming,zipformer-en-wake}/{README.md,LICENSE.txt} \
    speech-notices/{node-cpal-ISC.txt,ONNX-Runtime-LICENSE.txt} \
    appimage-notices/{README.md,libfuse/LICENSE,libfuse/LGPL2.txt,musl/COPYRIGHT} \
    appimage-notices/{type2-runtime,squashfuse,mimalloc,zlib,zstd-1.5.6}/LICENSE \
    third-party-licenses/Sherpa-dependency-notices.txt; do
    test -s "dist/linux-unpacked/resources/$entry" || return 1
  done
  npx --no-install asar list "$asar" > "$report/asar-files.txt" || return
  grep -Fx '/fonts/cortana-icons.woff' "$report/asar-files.txt" &&
    grep -Fx '/fonts/LICENSE-fluent-system-icons.txt' "$report/asar-files.txt" || return
  if grep -Ei '(^/\.(verification|appimage-tools)/|^/\.winapp|^/node_modules/@microsoft/(dynwinrt|winappcli)|node-cpal/bin/(win32-|darwin-|linux-arm64)|\.exe$)' "$report/asar-files.txt"; then
    printf 'Verification output, Windows binaries or tooling were found in the Linux archive.\n' >&2
    return 1
  fi
  test -n "$(find "$unpacked/node-cpal/bin/linux-x64" -name '*.node' -print -quit)" &&
    test -n "$(find "$unpacked/node-cpal/bin/backend-pulseaudio/linux-x64" -name '*.node' -print -quit)" &&
    test -n "$(find "$unpacked/sherpa-onnx-linux-x64" -name '*.node' -print -quit)"
}

verify_installer() (
  unpacked=$(mktemp -d "$report/deb-XXXXXXXX") || exit 1
  trap 'rm -rf -- "$unpacked"' EXIT
  dpkg-deb --info "$installer" && dpkg-deb --extract "$installer" "$unpacked" || exit 1
  desktop_name=$(node -p "require('./package.json').desktopName") || exit 1
  desktop_file=$unpacked/usr/share/applications/$desktop_name
  program='/opt/Cortana Electron/cortana-electron'
  # Extraction makes our test user the owner. Check the bits that an ordinary
  # user gets after APT installs the files as root.
  inaccessible=$(find "$unpacked/usr/share" "$unpacked/opt" \
    \( -type f ! -perm -0004 -o -type d ! -perm -0001 \) -print -quit) || exit 1
  if [[ -n $inaccessible ]]; then
    printf 'The installer prevents ordinary users accessing %s\n' "${inaccessible#"$unpacked"}" >&2
    exit 1
  fi
  test "$(dpkg-deb --field "$installer" Architecture)" = amd64 &&
    test "$(dpkg-deb --field "$installer" Version)" = "$version" &&
    test -x "$unpacked$program" &&
    test -f "$unpacked/usr/share/icons/hicolor/256x256/apps/cortana-electron.png" &&
    grep -Fx 'Name=Cortana Electron' "$desktop_file" &&
    grep -Fx "StartupWMClass=${desktop_name%.desktop}" "$desktop_file" &&
    grep -Fx "Exec=\"$program\" %U" "$desktop_file" &&
    grep -F "\"$program\" flags=(unconfined)" "$unpacked/opt/Cortana Electron/resources/apparmor-profile" &&
    test -f "$unpacked/opt/Cortana Electron/resources/LICENSE.txt"
)

if [[ $mode == --source ]]; then
  run models npm run speech:prepare || exit 1
else
  run packages npm run dist || exit 1

  run payload verify_payload || exit 1
  run model-payload node -e '
    const m = require("./lib/speech-model");
    const root = "dist/linux-unpacked/resources";
    Promise.all([m.verifyModel(m.modelDirectory(true, root)),
      m.verifyModel(m.wakeModelDirectory(true, root), m.WAKE_FILES)]).catch(e => { console.error(e.message); process.exitCode = 1; });
  ' || exit 1
  shopt -s nullglob
  images=(dist/Cortana-Electron-*.AppImage)
  installers=(dist/cortana-electron_*.deb)
  rpms=(dist/*.rpm)
  if (( ${#images[@]} != 1 || ${#installers[@]} != 1 || ${#rpms[@]} != 1 )); then
    printf 'Expected one AppImage, one Debian package and one RPM in dist. Use a fresh snapshot or clear old outputs.\n' >&2
    exit 1
  fi
  image=$root/${images[0]}
  installer=$root/${installers[0]}
  version=$(node -p "require('./package.json').version") || exit 1

  run installer-payload verify_installer || exit 1
  rpm_metadata=$(rpm -qp --queryformat '%{NAME} %{VERSION} %{ARCH}' "${rpms[0]}") || exit 1
  printf '%s\n' "$rpm_metadata" > "$report/rpm-metadata.txt"
  run rpm-metadata test "$rpm_metadata" = "cortana-electron $version x86_64" || exit 1
  (cd dist && sha256sum -- "${images[0]#dist/}" "${installers[0]#dist/}" "${rpms[0]#dist/}" > SHA256SUMS-linux.txt) || exit 1
fi

if [[ $mode == --build || $mode == --packages ]]; then
  printf 'desktop-workflows\tskipped (build-only mode)\npackaged-launch\tskipped (build-only mode)\n' >> "$status"
  exit 0
fi
if [[ -n ${ELECTRON_DISABLE_SANDBOX:-} ]]; then
  printf 'Unset ELECTRON_DISABLE_SANDBOX before GUI validation.\n' >&2
  exit 1
fi

display_runner=()
if [[ $mode == --xvfb ]]; then
  command -v xvfb-run >/dev/null || { printf 'Install Xvfb or select --desktop.\n' >&2; exit 1; }
  display_runner=(xvfb-run -a -s '-screen 0 1440x900x24')
else
  if [[ -z ${DISPLAY:-} ]]; then
    while IFS= read -r setting; do
      case "$setting" in
        DISPLAY=*|XAUTHORITY=*|XDG_RUNTIME_DIR=*|DBUS_SESSION_BUS_ADDRESS=*|XDG_SESSION_TYPE=*|WAYLAND_DISPLAY=*)
          export "$setting" ;;
      esac
    done < <(systemctl --user show-environment)
  fi
  [[ -n ${DISPLAY:-} ]] || { printf 'An active desktop with X11 or XWayland is required.\n' >&2; exit 1; }
fi

gui() { timeout 280s "${display_runner[@]}" "$@"; }
prefix=${report##*/}
fail=0
run movable gui npm run smoke -- --workflows --ozone-platform=x11 --label="$prefix-movable" || fail=1
run classic gui npm run smoke -- --workflows --classic --ozone-platform=x11 --label="$prefix-classic" || fail=1
run late-close-ack gui node_modules/.bin/electron scripts/close-smoke.cjs --late-ack --ozone-platform=x11 --label="$prefix-late-close-ack" || fail=1
opening='scripts/opening-smoke.cjs'
run opening-movable gui node_modules/.bin/electron "$opening" --ozone-platform=x11 || fail=1
run opening-classic gui node_modules/.bin/electron "$opening" --classic --ozone-platform=x11 || fail=1
run opening-fractional gui node_modules/.bin/electron "$opening" --classic --ozone-platform=x11 --force-device-scale-factor=1.046875 || fail=1
run opening-reduced gui node_modules/.bin/electron "$opening" --classic --reduced --ozone-platform=x11 || fail=1
run checkup gui npm run checkup -- --ozone-platform=x11 --label="$prefix-checkup" || fail=1
run productivity gui npm run smoke:productivity -- --ozone-platform=x11 --label="$prefix-productivity" || fail=1
run offline gui node_modules/.bin/electron scripts/offline-smoke.cjs --ozone-platform=x11 --label="$prefix-offline" || fail=1
run tour gui npm run smoke:tour -- --ozone-platform=x11 --label="$prefix-tour" || fail=1

if [[ $mode == --source ]]; then
  if [[ -f "$verification/$prefix-movable.json" ]]; then
    profile=$(node -p "require(process.argv[1]).profile" "$verification/$prefix-movable.json") || exit 1
    run restart gui npm run smoke -- --profile="$profile" --ozone-platform=x11 --label="$prefix-restart" || fail=1
  fi
  cat -- "$status"
  exit "$fail"
fi

run fixture bash scripts/ci/fixture.sh "$report/sample.wav" || exit 1
packaged() {
  local layout=$1 qa=$report/$1/.verification
  local args=() launch=()
  [[ $layout == classic ]] && args+=(--classic)
  [[ $mode == --xvfb ]] && args+=(--ozone-platform=x11)
  if [[ $mode == --xvfb || ${CORTANA_APPIMAGE_EXTRACT:-} == 1 ]]; then
    launch=(env APPIMAGE_EXTRACT_AND_RUN=1)
  fi
  mkdir -p -- "$qa" && cp -- "$report/sample.wav" "$qa/sample.wav" || return
  gui "${launch[@]}" "$image" --diagnostic-smoke --skip-speech \
    --diagnostic-dir="$qa" --diagnostic-local-wave="$qa/sample.wav" --diagnostic-screenshot "${args[@]}" || return
  # A normal Wayland desktop launch can hand off to a new XWayland process.
  local results=() deadline=$((SECONDS + 55))
  while (( SECONDS < deadline )); do
    results=("$qa"/cortana-smoke-*/smoke-result.json)
    if (( ${#results[@]} == 1 )) && [[ -s ${results[0]%/*}/window.png ]]; then break; fi
    sleep 1
  done
  (( ${#results[@]} == 1 )) || return 1
  node -e '
    const report = require(process.argv[1]);
    if (!(report.packaged && report.renderer?.initialized && report.features?.isolated &&
          report.localSpeech?.textPresent && !report.error)) process.exitCode = 1;
    if (process.argv[2] === "classic") {
      const { backend, bounds, workArea } = report.window ?? {};
      if (backend !== "x11" || Math.abs(bounds.x - workArea.x) > 2 ||
          Math.abs(bounds.y + bounds.height - workArea.y - workArea.height) > 2) {
        console.error("Classic window missed the lower-left of the work area:", report.window);
        process.exitCode = 1;
      }
    }
  ' "${results[0]}" "$layout" || return
  cp -- "${results[0]}" "$report/packaged-$layout.json" &&
    cp -- "${results[0]%/*}/window.png" "$report/packaged-$layout.png"
}
run packaged-movable packaged movable || fail=1
run packaged-classic packaged classic || fail=1
cat -- "$status"
exit "$fail"
