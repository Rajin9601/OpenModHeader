#!/usr/bin/env bash
# Fail if the Chrome and Firefox manifest versions differ, or (with a tag such
# as v0.2.0) if they do not equal the tag without the leading "v".
#
# Usage: scripts/check-version.sh [vX.Y.Z]
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)

read_version() {
  node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version' "$1"
}

chrome=$(read_version "$ROOT/platforms/chrome/manifest.json")
firefox=$(read_version "$ROOT/platforms/firefox/manifest.json")

if [ "$chrome" != "$firefox" ]; then
  echo "error: version mismatch: chrome=$chrome firefox=$firefox" >&2
  exit 1
fi

if [ "$#" -ge 1 ]; then
  tag=$1
  case "$tag" in
    v*) ;;
    *) echo "error: tag must start with v (got: $tag)" >&2; exit 1 ;;
  esac
  if [ "${tag#v}" != "$chrome" ]; then
    echo "error: tag $tag does not match manifest version $chrome" >&2
    exit 1
  fi
fi

echo "version ok: $chrome${1:+ (tag $1)}"
