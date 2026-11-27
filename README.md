# github-workflows

Reusable GitHub Actions workflows and composite actions for releasing with
[Semantic Versioning](https://semver.org/) driven by
[Conventional Commits](https://www.conventionalcommits.org/), plus a pipeline that publishes
Firefox add-ons to [addons.mozilla.org](https://addons.mozilla.org/) (AMO).

The flow they implement:

```
branch ──► PR ──► CI + "Conventional PR title" check ──► squash merge to main
                                                              │
        release workflow on main ◄────────────────────────────┘
          plan     latest vX.Y.Z tag + commits since → next version (or stop: nothing to release)
          build    stamp version into manifest.json, lint + test, web-ext build
          release  signed "chore(release): vX.Y.Z [skip ci]" commit (manifest.json + CHANGELOG.md),
                   tag vX.Y.Z, GitHub release with the .zip attached
          amo      web-ext sign → submitted to AMO for review (environment-protected)
```

| Commit on main | Bump (≥ 1.0.0) | Bump (0.x) |
|---|---|---|
| `fix:`, `perf:`, `revert:` | patch | patch |
| `feat:` | minor | patch |
| `feat!:` / `BREAKING CHANGE:` footer (any type) | major | minor |
| `docs:`, `chore:`, `ci:`, `test:`, `refactor:`, `style:`, `build:` | none | none |

## Contents

| Path | Kind | What it does |
|---|---|---|
| `.github/workflows/conventional-pr-title.yml` | reusable workflow | Fails a PR whose title isn't a Conventional Commits header |
| `.github/workflows/firefox-addon-ci.yml` | reusable workflow | `npm ci`, lint + test, `web-ext build`, upload the package |
| `.github/workflows/firefox-addon-release.yml` | reusable workflow | The whole release above |
| `actions/next-version` | composite action | Next SemVer version + Markdown release notes (read-only) |
| `actions/conventional-title` | composite action | Validates a title (used by the PR title workflow) |
| `actions/update-changelog` | composite action | Prepends a release section to `CHANGELOG.md` |
| `actions/signed-commit` | composite action | Commits files through the GraphQL API: signed, and fails if the branch moved |
| `actions/amo-submit` | composite action | `web-ext sign` a built package, with release notes, to AMO |

The actions are generic (no Firefox specifics except `amo-submit`) and have no npm dependencies:
they run with the runner's own `node` (20 or later). Third-party actions are pinned to commit SHAs.

## Use it in a repository

```yaml
# .github/workflows/pr-title.yml
on:
  pull_request:
    types: [opened, edited, synchronize, reopened]
permissions: {}
jobs:
  pr-title:
    uses: iiriix/github-workflows/.github/workflows/conventional-pr-title.yml@v0.1
```

```yaml
# .github/workflows/release.yml
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
concurrency:
  group: release
  cancel-in-progress: false
jobs:
  release:
    uses: iiriix/github-workflows/.github/workflows/firefox-addon-release.yml@v0.1
    secrets:
      RELEASE_APP_CLIENT_ID: ${{ secrets.RELEASE_APP_CLIENT_ID }}
      RELEASE_APP_PRIVATE_KEY: ${{ secrets.RELEASE_APP_PRIVATE_KEY }}
      AMO_API_KEY: ${{ secrets.AMO_API_KEY }}
      AMO_API_SECRET: ${{ secrets.AMO_API_SECRET }}
```

See each workflow's `inputs:` for the options (Node version, commands, manifest/changelog paths,
`force-bump`, `dry-run`, AMO channel, environment and approval timeout...). Keep `concurrency`
with `cancel-in-progress: false`, so two merges never release at the same time.

## One-time setup in a calling repository

### 0. Access to this repository

Keep this repository **public**, or, if it's private, allow access under *Settings → Actions →
General → Access* ("Accessible from repositories owned by the user"). Otherwise callers can't load
its workflows and actions.

### 1. Merge settings

*Settings → General → Pull Requests*: allow **squash merging** only, with *Default commit message*
= **Pull request title** (or "title and description"). The PR title then becomes the commit that
decides the version, and the PR title check guards it. Optionally make the check required in the
branch ruleset.

### 2. GitHub App for the release commit (`RELEASE_APP_CLIENT_ID`, `RELEASE_APP_PRIVATE_KEY`)

The release commits the new version back to `main`. A GitHub App does that instead of
`GITHUB_TOKEN` or a personal token because it can be put on the ruleset's bypass list, its token
expires after an hour, and its API commits are signed by GitHub.

1. *Settings → Developer settings → GitHub Apps → New GitHub App* (on your account).
   Name it e.g. `iiriix-release-bot`, untick *Webhook → Active*, and grant
   **Repository permissions → Contents: Read and write** (nothing else).
   *Where can it be installed*: only this account.
2. On the app page: note the **Client ID**, then *Generate a private key* (downloads a `.pem`).
3. *Install App* → choose the repositories that release with it.
4. In each repository, *Settings → Secrets and variables → Actions → New repository secret*:
   `RELEASE_APP_CLIENT_ID` = the Client ID, `RELEASE_APP_PRIVATE_KEY` = the whole `.pem` file.
5. If `main` (or tags) are protected by a ruleset, add the app to the ruleset's **Bypass list**,
   otherwise the release commit and tag are rejected.

### 3. AMO credentials (`AMO_API_KEY`, `AMO_API_SECRET`)

1. Sign in to AMO with the account that owns the add-on and open
   <https://addons.mozilla.org/developers/addon/api/key/>. Generate credentials:
   the *JWT issuer* is the key, the *JWT secret* is the secret.
2. *Settings → Environments → New environment* named **`addons.mozilla.org`** (the
   `amo-environment` input). Restrict *Deployment branches* to `main`, and optionally add yourself as
   a *Required reviewer* to approve each AMO submission by hand.
3. Add `AMO_API_KEY` and `AMO_API_SECRET` as **environment secrets** there. Only the AMO job can read
   them. (Repository secrets with the same names also work, but are visible to every job.)

The add-on must already exist on AMO (first upload by hand), or pass `amo-metadata-file` with the
listing metadata AMO requires for a new add-on. The package `web-ext build` makes is what goes to
AMO; with `amo-approval-timeout: "0"` (default) the job ends once AMO accepted the upload, and the
review happens on AMO.

### 4. First release

Without a version tag the version in `manifest.json` is the starting point, and every commit in
history counts. To start clean, tag the commit of the version already on AMO, e.g.
`git tag v1.1.0 <sha> && git push origin v1.1.0`.

## Re-runs and failures

* Each stage is a separate job: use *Re-run failed jobs*. A re-run of `release` reuses a release
  commit that already landed and skips an existing GitHub release; `amo` can be retried alone.
* If `main` moved on while a release was running, the release commit fails on purpose (it would
  otherwise tag code that wasn't built and tested). The run for the newer push releases everything.
* `dry-run: true` (e.g. from *Run workflow*) only plans and builds, on any branch.

## Versioning of this repository

This repository releases itself with the same `next-version` action
(`.github/workflows/release.yml`): `vX.Y.Z` tags plus a floating tag callers pin to: **`v0.N`**
while below 1.0.0 (a breaking change bumps N), `vN` from 1.0.0. Pin `@v0.1` to get fixes, or a
commit SHA for full immutability (Dependabot can bump either).

The reusable workflows call the actions as `iiriix/github-workflows/actions/<name>@v0.1` (a reusable
workflow can't use `./` paths: those resolve to the caller's checkout). When a release moves to a new
floating tag, update those references in the same PR; CI and the release workflow check they agree.

## Development

```sh
npm test                                  # unit tests (node --test, no dependencies)
docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.12
```
