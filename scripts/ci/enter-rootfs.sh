#!/usr/bin/env bash
# Called by test-rootfs in a private mount and PID namespace with a verified image.
set -euo pipefail
work=$1 here=$2 inputs=$3 evidence=$4 distro=$5 format=$6 version=$7
root=$work/root
if [[ $distro == mint-* ]]; then
  # Keep the full official Cinnamon live userspace without copying its expanded size.
  mkdir "$work"/{iso,lower,upper,overlay-work}
  mount -o loop,ro "$work/mint.iso" "$work/iso"
  mount -o loop,ro "$work/iso/casper/filesystem.squashfs" "$work/lower"
  mount -t overlay overlay -o "lowerdir=$work/lower,upperdir=$work/upper,workdir=$work/overlay-work" "$root"
else
  mount --bind "$root" "$root"
fi
chmod 755 "$root"
mkdir -p "$root"/{qa,packages,results}
mount --bind "$evidence" "$root/results"
cp -L /etc/resolv.conf "$root/etc/resolv.conf.ci"
mv -Tf "$root/etc/resolv.conf.ci" "$root/etc/resolv.conf"
cp -- "$here"/{distro,package-probe}.sh "$root/qa/"
cp -- "$inputs"/packages/* "$root/packages/"
cp -- "$inputs/sample.wav" "$root/qa/"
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
exec env -i PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin HOME=/root LC_ALL=C LANG=C \
  bash /qa/distro.sh "$distro" "$format" "$version"
