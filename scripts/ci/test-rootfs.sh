#!/usr/bin/env bash
# Prepare a clean distro userspace on a disposable hosted Ubuntu VM. Keep the
# source tree and runner credentials outside the packaged application's root.
set -euo pipefail
: "${IMAGE:?}" "${FORMAT:?}" "${DISTRO:?}" "${RUNNER_TEMP:?}" "${VERSION:?}"
here=$(cd "$(dirname "$0")" && pwd)
root=$(mktemp -d "$RUNNER_TEMP/cortana-root-XXXXXXXX")
container=$(docker create --platform linux/amd64 "$IMAGE" /bin/true)
trap 'docker rm "$container" >/dev/null' EXIT
docker export "$container" | sudo tar -xpf - -C "$root"
sudo mkdir -p "$root/qa" "$root/packages" "$root/results"
sudo cp -L /etc/resolv.conf "$root/etc/resolv.conf.ci"
sudo mv -Tf "$root/etc/resolv.conf.ci" "$root/etc/resolv.conf"
sudo cp -- "$here"/{distro,package-probe}.sh "$root/qa/"
sudo cp -- "$RUNNER_TEMP"/packages/* "$root/packages/"
sudo cp -- "$RUNNER_TEMP/sample.wav" "$root/qa/"
# Mount only in a private mount namespace. No source, home or Docker socket is shared.
sudo unshare --mount --pid --fork --propagation private bash -euo pipefail -c '
  root=$1
  mount --bind "$root" "$root"
  mount -t proc proc "$root/proc"
  mount -t tmpfs tmpfs "$root/dev"
  for dev in null zero random urandom full tty; do
    touch "$root/dev/$dev"
    mount --bind "/dev/$dev" "$root/dev/$dev"
  done
  mkdir -p "$root"/dev/{shm,pts}
  mount -t tmpfs -o mode=1777 tmpfs "$root/dev/shm"
  mount -t devpts devpts "$root/dev/pts"
  ln -s pts/ptmx "$root/dev/ptmx"
  ln -s /proc/self/fd "$root/dev/fd"
  mount -t sysfs -o ro sysfs "$root/sys"
  cd "$root"
  pivot_root . .
  umount -l .
  cd /
  exec env -i PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin HOME=/root LC_ALL=C LANG=C bash /qa/distro.sh "$2" "$3" "$4"
' bash "$root" "$DISTRO" "$FORMAT" "$VERSION" || result=$?
mkdir -p evidence
sudo find "$root/results" -maxdepth 1 -type f \( -name '*.png' -o -name '*.tsv' \) -exec cp -t evidence -- {} +
exit "${result:-0}"
