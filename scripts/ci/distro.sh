#!/usr/bin/env bash
# Inside a fresh rootfs. Resolve the installer dependencies before adding test tools.
set -euo pipefail
cd /packages
sha256sum --strict -c SHA256SUMS-linux.txt
chmod 755 -- ./*.AppImage
distro=$1 format=$2 version=$3
program='/opt/Cortana Electron/cortana-electron'
desktop=/usr/share/applications/com.blueysoft.CortanaElectron.desktop
icon=/usr/share/icons/hicolor/256x256/apps/cortana-electron.png
cat /etc/os-release
case "$distro" in
  ubuntu-*|debian-*)
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y --no-install-recommends ./*.deb
    tools=(xvfb dbus-daemon pulseaudio python3 passwd util-linux desktop-file-utils fonts-dejavu-core)
    apt-get install -y --no-install-recommends "${tools[@]}"
    ;;
  fedora-*|alma-*)
    dnf -y --setopt=install_weak_deps=False install ./*.rpm
    dnf -y --setopt=install_weak_deps=False install xorg-x11-server-Xvfb dbus-daemon pulseaudio python3 shadow-utils util-linux desktop-file-utils dejavu-sans-fonts
    ;;
  leap-*|tumbleweed)
    zypper --non-interactive refresh
    zypper --non-interactive install --no-recommends --allow-unsigned-rpm ./*.rpm
    zypper --non-interactive install --no-recommends xorg-x11-server-Xvfb dbus-1 pulseaudio python3 shadow util-linux desktop-file-utils dejavu-fonts
    ;;
  arch)
    pacman -Syu --noconfirm --needed xorg-server-xvfb dbus pulseaudio python shadow util-linux ttf-dejavu gtk3 nss alsa-lib mesa libxss libxtst libsecret libnotify xdg-utils
    ;;
  *) exit 2 ;;
esac
useradd -m -s /bin/bash tester
dbus-uuidgen --ensure
chown tester /results
if [[ $format != portable ]]; then
  test -x "$program"
  ldd "$program" | tee /tmp/linkage
  if grep -F 'not found' /tmp/linkage; then exit 1; fi
  desktop-file-validate "$desktop"
  grep -Fx "Exec=\"$program\" %U" "$desktop"
  grep -Fx 'StartupWMClass=com.blueysoft.CortanaElectron' "$desktop"
  cmp "$icon" "${program%/*}/resources/assets/cortana-linux.png"
  for entry in LICENSE.txt PRIVACY.md THIRD-PARTY-NOTICES.md speech-notices third-party-licenses; do
    test -e "${program%/*}/resources/$entry"
  done
fi
runuser -u tester -- env HOME=/home/tester dbus-run-session -- bash /qa/package-probe.sh "$format" "$version"
case "$format" in
  deb) apt-get remove -y cortana-electron ;;
  rpm) rpm -e cortana-electron ;;
  portable) exit 0 ;;
esac
for file in "$program" "$desktop" "$icon" /etc/apparmor.d/cortana-electron; do test ! -e "$file"; done
echo -e "removal\tpassed" >> /results/status.tsv
