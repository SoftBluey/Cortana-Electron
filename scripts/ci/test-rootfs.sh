#!/usr/bin/env bash
# Only for a disposable hosted Ubuntu VM. Package tests run as an ordinary user.
set -euo pipefail
: "${IMAGE:?}" "${FORMAT:?}" "${DISTRO:?}" "${RUNNER_TEMP:?}" "${VERSION:?}"
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d "$RUNNER_TEMP/cortana-root-XXXXXXXX")
evidence="$PWD/evidence"
mkdir -p "$evidence" "$work/root"
touch "$evidence/host.tsv"
phase=prepare-image
container=
finish() {
  printf '%s\texit %s\n' "$phase" "$?" >> "$evidence/host.tsv"
  if [[ -n $container ]]; then docker rm "$container" >/dev/null; fi
}
trap finish EXIT
if [[ $DISTRO == mint-* ]]; then
  # Restart curl so a dropped transfer resumes from the bytes already saved.
  for attempt in 1 2 3; do
    if curl -fLSs --continue-at - --connect-timeout 20 --max-time 240 "$IMAGE" -o "$work/mint.iso"; then
      break
    fi
    if [[ $attempt == 3 ]]; then exit 1; fi
    sleep "$attempt"
  done
  echo "${ISO_SHA256:?}  $work/mint.iso" | sha256sum --strict -c -
else
  container=$(docker create --platform linux/amd64 "$IMAGE" /bin/true)
  docker export "$container" | sudo tar -xpf - -C "$work/root"
fi
phase=test-userspace
sudo unshare --mount --pid --fork --propagation private bash "$here/enter-rootfs.sh" \
  "$work" "$here" "$RUNNER_TEMP" "$evidence" "$DISTRO" "$FORMAT" "$VERSION"
