# github-workflows

Reusable GitHub Actions workflows, in [`.github/workflows/`](.github/workflows). Each one documents
its options in its `inputs:`.

## Usage

```yaml
# .github/workflows/pr-title.yml
on:
  pull_request:
    types: [opened, edited, reopened, synchronize]
permissions:
  pull-requests: read
jobs:
  conventional:
    uses: iiriix/github-workflows/.github/workflows/conventional-pr-title.yml@v1
```

Keep this repository public, or allow access to it under *Settings → Actions → General → Access*.

## Syncing to repositories

Caller files live in `templates/`. [`sync.yml`](.github/workflows/sync.yml) pushes them with
[updatecli](https://www.updatecli.io/) to the repositories listed in
[`updatecli/values.yaml`](updatecli/values.yaml), as one auto-merged PR per repository. Files are
only added or overwritten, never deleted: remove retired files from target repositories by hand.

One-time setup:

1. A sync GitHub App with **Contents**, **Pull requests** and **Workflows** read and write,
   installed on the target repositories only.
2. Here: variable `SYNC_APP_CLIENT_ID` and secret `SYNC_APP_PRIVATE_KEY`.
3. In each target repository: enable **Allow auto-merge**, add a ruleset on `main` requiring the
   status checks (no required approvals), and ignore `iiriix/github-workflows` in `dependabot.yml`.

## Versioning

Every merge to `main` is released by [`release.yml`](.github/workflows/release.yml) from the
Conventional Commit PR titles (squash merge, title as commit message): it tags `vX.Y.Z`, moves the
floating `vX` tag that callers pin to, then runs the sync. A breaking change (`!`) starts a new
major: point the templates to the new `@vX` in the same PR.

## Development

```sh
docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.12 \
  .github/workflows/*.yml templates/*/workflows/*.yml
```
