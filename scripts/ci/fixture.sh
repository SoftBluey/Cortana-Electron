#!/usr/bin/env bash
set -euo pipefail
curl -fsSL --retry 3 --max-time 90 'https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26/resolve/672fbf1b30579d6585301139bb363f42a0ad4a24/test_wavs/0.wav' -o "$1"
echo "6bc58a4efdf20daac252b6b1502632601a71efe0308f6757dc1eda34891a7e4f  $1" | sha256sum --strict --check
