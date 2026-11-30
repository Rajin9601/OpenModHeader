# Security policy

## Report a vulnerability

Do **not** open a public issue for a security problem.

Use GitHub private vulnerability reporting:

1. Go to the **Security** tab of this repository.
2. Click **Report a vulnerability**.
3. Describe the problem, the affected version (the popup footer shows the
   version and commit), and the steps to reproduce it.

Only the maintainer can see the report. You get an answer in the report
thread. When a fix is released, the advisory is published and you are
credited if you want.

## Scope

In scope:

- The extension code in `src/` and `platforms/`.
- The build, release, and publish workflows in `.github/workflows/` and
  `scripts/` (for example a way to publish code that is not on `main`, or to
  read the store credentials).
- A store package that does not match the GitHub release zip of the same
  version (see "Verify a store build" in `README.md`).

Out of scope:

- Problems in the browsers or in `declarativeNetRequest` itself. Report those
  to Google or Mozilla.

## Supported versions

Only the newest version in the Chrome Web Store and on addons.mozilla.org gets
fixes.
