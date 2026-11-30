# Releasing OpenModHeader

This is the maintainer runbook. Publishing to the Chrome Web Store (CWS) and
to addons.mozilla.org (AMO) happens **only** in GitHub Actions
(`.github/workflows/release.yml`), from a `v*` tag on `main`, after a manual
approval of the `store-publish` environment.

```
git tag vX.Y.Z (owner only)
  └─ build           no secrets: tag on main? versions = tag? tests, package,
  │                  SHA256SUMS, build provenance attestation, artifact
  └─ github-release  contents: write: release with both zips + SHA256SUMS
       ├─ publish-chrome   env store-publish (approval): CWS API v2 upload + publish
       └─ publish-firefox  env store-publish (approval): web-ext sign --channel listed
```

Facts this plan depends on (checked 2026-11-30):

- CWS API v2 (`chromewebstore.googleapis.com/v2/publishers/<publisher>/items/<item>`)
  **cannot create a new item**. The first version must be uploaded in the
  Developer Dashboard, with the Store listing and Privacy tabs filled in.
  Source: <https://developer.chrome.com/docs/webstore/using-api>.
- CWS API v2 accepts OAuth user credentials **and service accounts**
  (one service account per publisher). Source:
  <https://developer.chrome.com/docs/webstore/service-accounts>.
- This repository uses **only** a service account with Workload Identity
  Federation for CWS. There is no OAuth refresh token and no Google secret in
  GitHub.
- `web-ext sign --channel listed` creates the AMO listing if it does not
  exist. The first listed version needs metadata (`summary`, `categories`,
  version `license`) from `--amo-metadata`. Source:
  <https://extensionworkshop.com/documentation/develop/web-ext-command-reference/#web-ext-sign>.
- The `--amo-metadata` file can hold any field of the AMO add-on create
  request, including `version.release_notes`, a translated field (an object
  keyed by locale, for example `{"en-US": "..."}`). web-ext sends the file's
  `version` object together with the upload in the add-on PUT request.
  Sources: the web-ext reference above, the AMO API
  <https://mozilla.github.io/addons-server/topics/api/addons.html#version-create>,
  and web-ext 10.8.0 `src/util/submit-addon.js` (`doNewAddonOrVersionSubmit`).
- No source code upload to AMO is needed: the code is not minified, bundled,
  or generated. Source:
  <https://extensionworkshop.com/documentation/publish/source-code-submission/>.
- Artifact attestations work in **public** repositories on all plans; private
  repositories need GitHub Enterprise Cloud. So the first tag must come
  **after** the repository is public. Source: <https://github.com/actions/attest>.

---

## 1. One-time setup outside GitHub

### 1.1 Chrome Web Store developer account

1. Register at <https://chrome.google.com/webstore/devconsole> (one-time fee).
   Use a Google account with 2-step verification (required to publish).
