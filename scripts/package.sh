#!/usr/bin/env bash
# Build and zip the extension for the stores:
#   dist/openmodheader-<target>-<version>.zip  (manifest.json at the zip root)
#   dist/SHA256SUMS                            (all zips in dist/)
#
# The zip is made as reproducible as practical:
#   - sorted file list (LC_ALL=C)
#   - fixed mtimes = SOURCE_DATE_EPOCH (default: commit time of HEAD), TZ=UTC
#   - fixed modes (0644 files, 0755 dirs)
#   - zip -X (no uid/gid or extra time fields), -D (no directory entries)
# build-info.json/.js (see scripts/build.sh) is part of the zip, so the
# GITHUB_* variables must also be the same to get the same bytes.
# Two runs give the same bytes. (Checked: macOS 14 and ubuntu:24.04 gave the
# same sha256.) Other zip/zlib builds could in theory give different bytes for
# the same content; then compare the unpacked files with
# scripts/verify-store-package.sh.
#
# Usage: scripts/package.sh <chrome|firefox|all>
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
export TZ=UTC
export LC_ALL=C
if [ -z "${SOURCE_DATE_EPOCH:-}" ]; then
  SOURCE_DATE_EPOCH=$(git -C "$ROOT" log -1 --format=%ct 2>/dev/null || echo 946684800)
fi
export SOURCE_DATE_EPOCH

usage() {
  echo "usage: $0 <chrome|firefox|all>" >&2
  exit 2
}

[ "$#" -eq 1 ] || usage
case "$1" in
  chrome | firefox) targets=("$1") ;;
  all) targets=(chrome firefox) ;;
  *) usage ;;
esac

case "$SOURCE_DATE_EPOCH" in
  '' | *[!0-9]*) echo "error: SOURCE_DATE_EPOCH must be an integer" >&2; exit 1 ;;
esac

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$@"; else shasum -a 256 "$@"; fi
}

# touch -t [[CC]YY]MMDDhhmm[.SS] works with BSD and GNU touch.
stamp=$(node -e 'const d=new Date(Number(process.argv[1])*1000);const p=n=>String(n).padStart(2,"0");
process.stdout.write(`${d.getUTCFullYear()}${p(d.getUTCMonth()+1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}.${p(d.getUTCSeconds())}`)' "$SOURCE_DATE_EPOCH")

"$ROOT/scripts/build.sh" "$1"

for target in "${targets[@]}"; do
  dir="$ROOT/dist/$target"
  version=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version' "$dir/manifest.json")
  zip_path="$ROOT/dist/openmodheader-$target-$version.zip"

  find "$ROOT/dist" -maxdepth 1 -name "openmodheader-$target-*.zip" -exec /bin/rm -f {} +
  find "$dir" -type d -exec chmod 0755 {} +
  find "$dir" -type f -exec chmod 0644 {} +
  find "$dir" -exec touch -h -t "$stamp" {} +

  (cd "$dir" && find . -type f | sed 's|^\./||' | sort | zip -X -D -9 -q "$zip_path" -@)
  echo "packaged dist/$(basename "$zip_path")"
done

(cd "$ROOT/dist" && sha256 openmodheader-*.zip > SHA256SUMS && cat SHA256SUMS)
