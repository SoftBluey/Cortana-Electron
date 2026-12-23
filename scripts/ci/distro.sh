#!/usr/bin/env bash
# Inside a fresh rootfs. Resolve the installer dependencies before adding test tools.
set -euo pipefail
phase=checksums
trap 'printf "%s\tfailed at line %d (exit %d)\n" "$phase" "$LINENO" "$?" >> /results/status.tsv' ERR
cd /packages
sha256sum --strict -c SHA256SUMS-linux.txt
chmod 755 -- ./*.AppImage
distro=$1 format=$2 version=$3
program='/opt/Cortana Electron/cortana-electron'
desktop=/usr/share/applications/com.blueysoft.CortanaElectron.desktop
icon=/usr/share/icons/hicolor/256x256/apps/cortana-electron.png
cat /etc/os-release
phase=install
check_linkage() {
  ldd "$program" | tee /tmp/linkage
  if grep -F 'not found' /tmp/linkage; then exit 1; fi
}
# Fail fast on stalled mirrors (e.g., openSUSE zypper) and retry cleanly
# instead of hanging until the 20-minute job timeout cancels the matrix job.
retry_cmd() {
  local limit=$1 attempts=$2 delay=$3
  shift 3
  local i=1
  while true; do
    if command -v timeout >/dev/null 2>&1; then
      if timeout --kill-after=15 "$limit" "$@"; then return 0; fi
    else
      if "$@"; then return 0; fi
    fi
    if (( i >= attempts )); then return 1; fi
    printf 'Attempt %d/%d failed for %s; retrying in %ds...\n' "$i" "$attempts" "$1" "$delay" >&2
    sleep "$delay"
    i=$((i + 1))
  done
}
case "$distro" in
  ubuntu-*|debian-*|mint-*)
    export DEBIAN_FRONTEND=noninteractive
    if [[ $distro == mint-* ]]; then
      grep -Fx 'ID=linuxmint' /etc/os-release
    fi
    retry_cmd 180 3 5 apt-get update -qq
    retry_cmd 300 3 10 apt-get install -y --no-install-recommends ./*.deb
    check_linkage
    tools=(xvfb dbus-daemon pulseaudio python3 passwd util-linux desktop-file-utils fonts-dejavu-core)
    retry_cmd 300 3 10 apt-get install -y --no-install-recommends "${tools[@]}"
    ;;
  fedora-*|alma-*)
    retry_cmd 300 3 10 dnf -y --setopt=install_weak_deps=False install ./*.rpm
    check_linkage
    retry_cmd 300 3 10 dnf -y --setopt=install_weak_deps=False install xorg-x11-server-Xvfb dbus-daemon pulseaudio python3 shadow-utils util-linux desktop-file-utils dejavu-sans-fonts
    ;;
  leap-*|tumbleweed)
    retry_cmd 180 3 10 env ZYPP_MEDIA_CURL_STALL_TIMEOUT=60 zypper --non-interactive refresh
    retry_cmd 300 3 10 env ZYPP_MEDIA_CURL_STALL_TIMEOUT=60 zypper --non-interactive install --no-recommends --allow-unsigned-rpm ./*.rpm
    check_linkage
    retry_cmd 300 3 10 env ZYPP_MEDIA_CURL_STALL_TIMEOUT=60 zypper --non-interactive install --no-recommends xorg-x11-server-Xvfb dbus-1-daemon pipewire pipewire-pulseaudio wireplumber python3 shadow util-linux desktop-file-utils dejavu-fonts
    ;;
  arch)
    retry_cmd 300 3 10 pacman -Syu --noconfirm --needed xorg-server-xvfb dbus pulseaudio python shadow util-linux ttf-dejavu gtk3 nss alsa-lib mesa libxss libxtst libsecret libnotify xdg-utils
    ;;
  *) exit 2 ;;
esac
useradd -m -s /bin/bash tester
dbus-uuidgen --ensure
touch /results/status.tsv
chown tester /results /results/status.tsv
printf "installation and tools\tpassed\n" >> /results/status.tsv
phase=desktop-files
if [[ $format != portable ]]; then
  test -x "$program"
  desktop-file-validate "$desktop"
  grep -Fx "Exec=\"$program\" %U" "$desktop"
  grep -Fx 'StartupWMClass=com.blueysoft.CortanaElectron' "$desktop"
  python3 -c 'import filecmp, sys; sys.exit(not filecmp.cmp(sys.argv[1], sys.argv[2], shallow=False))' "$icon" "${program%/*}/resources/assets/cortana-linux.png"
  for entry in LICENSE.txt PRIVACY.md THIRD-PARTY-NOTICES.md speech-notices third-party-licenses; do
    test -e "${program%/*}/resources/$entry"
  done
fi
phase=launch
runuser -u tester -- env HOME=/home/tester dbus-run-session -- bash /qa/package-probe.sh "$format" "$version"
phase=remove
case "$format" in
  deb) apt-get remove -y cortana-electron ;;
  rpm) rpm -e cortana-electron ;;
  portable) exit 0 ;;
esac
for file in "$program" "$desktop" "$icon" /etc/apparmor.d/cortana-electron; do test ! -e "$file"; done
echo -e "removal\tpassed" >> /results/status.tsv
