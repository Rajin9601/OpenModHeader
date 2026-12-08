# OpenModHeader

A small browser extension that sets or removes HTTP **request** headers.
It is a replacement for ModHeader that you can read and check in about
10 minutes.

Why: in 2026 the ModHeader extension was pulled from the stores because it had
hidden data-exfiltration code.

How it is safe:

- The extension has **no network code**. It does not use `fetch`,
  `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `EventSource`, remote scripts,
  fonts, images, or analytics.
- Headers are changed by the browser through `declarativeNetRequest` (DNR)
  rules. The extension gives the browser a rule list. It never sees the
  requests, URLs, or bodies. It does not use `webRequest`.
- Plain HTML/CSS/JS. No runtime dependencies, no bundler, no minifier. The
  build only copies files (see "Build from source").
- Store packages are built and published only by GitHub Actions, with a build
  provenance attestation (see "Verify a store build").
- No data collection. See [PRIVACY.md](PRIVACY.md).

## Install from a store

- Chrome Web Store: <https://chromewebstore.google.com/detail/ncaiifmbmadogfonefciooccmemeokfn>
- Firefox (addons.mozilla.org): <https://addons.mozilla.org/firefox/addon/openmodheader1/>

## Files

```
src/                 the only copy of the extension code
  rules.js           pure rule building + validation (no browser API)
  background.js      reads storage, writes DNR dynamic rules, sets badge
  popup.html/.js/.css
  icons/             PNGs made by scripts/make-icons.py (stdlib only)
platforms/
  chrome/manifest.json
  firefox/manifest.json
  firefox/amo-metadata.json   AMO listing data used by the release workflow