2. **Account** page:
   - Publisher name: the name users see.
   - Contact email: enter it and click the verification link in the email.
   - Trader / non-trader declaration: choose **Non-trader**. Reason: an
     individual publishes this extension for free, as open source, with no
     payments, ads, or other monetization, so it is outside a trade or
     business.
     What this means (EU rules; source:
     <https://developer.chrome.com/docs/webstore/program-policies/trader-disclosure>):
     - The EU "New Deal for Consumers" requires the store to tell consumers
       whether a developer is a trader (acts for trade, business, craft, or
       profession) or a non-trader.
     - For a non-trader, the store tells EU users that consumer rights from
       EU consumer protection law do not apply to contracts with this
       developer.
     - A trader must give identity and contact information (legal name,
       contact details, possibly documents). The store verifies it and shows
       it to users (EU rule since 2024-02-17).
     - The developer is responsible for an accurate declaration. If the
       extension starts to make money, change the declaration.
3. **Publisher > Settings**: copy the **publisher ID**. It becomes the
   repository variable `CWS_PUBLISHER_ID`.

Confirm: the dashboard shows the contact email as verified and no warnings on
the Account page.

### 1.2 First Chrome version (manual, once)

The API cannot create the item, so the first version goes up by hand. Use the
**release zip** (not a local build) so that the first store version also has
provenance.

1. Do the first release (section 3) with `CWS_EXTENSION_ID` **not** set. The
   `publish-chrome` job is skipped. The GitHub release has
   `openmodheader-chrome-<version>.zip`.
2. Download it: `gh release download v<version> --repo Rajin9601/OpenModHeader`.
   Check it: `gh attestation verify openmodheader-chrome-<version>.zip --repo Rajin9601/OpenModHeader`.
3. Developer Dashboard > **New item** > upload that zip.
4. **Store listing** tab: description, category (Developer Tools), language,
   at least one screenshot (1280x800 or 640x400), small promo tile if wanted,
   homepage URL `https://github.com/Rajin9601/OpenModHeader`.
5. **Privacy** tab:
   - Single purpose: "Set or remove HTTP request headers that the user
     defines, for the URLs that the user defines."
   - Permission justifications:
     - `declarativeNetRequestWithHostAccess`: "Adds declarativeNetRequest
       modifyHeaders rules that set or remove the request headers the user
       entered. The browser applies the rules; the extension never reads
       requests."
     - `storage`: "Saves the user's header list and settings in
       storage.local on the device."
     - Host permission `<all_urls>`: "declarativeNetRequest changes headers
       only on hosts the extension has access to. The user chooses the
       target URLs with a URL filter, so access to all URLs is needed."
   - Remote code: "No, I am not using remote code."
   - Data usage: tick **no** data types. Tick all three certifications
     (no sale of data, no use unrelated to the single purpose, no use for
     creditworthiness/lending).
   - Privacy policy URL:
     `https://github.com/Rajin9601/OpenModHeader/blob/main/PRIVACY.md`
6. **Distribution** tab: visibility **Public**, all regions (or your choice).
7. Click **Submit for review**.
8. Copy the 32-letter **item ID** (Package tab). Set it as the repository
   variable `CWS_EXTENSION_ID` (section 2.3). From now on the workflow
   publishes.

Confirm: the dashboard status is "Pending review" (later "Published"), and
`gh variable list --repo Rajin9601/OpenModHeader` shows `CWS_EXTENSION_ID`.

Note: the API publishes with the visibility saved in the dashboard. If you
change visibility in the dashboard later, publish once by hand before the API
can publish again (using-api guide, "Publish an item").

### 1.3 Google Cloud: API access for the workflow

Service account + Workload Identity Federation (the only supported method).
No long-lived Google credential exists.

GitHub's OIDC token is exchanged for a 15-minute access token of a service
account, with only the `chromewebstore` scope. The exchange is allowed only
for this repository (by numeric ID, so a renamed or re-created repository
does not match), only in the `store-publish` environment, and only for
`refs/tags/v*`.

```sh
PROJECT_ID=<your-project-id>
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
REPO_ID=1477518704        # gh api repos/Rajin9601/OpenModHeader --jq .id
OWNER_ID=7630229          # gh api repos/Rajin9601/OpenModHeader --jq .owner.id

gcloud services enable chromewebstore.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --project "$PROJECT_ID"

gcloud iam service-accounts create cws-publisher --project "$PROJECT_ID" \
  --display-name "OpenModHeader CWS publisher"

gcloud iam workload-identity-pools create github --project "$PROJECT_ID" \
  --location global --display-name "GitHub Actions"

gcloud iam workload-identity-pools providers create-oidc openmodheader \
  --project "$PROJECT_ID" --location global --workload-identity-pool github \
  --issuer-uri "https://token.actions.githubusercontent.com" \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.environment=assertion.environment,attribute.ref=assertion.ref" \
  --attribute-condition "assertion.repository_id == '${REPO_ID}' && assertion.repository_owner_id == '${OWNER_ID}' && assertion.environment == 'store-publish' && assertion.ref.startsWith('refs/tags/v')"

gcloud iam service-accounts add-iam-policy-binding \
  "cws-publisher@${PROJECT_ID}.iam.gserviceaccount.com" --project "$PROJECT_ID" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository_id/${REPO_ID}"

gcloud iam workload-identity-pools providers describe openmodheader \
  --project "$PROJECT_ID" --location global --workload-identity-pool github \
  --format 'value(name)'
# -> projects/<number>/locations/global/workloadIdentityPools/github/providers/openmodheader
```

Then:

1. CWS Developer Dashboard > **Account** > service account: add
   `cws-publisher@<project>.iam.gserviceaccount.com` (one per publisher).
2. Do **not** create a JSON key for the service account. Do **not** give it
   any project role.
3. Set repository variables `GCP_WORKLOAD_IDENTITY_PROVIDER` (the `name`
   printed above) and `GCP_SERVICE_ACCOUNT` (the email). If one of them (or
   `CWS_PUBLISHER_ID`) is missing, `publish-chrome` stops with an error that
   names the missing variable.

Confirm: `gcloud iam service-accounts keys list --iam-account cws-publisher@<project>.iam.gserviceaccount.com --managed-by user`
prints nothing, and the dashboard lists the service account.

### 1.4 addons.mozilla.org

1. Create or sign in to an account at <https://addons.mozilla.org/developers/>.
   Turn on two-factor authentication for the Mozilla account.
2. Accept the developer agreement.
3. Create API credentials at <https://addons.mozilla.org/developers/addon/api/key/>.
   "JWT issuer" -> secret `AMO_JWT_ISSUER`, "JWT secret" -> secret
   `AMO_JWT_SECRET`.
4. Do not create the listing by hand. The first `publish-firefox` run creates
   the listed add-on `openmodheader@rajin.me` from
   `platforms/firefox/amo-metadata.json` (name from the manifest; summary,
   description, category `web-development`, homepage, license `MIT`, reviewer
   notes). Every later run sends the same metadata again.
   **`platforms/firefox/amo-metadata.json` is the source of truth for the
   listing text.** Edits made on the AMO website to these fields (summary,
   description, categories, homepage, license) are overwritten at the next
   release. Change them in that file with a PR.
   The workflow adds per-version **release notes** to a copy of the file in
   `$RUNNER_TEMP`: the tag, the full commit SHA, the workflow run URL, and the
   GitHub release URL (values from `build-info.json` in the package; the job
   fails if its commit is not the tagged commit).
5. Privacy policy: in the AMO developer hub, on the listing's edit page, set
   the privacy policy to the text of `PRIVACY.md` or a link to
   `https://github.com/Rajin9601/OpenModHeader/blob/main/PRIVACY.md`.
6. After the first run, on AMO add screenshots and (if wanted) a support
   email or URL.

Confirm: after the first release, <https://addons.mozilla.org/developers/addons>
shows OpenModHeader with the new version "Awaiting review" or "Approved".

---

## 2. GitHub settings

Do these after the repository is public (some settings exist only for public
repositories). `gh` commands below only **read** the setting, to confirm.

### 2.1 Actions

- Settings > Actions > General > **Workflow permissions**: "Read repository
  contents and packages permissions". Leave "Allow GitHub Actions to create
  and approve pull requests" off.
  Confirm: `gh api repos/Rajin9601/OpenModHeader/actions/permissions/workflow`
  -> `"default_workflow_permissions":"read","can_approve_pull_request_reviews":false`.
- Settings > Actions > General > **Approval for running fork pull request
  workflows from contributors**: "Require approval for all external
  contributors".
  Confirm: `gh api repos/Rajin9601/OpenModHeader/actions/permissions/fork-pr-contributor-approval`
  -> `"approval_policy":"all_external_contributors"`.
- Optional: Settings > Actions > General > **Actions permissions**: "Allow
  Rajin9601, and select non-Rajin9601, actions" and allow only
  `actions/*`, `google-github-actions/auth@*`, `zizmorcore/zizmor-action@*`,
  and "Require actions to be pinned to a full-length commit SHA".

### 2.2 Environment `store-publish`

Settings > Environments > New environment `store-publish`:

- **Required reviewers**: Rajin9601. Turn on "Prevent self-review" only if a
  second maintainer exists (otherwise you cannot approve your own release).
- **Deployment branches and tags**: "Selected branches and tags", add a
  **tag** rule `v*`. No branch rules.
- "Allow administrators to bypass configured protection rules": off.

Confirm: `gh api repos/Rajin9601/OpenModHeader/environments/store-publish --jq '{protection_rules, deployment_branch_policy}'`
shows a `required_reviewers` rule and `custom_branch_policies: true`;
`gh api repos/Rajin9601/OpenModHeader/environments/store-publish/deployment-branch-policies`
shows `{"name":"v*","type":"tag"}`.

### 2.3 Secrets and variables

| Name | Kind | Where | Needed for |
|---|---|---|---|
| `AMO_JWT_ISSUER` | secret | environment `store-publish` | publish-firefox |
| `AMO_JWT_SECRET` | secret | environment `store-publish` | publish-firefox |
| `CWS_EXTENSION_ID` | variable | repository | publish-chrome (job is skipped while empty) |
| `CWS_PUBLISHER_ID` | variable | repository | publish-chrome |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | variable | repository | publish-chrome |
| `GCP_SERVICE_ACCOUNT` | variable | repository | publish-chrome |

There is no Chrome secret. The CWS access token is made in the job by
Workload Identity Federation and is valid for 15 minutes.

`CWS_EXTENSION_ID` must be a **repository** variable because the job-level
`if:` is evaluated before the environment is loaded. The IDs and the provider
name are not secret.

Use `gh secret set NAME --env store-publish --repo Rajin9601/OpenModHeader`
and type or paste the value at the prompt (never put a secret on the command
line). Use `gh variable set NAME --repo Rajin9601/OpenModHeader --body <value>`
for variables.

Do **not** create any repository-level or organization-level secret. Pull
request workflows (`ci.yml`) never reference secrets, and environment secrets
are only given to jobs that run in `store-publish`, which only `v*` tags can
use.

Confirm: `gh secret list --repo Rajin9601/OpenModHeader` is empty;
`gh secret list --env store-publish --repo Rajin9601/OpenModHeader` lists the
secrets; `gh variable list --repo Rajin9601/OpenModHeader` lists the variables.

### 2.4 Tag ruleset (only the owner creates `v*` tags)

Settings > Rules > Rulesets > New tag ruleset:

- Name `release-tags`, enforcement **Active**.
- Target tags: include `v*`.
- Rules: **Restrict creations**, **Restrict updates**, **Restrict
  deletions**, **Block force pushes**.
- Bypass list: Repository admin (you). Nobody else.

Confirm: `gh api repos/Rajin9601/OpenModHeader/rulesets` lists
`release-tags` with `"target":"tag","enforcement":"active"`.

### 2.5 Branch protection for `main`

Settings > Rules > Rulesets > New branch ruleset `main`:

- Target: default branch. Enforcement Active.
- Restrict deletions, Block force pushes, Require linear history (optional).
- Require a pull request before merging; require review from Code Owners
  (`.github/CODEOWNERS`); dismiss stale approvals.
- Require status checks to pass: `Unit tests`, `Build, package, lint`,
  `zizmor (GitHub Actions security lint)`.
- Bypass list: Repository admin, if you want to merge your own PRs without a
  second reviewer.

Confirm: `gh api repos/Rajin9601/OpenModHeader/rules/branches/main` lists
`pull_request`, `required_status_checks`, `non_fast_forward`, `deletion`.

### 2.6 Security features

Settings > Advanced Security (Code security):

- **Private vulnerability reporting**: Enable.
  Confirm: `gh api repos/Rajin9601/OpenModHeader/private-vulnerability-reporting` -> `{"enabled":true}`.
- **Secret scanning** and **Push protection**: Enable (free for public
  repositories).
  Confirm: `gh api repos/Rajin9601/OpenModHeader --jq .security_and_analysis`
  shows `secret_scanning` and `secret_scanning_push_protection` `enabled`.
- **Dependabot alerts** and **security updates**: Enable. Version updates use
  `.github/dependabot.yml` (weekly, 7-day cooldown).

---

## 3. Release procedure

1. Branch, then bump `"version"` in **both** `platforms/chrome/manifest.json`
   and `platforms/firefox/manifest.json` (same value, higher than the last
   release; CWS rejects an upload with a version that is not higher).
2. Run locally: `npm test`, `scripts/check-version.sh vX.Y.Z`,
   `scripts/package.sh all`.
3. Open a PR. Wait for CI. Merge into `main`.
4. Tag the merge commit on `main` and push the tag:

   ```sh
   git switch main && git pull --ff-only
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

5. Actions > Release run: `build` and `github-release` finish without
   approval. Check the release page: two zips + `SHA256SUMS`, and an
   attestation link in the `build` job summary.
6. Optional check before approval:
   `gh release download vX.Y.Z --repo Rajin9601/OpenModHeader && gh attestation verify openmodheader-chrome-X.Y.Z.zip --repo Rajin9601/OpenModHeader`.
7. Click **Review deployments** > `store-publish` > **Approve and deploy**.
8. `publish-chrome` log ends with `publish state=PENDING_REVIEW` (or
   `PUBLISHED`). `publish-firefox` log ends with the AMO edit URL and
   "Waiting for approval ... skipped".
9. Check both dashboards later for the review result. When the versions are
   live, compare them with the release zips (README, "Verify a store build").

If a publish job fails after the other one passed, fix the cause and use
**Re-run failed jobs** on the same run (the same artifact is used). Do not
create a new tag for the same version.

To stop a release before approval: **Reject** the deployment. The GitHub
release stays; delete it by hand if wanted (`gh release delete vX.Y.Z`).

---

## 4. Checklist before the repository becomes public

- [ ] `git log -p | grep -nE "BEGIN (RSA|EC|OPENSSH) PRIVATE KEY|AKIA|ghp_|github_pat_|GOCSPX-|ya29\."`
      prints nothing (no secret in history). If something is found, rotate it
      and rewrite history **before** going public.
- [ ] `grep -rnE "/(Users|home)/[a-z]" --exclude-dir=.git --exclude-dir=node_modules .` prints nothing (no machine paths).
- [ ] `LICENSE` (MIT) has the right name and year.
- [ ] `README.md`, `SECURITY.md`, and `PRIVACY.md` are correct; store links are placeholders.
- [ ] No issue, PR, or commit message has private information.
- [ ] Settings > General > Features: turn off Wikis/Projects if not used.
- [ ] Make the repository public (Settings > General > Danger Zone).
- [ ] Then do section 2 (some settings need a public repository).
- [ ] Do section 1, then the first release (section 3) with `CWS_EXTENSION_ID`
      empty, then the manual first Chrome upload (1.2).
