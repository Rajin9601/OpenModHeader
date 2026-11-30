#!/bin/sh
# Copy the shared files in common/ into both extension directories.
# Only manifest.json differs per browser and is never overwritten.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
for target in chrome firefox; do
  cp -R "$ROOT/common/." "$ROOT/$target/"
  echo "synced common/ -> $target/"
done
