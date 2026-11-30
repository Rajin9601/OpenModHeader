#!/usr/bin/env bash
# Upload a zip to an EXISTING Chrome Web Store item and submit it for review,
# with the Chrome Web Store API v2:
#   https://developer.chrome.com/docs/webstore/using-api
#
# Usage: scripts/cws-publish.sh <zip> <expected-version>
#
# Environment (never pass these as arguments):
#   CWS_PUBLISHER_ID   publisher ID (Developer Dashboard > Publisher > Settings)
#   CWS_EXTENSION_ID   32-character item ID
#   CWS_ACCESS_TOKEN   short-lived OAuth access token with the chromewebstore
#                      scope (in the release workflow: a service account token
#                      from Workload Identity Federation)
#
# The token is only written to a 0600 temp file that curl reads (-H @file);
# it never goes on a command line. Only selected response fields are printed,
# never a full response.
set -euo pipefail

API=https://chromewebstore.googleapis.com

die() { echo "error: $*" >&2; exit 1; }

[ "$#" -eq 2 ] || die "usage: $0 <zip> <expected-version>"
zip_file=$1
expected_version=$2
[ -f "$zip_file" ] || die "zip not found: $zip_file"
command -v jq >/dev/null || die "jq is required"

# Explicit checks, not ${VAR:?}: in a test, a ${VAR:?} failure after the EXIT
# trap was set ended the script with status 0, which would hide the error.
[ -n "${CWS_PUBLISHER_ID:-}" ] || die "CWS_PUBLISHER_ID is not set"
[ -n "${CWS_EXTENSION_ID:-}" ] || die "CWS_EXTENSION_ID is not set"
[ -n "${CWS_ACCESS_TOKEN:-}" ] || die "CWS_ACCESS_TOKEN is not set (Workload Identity Federation step missing or failed)"
[[ "$CWS_EXTENSION_ID" =~ ^[a-p]{32}$ ]] || die "CWS_EXTENSION_ID must be 32 characters a-p"
[[ "$CWS_PUBLISHER_ID" =~ ^[A-Za-z0-9._-]+$ ]] || die "CWS_PUBLISHER_ID has unexpected characters"

item="publishers/$CWS_PUBLISHER_ID/items/$CWS_EXTENSION_ID"

umask 077
work=$(mktemp -d)
trap '/bin/rm -rf "$work"' EXIT
auth_header="$work/auth-header"
body="$work/body.json"

# --- access token -----------------------------------------------------------
access_token=$CWS_ACCESS_TOKEN
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  echo "::add-mask::$access_token"
fi
printf 'Authorization: Bearer %s\n' "$access_token" > "$auth_header"
unset access_token

# call METHOD URL [curl args...] -> sets $status, response in $body
call() {
  local method=$1 url=$2
  shift 2
  status=$(curl -sS -o "$body" -w '%{http_code}' -X "$method" -H @"$auth_header" "$@" "$url")
}

api_error() {
  jq -r '"\(.error.status // "") \(.error.message // "")"' "$body" 2>/dev/null || true
}

# --- upload -------------------------------------------------------------------
echo "uploading $(basename "$zip_file") to item $CWS_EXTENSION_ID"
call POST "$API/upload/v2/$item:upload" -H 'Content-Type: application/zip' -T "$zip_file"
[ "$status" = 200 ] || die "upload failed: HTTP $status $(api_error)"
upload_state=$(jq -r '.uploadState // ""' "$body")
crx_version=$(jq -r '.crxVersion // ""' "$body")
echo "uploadState=$upload_state crxVersion=$crx_version"

# The UploadState enum is IN_PROGRESS; the media.upload page says UPLOAD_IN_PROGRESS.
tries=0
while [ "$upload_state" = IN_PROGRESS ] || [ "$upload_state" = UPLOAD_IN_PROGRESS ]; do
  tries=$((tries + 1))
  [ "$tries" -le 30 ] || die "upload still in progress after 30 checks"
  sleep 10
  call GET "$API/v2/$item:fetchStatus"
  [ "$status" = 200 ] || die "fetchStatus failed: HTTP $status $(api_error)"
  upload_state=$(jq -r '.lastAsyncUploadState // ""' "$body")
  echo "lastAsyncUploadState=$upload_state"
done
[ "$upload_state" = SUCCEEDED ] || die "upload did not succeed: $upload_state"

if [ -n "$crx_version" ] && [ "$crx_version" != "$expected_version" ]; then
  die "store reports version $crx_version, expected $expected_version"
fi

# --- publish (submit for review) --------------------------------------------
call POST "$API/v2/$item:publish" -H 'Content-Type: application/json' \
  --data '{"publishType":"DEFAULT_PUBLISH"}'
[ "$status" = 200 ] || die "publish failed: HTTP $status $(api_error)"
echo "publish state=$(jq -r '.state // ""' "$body")"
jq -r '.warningInfo.warnings[]? | "warning: \(.reason): \(.description)"' "$body"

# --- status -------------------------------------------------------------------
call GET "$API/v2/$item:fetchStatus"
if [ "$status" = 200 ]; then
  jq -r '"submitted: \(.submittedItemRevisionStatus.state // "-") \(.submittedItemRevisionStatus.distributionChannels[0].crxVersion // "")",
         "published: \(.publishedItemRevisionStatus.state // "-") \(.publishedItemRevisionStatus.distributionChannels[0].crxVersion // "")"' "$body"
else
  echo "fetchStatus after publish: HTTP $status $(api_error)"
fi
