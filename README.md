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
- Plain HTML/CSS/JS. No dependencies, no bundler, no build step.
- No auto-update (see below).

## Files

```
common/            canonical shared code (edit here, then run scripts/sync.sh)
  rules.js         pure rule building + validation (no browser API)
  background.js    reads storage, writes DNR dynamic rules, sets badge
  popup.html/.js/.css
  icons/           PNGs made by scripts/make-icons.py (stdlib only)
chrome/            loadable Chrome MV3 extension (manifest + synced copies)
firefox/           loadable Firefox MV3 extension (manifest + synced copies)
scripts/sync.sh    copies common/* into chrome/ and firefox/
tests/             node --test tests for rules.js
```

Only `manifest.json` is different between `chrome/` and `firefox/`.

## Install

### Chrome / Edge / Brave

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `chrome/` directory.

### Firefox (140 or later)

Temporary (removed when Firefox closes):

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and select `firefox/manifest.json`.

Permanent install needs a signed add-on. Release Firefox does not install
unsigned add-ons. You have two options:

- Sign it yourself on addons.mozilla.org as an **unlisted (self-distributed)**
  add-on, for example `npx web-ext sign --channel=unlisted --source-dir firefox`
  with your AMO API keys. Mozilla signs the file but does not list it. You
  install the signed `.xpi` from disk.
- Use Firefox **ESR**, **Developer Edition**, **Nightly**, or an unbranded
  build, and set `xpinstall.signatures.required` to `false` in
  `about:config`. Then install a zip of `firefox/` as an `.xpi`. This pref has
  no effect in normal release Firefox.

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

Read `common/rules.js`, `common/background.js`, `common/popup.js`, and the two
`manifest.json` files. That is all the code.

Check for network APIs and external URLs (should print nothing):

```sh
grep -rnE "fetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts|https?://" chrome firefox common
```

Check for dynamic code and DOM injection (should print nothing):

```sh
grep -rnE "eval\(|new Function|innerHTML|webRequest" chrome firefox common
```

Check that the two directories have the same code as `common/`:

```sh
./scripts/sync.sh && diff -r common chrome; diff -r common firefox
# Only "Only in ...: manifest.json" lines are expected.
```

Permissions (same in both manifests):

| Permission | Why |
|---|---|
| `declarativeNetRequestWithHostAccess` | add DNR rules. Header changes need host access with either DNR permission, so this variant adds no extra install warning. |
| `storage` | save your header list in `storage.local` |
| host `<all_urls>` | DNR changes headers only on hosts (and, for subresources, initiators) that the extension has access to |

There is no `tabs`, `scripting`, `cookies`, `history`, `webRequest`, or
content script.

Run the tests (Node 20+ built-in runner, no install):

```sh
node --test tests/*.test.js
```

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

## No auto-update by design

The manifests have no `update_url`. You load the directory yourself, so the
code changes only when you change it. To update, pull the new code, read the
diff, and reload the extension.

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
