#!/usr/bin/env bash
# A second, fresh image checks developer installation. The packaged probe never
# receives this source archive or Node installation.
set -euo pipefail
: "${DISTRO:?}" "${IMAGE:?}" "${RUNNER_TEMP:?}"
git archive --format=tar -o "$RUNNER_TEMP/source.tar" HEAD
node_root=$(dirname "$(dirname "$(command -v node)")")
docker run --rm --platform linux/amd64 \
  --mount "type=bind,source=$node_root,target=/opt/node,readonly" \
  --mount "type=bind,source=$RUNNER_TEMP/source.tar,target=/inputs/source.tar,readonly" \
  -e PATH=/opt/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  "$IMAGE" bash -euo pipefail -c '
    case "$1" in
      debian-*) apt-get update -qq; apt-get install -y --no-install-recommends ca-certificates git libasound2t64 libpulse0 passwd util-linux ;;
      fedora-*) dnf install -y --setopt=install_weak_deps=False ca-certificates git-core alsa-lib pulseaudio-libs shadow-utils util-linux tar gzip ;;
      *) exit 2 ;;
    esac
    useradd -m developer
    cd /home/developer
    runuser -u developer -- env HOME=/home/developer PATH="$PATH" bash -euo pipefail -c "
      tar xf /inputs/source.tar
      node --version
      npm --version
      npm ci
      npm run check
      npm test
      node -e \"process.argv.slice(1).forEach(id => require(id))\" node-cpal node-cpal/backend-pulseaudio sherpa-onnx-node
    "
  ' bash "$DISTRO"
