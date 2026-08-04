# Branching, Baselines, And Releases

The repository uses a protected-main workflow:

```text
feature/<short-name>
        ↓ pull request + CI
       dev
        ↓ release pull request + CI
       main
        ↓ annotated baseline tag
baseline-YYYY-MM-DD
```

## Branch responsibilities

- `main` is the last reviewed, releasable application state. Do not develop directly on it.
- `dev` is the integration branch for future development.
- `feature/<short-name>` and `fix/<short-name>` branches start from `dev` and contain one coherent change.
- `baseline-YYYY-MM-DD` tags are immutable recovery points on verified `main` commits.

## Start work

```sh
git switch dev
git pull --ff-only
git switch -c feature/short-description
bun run doctor
```

Make small commits, then run:

```sh
bun run verify
git diff --check
git status --short
```

Push the feature branch and open a pull request into `dev`. GitHub Actions must report **Quality gate** as successful before merge.

## Release to main

1. Confirm `dev` contains only intended, reviewed changes.
2. Open a pull request from `dev` to `main`.
3. Require the **Quality gate** check and at least one approving review.
4. Merge without bypassing failed or pending checks.
5. Pull the updated `main` branch locally.
6. Run `bun run verify` once more if the merge resolution changed files.
7. Create an annotated baseline tag:

```sh
git tag -a baseline-YYYY-MM-DD -m "Verified main baseline"
git push origin baseline-YYYY-MM-DD
```

If more than one release occurs on the same day, append a sequence such as `baseline-YYYY-MM-DD.2`.

## CI quality gate

`.github/workflows/ci.yml` runs for:

- pull requests targeting `dev` or `main`;
- pushes to `dev` or `main`; and
- manual workflow dispatches.

The single required **Quality gate** job:

1. checks out the repository;
2. installs Bun 1.3.5 and locked dependencies;
3. runs the maintainer doctor;
4. type-checks the TypeScript sources;
5. rebuilds browser artifacts;
6. fails when generated artifacts were not committed;
7. runs all unit tests; and
8. runs the complete headless-Chrome browser suite.

CI identifies and blocks issues; it does not rewrite application code automatically. Fix a failure on the source branch, run the same command locally, and push the correction so the gate runs again.

## Required GitHub settings

Configure a branch ruleset for `main`:

- require a pull request before merging;
- require at least one approval;
- dismiss stale approvals when new commits are pushed;
- require the **Quality gate** status check;
- require the branch to be up to date before merging;
- block force pushes and deletion; and
- include administrators unless emergency policy explicitly permits bypass.

Apply the same status-check and force-push protections to `dev`; an approval requirement on `dev` is recommended when more than one maintainer contributes.

## Recovery

Do not move or overwrite a baseline tag. To inspect or run an older baseline:

```sh
git switch -c recovery/baseline baseline-YYYY-MM-DD
bun ci
bun run verify
```

To undo a merged regression while retaining history:

```sh
git switch main
git pull --ff-only
git switch -c fix/revert-regression
git revert <bad-commit>
bun run verify
```

Open the revert as a pull request rather than force-updating `main`.
