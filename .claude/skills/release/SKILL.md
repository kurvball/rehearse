---
name: release
description: Release Rehearse, or hotfix a released line, the way RELEASING.md says. Use it when asked to release, cut a version, ship a fix to an older version, or check what the next release holds. It never edits package.json's version or CHANGELOG.md by hand, and never publishes to npm unless the NPM_PUBLISH switch is on.
---

# Release Rehearse

[RELEASING.md](../../../RELEASING.md) is the source of truth: read it before you act, and follow it step by
step. This skill is its short form.

## See what is waiting

```bash
git fetch origin --tags
pnpm exec changeset status --verbose
gh pr list --search "Version Packages in:title" --state open
```

The changesets in `.changeset/` are what the next release holds. The Version Packages pull request, when one
is open, shows the version and changelog section they make.

## Add a changeset (every pull request)

```bash
pnpm changeset add --patch @kurvball/rehearse -m "What changed, for the people who use Rehearse."
pnpm changeset --empty
```

`--minor` or `--major` as RELEASING.md's table says; `--empty` when no user would notice.

## Release from main

1. Make sure every pull request meant for this release is merged into `main`, each with its changeset.
2. Open the **Version Packages (main)** pull request. Read its diff: `package.json`'s new version and its
   `CHANGELOG.md` section. Fix wording on its branch if needed, never the version. If GitHub says it is
   behind `main`, wait for the Release workflow to rebuild it (or re-run that workflow) before merging.
3. Check its CI run passed (the Release workflow starts it). If none shows, start it:
   `gh workflow run ci.yml --ref changeset-release/main`.
   Then approve the `pull_request` run GitHub holds on it as `action_required`, since a bot opened it:
   `gh run list --branch changeset-release/main --event pull_request` names it, and
   `gh api -X POST repos/kurvball/rehearse/actions/runs/<run id>/approve` starts it. The ruleset waits for it.
4. Merge it with a merge commit: `gh pr merge <number> --merge`.
5. Watch the Release workflow on `main`. It tags `vX.Y.Z` and creates the GitHub Release with the tarball.
   Confirm: `gh release view vX.Y.Z`. If the run failed or was cancelled, re-run it: every step skips what is
   already done.

## Hotfix an older line

Only when `main` holds work that mustn't ship yet; otherwise release a patch from `main`.

1. `git switch -c release/<major>.x v<last tag of that line>`, then push it (or switch to it if it exists).
2. Fix on a branch off it, with a `patch` changeset, and merge a pull request **into `release/<major>.x`**.
3. Merge the **Version Packages (release/<major>.x)** pull request. The workflow tags and releases it, not
   marked latest; on npm, under the dist-tag `release-<major>.x`.
4. Bring the fix forward: a branch off `main`, `git cherry-pick` the fix's commit (it brings its changeset),
   a pull request into `main`. If everything waiting on `main` is a patch, its next version would be the
   one the hotfix took: raise one waiting changeset to `minor` before merging main's Version Packages pull
   request (RELEASING.md, "Hotfix", step 5).

## Never

- Never edit the version in `package.json` or `CHANGELOG.md` by hand, and never push a `v*` tag yourself
  while the workflow can run.
- Never change a `schema/v1/` shape: a new shape is a major release and a new schema in `schema/v2/`.
- Never turn on npm, or turn Pages off, on your own: those switches (`NPM_PUBLISH`, `DOCS_PAGES`) are the owner's.
