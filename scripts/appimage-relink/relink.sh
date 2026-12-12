#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
if (( $# < 1 || $# > 2 )); then
  echo 'Usage: bash relink.sh OUTPUT_RUNTIME [PATCH_TO_APPLY_AFTER_UPSTREAM_LIBFUSE_PATCH]' >&2
  exit 2
fi
output=$(realpath -m -- "$1")
test ! -e "$output" && test ! -L "$output"
mounts=(--mount "type=bind,source=$here,target=/inputs,readonly")
if (( $# == 2 )); then
  patch=$(realpath -e -- "$2")
  mounts+=(--mount "type=bind,source=$patch,target=/replacement.patch,readonly")
fi

# Use only the Dockerfile as build context. After installing build tools, compile
# from the supplied sources in a container without a network or host devices.
image_id=$(mktemp)
trap 'rm -f -- "$image_id"' EXIT
docker build --progress=plain --iidfile "$image_id" --platform linux/amd64 - < "$here/Dockerfile"
container=$(docker create --platform linux/amd64 --network none --cap-drop ALL \
  --security-opt no-new-privileges "${mounts[@]}" "$(cat "$image_id")" bash /inputs/build-runtime.sh)
trap 'docker rm -f "$container" >/dev/null; rm -f -- "$image_id"' EXIT
docker start --attach "$container"
test "$(docker inspect --format '{{.State.ExitCode}}' "$container")" = 0
docker cp "$container:/tmp/cortana-appimage-toolchain.txt" "$output.toolchain.txt"
docker cp "$container:/tmp/cortana-appimage-runtime" "$output"