scripts/
  build.sh           dist/<target>/ = src/* + platform manifest + build-info
  package.sh         build + deterministic zip + SHA256SUMS
  check-version.sh   both manifests have the same version (= tag)
  cws-publish.sh     Chrome Web Store API upload + submit (release workflow)
tests/               node --test tests for rules.js
.github/workflows/   ci.yml (PRs, main), release.yml (v* tags)
docs/RELEASING.md    maintainer runbook
```

Only `manifest.json` is different between the Chrome and Firefox builds.

## Build from source

Needs bash, `zip`, and Node.js (see `.node-version`). The build needs no npm
packages.

```sh
scripts/build.sh chrome     # -> dist/chrome/
scripts/build.sh firefox    # -> dist/firefox/
scripts/package.sh all      # -> dist/openmodheader-<target>-<version>.zip + dist/SHA256SUMS
```

### Chrome / Edge / Brave (unpacked)

1. Run `scripts/build.sh chrome`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `dist/chrome` directory.

### Firefox 140 or later (temporary)

1. Run `scripts/build.sh firefox`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on...** and select `dist/firefox/manifest.json`.

Firefox removes a temporary add-on when it closes. For a permanent install,
use the addons.mozilla.org version. Release Firefox does not install unsigned
add-ons.

**Host permission in Firefox:** Firefox treats MV3 host permissions as
optional, and the user can remove them. If the extension does not have
access to all sites, the popup shows a yellow warning and an **Allow access**
button. Turning the main switch ON also asks for access. Without this access,
the rules exist but the browser does not apply them.

## Usage

1. Click the toolbar icon.
2. Click **+ Add header**. Fill in the name and value. Pick `set` or `remove`.
3. Tick the switch at the top. The badge shows `ON`.

Changes are saved at once. If a row is invalid (for example a header name with
a space), the popup shows an error in red and does **not** save until you fix
it. Errors from the browser (for example a regex that the browser does not
support) show at the bottom of the popup.

If two rows change the same header, the row higher in the list wins.

### URL filter

Empty = all URLs. The global filter applies to all rows. A row can have its
own filter, which replaces the global one for that row.

The filter uses DNR `urlFilter` syntax. It is **not** a match pattern:
`*://api.example.com/*` is wrong.

| Token | Meaning |
|---|---|
| `*` | any number of characters |
| `\|` at start or end | start or end of the URL |
| `\|\|` at start | start of the domain or of a subdomain |
| `^` | a separator: anything except a letter, digit, `_ - . %`; also the end of the URL |

Examples:

| Filter | Matches |
|---|---|
| `\|\|example.com^` | `example.com` and all its subdomains, any scheme |
| `\|\|api.example.com/v1/` | paths under `/v1/` on `api.example.com` (and its subdomains) |
| `\|https://staging.` | URLs that start with `https://staging.` |
| `/graphql` | any URL that contains `/graphql` |

A filter may not start with `||*` (use `*` instead). Use only ASCII (punycode
for internationalized domains).

Tick **regex** to use `regexFilter` instead. Then every filter (global and per
row) is a regular expression. Browsers use the RE2 syntax, so lookahead and
backreferences do not work. The background checks every regex with
`declarativeNetRequest.isRegexSupported()` before it adds the rules.

## How to audit

Read `src/rules.js`, `src/background.js`, `src/popup.js`, and the two
`platforms/*/manifest.json` files. That is all the code. `scripts/build.sh`
only copies these files and adds `build-info.json` / `build-info.js`
(version, tag, commit, CI run URL, build time; data only).

Check for network APIs and external URLs (should print nothing; CI runs the
same check):

```sh
grep -rnE "fetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts|https?://" src
```

Check for dynamic code and DOM injection (should print nothing):

```sh
grep -rnE "eval\(|new Function|innerHTML|webRequest" src
```

Check that a build is only `src/` + one manifest + build info:

```sh
scripts/build.sh chrome && diff -r src dist/chrome
# Expected: "Only in dist/chrome: build-info.js", "build-info.json", "manifest.json".
```

Permissions (same in both manifests):

| Permission | Why |
|---|---|
| `declarativeNetRequestWithHostAccess` | add DNR rules. Header changes need host access with either DNR permission, so this variant adds no extra install warning. |
| `storage` | save your header list in `storage.local` |
| host `<all_urls>` | DNR changes headers only on hosts (and, for subresources, initiators) that the extension has access to |

There is no `tabs`, `scripting`, `cookies`, `history`, `webRequest`, or
content script.

Run the tests (Node built-in runner, no install):

```sh
node --test tests/*.test.js
```

## Verify a store build

Every store package is built by `.github/workflows/release.yml` from a `v*`
tag on `main`. The same job attaches the zips and `SHA256SUMS` to the GitHub
release and creates a signed build provenance attestation for each zip. The
publish jobs upload exactly these zips (Firefox: `web-ext sign` zips the
unpacked release zip again, with the same files).

### 1. Check the release zip came from this repository's workflow

```sh
gh release download v0.2.0 --repo Rajin9601/OpenModHeader
sha256sum -c SHA256SUMS            # macOS: shasum -a 256 -c SHA256SUMS
gh attestation verify openmodheader-chrome-0.2.0.zip --repo Rajin9601/OpenModHeader
gh attestation verify openmodheader-firefox-0.2.0.zip --repo Rajin9601/OpenModHeader
```

The attestation names the workflow file, the tag, and the commit that built
the zip.

### 2. Rebuild it yourself (optional)

`build-info.json` in the zip has the values that went into the build. Set
them and package the same commit; the sha256 must match `SHA256SUMS`:

```sh
unzip -p openmodheader-chrome-0.2.0.zip build-info.json
git checkout <commit>
SOURCE_DATE_EPOCH=$(git log -1 --format=%ct) \
GITHUB_SHA=<commit> GITHUB_REF_TYPE=tag GITHUB_REF_NAME=v0.2.0 \
GITHUB_SERVER_URL=https://github.com GITHUB_REPOSITORY=Rajin9601/OpenModHeader \
GITHUB_RUN_ID=<number at the end of run_url> \
scripts/package.sh all
```

The zip is sorted, has fixed times and modes, and no extra attributes. The
same bytes came out on macOS and on Ubuntu 24.04. If your `zip` gives other
bytes, compare the unpacked files instead.

### 3. Compare the store package with the release zip

Download the package that the store serves:

- Chrome Web Store (`<id>` = the 32-letter ID in the store URL). This
  download URL is the one Chrome uses for updates. Google does not document
  it for manual use, so it can change:

  ```sh
  curl -L -o store.crx "https://clients2.google.com/service/update2/crx?response=redirect&prodversion=140.0&acceptformat=crx2,crx3&x=id%3D<id>%26uc"
  ```

  Or install the extension and use its folder in the Chrome profile
  (`Extensions/<id>/<version>_0/`).
- addons.mozilla.org (documented API):

  ```sh
  curl -s "https://addons.mozilla.org/api/v5/addons/addon/openmodheader@rajin.me/versions/v0.2.0/" | jq -r .file.url
  curl -L -o store.xpi "<that url>"
  ```

Unpack both and compare. A `.crx` is a zip with a header in front; `unzip`
reads it and warns about "extra bytes", which is expected.

```sh
mkdir rel store
unzip -q openmodheader-chrome-0.2.0.zip -d rel
unzip -q store.crx -d store            # or store.xpi
diff -r rel store
```

Differences that the stores add, and that you can ignore:

- Chrome: the `_metadata/` folder (`verified_contents.json`, signed hashes of
  the files), and an `update_url` key in `manifest.json`.
- Firefox: the `META-INF/` folder (`manifest.mf`, `mozilla.sf`,
  `mozilla.rsa`, `cose.manifest`, `cose.sig`: Mozilla's signature).

Any other difference means the store package is not the release build.
Please report it (see `SECURITY.md`).

### Build info in the popup

The popup footer shows the version and the short commit of the build
(`v0.2.0 · a1b2c3d`), or `local build` for a build made outside GitHub
Actions. Hover it to see the tag, full commit, and build time. This text
comes from `build-info.js` in the package. It is what the package **claims**
about itself, not a proof: anyone who builds the extension can write any
value there. Use the steps above to check a package.

## Design notes

- **Rules:** one DNR *dynamic* rule per active row, id = position + 1. Each
  update removes all old dynamic rules and adds the new ones in one
  `updateDynamicRules` call. If the update fails, all rules are removed (fail
  closed). On browser start and on install the rules are built again from
  `storage.local`, which is the only source of truth.
- **Resource types:** if a DNR rule has no `resourceTypes`, it does not match
  `main_frame` (top-level page loads). So each rule lists every resource type.
  Chrome and Firefox have different lists, and an unknown type makes the update
  fail, so `rules.js` has one list per browser.

## Updates

The manifests have no `update_url`.

- Store installs update through the store, like any store extension. Each
  version is a tagged GitHub release that you can check with the steps above.
- A build that you load from `dist/` does not update. The code changes only
  when you pull, read the diff, build again, and reload the extension.

## Limitations

- Only request headers. Response headers are not supported.
- DNR does not change requests from other extensions, browser-internal
  requests, or requests to restricted pages (for example the Chrome Web Store
  or addons.mozilla.org).
- Requests answered by a page's service worker or from CacheStorage may not be
  changed.
- The browser can refuse or override some headers. Other extensions with DNR
  rules on the same header can conflict (the most recently installed extension
  goes first).
- Chrome limits: 5000 dynamic "unsafe" rules (modifyHeaders counts as unsafe)
  and 1000 regex rules. This is far more than the popup is meant for.
- If you close the popup while a row is invalid, that unsaved edit is lost.

## License

MIT, see `LICENSE`.
