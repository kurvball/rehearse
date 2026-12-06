# Releasing Rehearse

Rehearse releases with [Changesets](https://github.com/changesets/changesets). Each pull request carries a small
file saying what it changes and how much; a release gathers those files into a version and a changelog
section. Nobody edits the version in `package.json` or `CHANGELOG.md` by hand.

**Why changesets, and not a changelog edited in each pull request:** several agent sessions work on Rehearse at
once. When each one adds its line under the same `## [Unreleased]` heading, every merge after the first
conflicts. A changeset is a file of its own in `.changeset/`, so parallel pull requests never touch the same
lines.

## What a release is

- **A version** follows [semantic versioning](https://semver.org/spec/v2.0.0.html): `major.minor.patch`.
- **A tag** `vX.Y.Z` on the commit that holds that version.
- **A GitHub Release** for the tag, its notes the version's section of `CHANGELOG.md`, with the package's
  tarball (`kurvball-rehearse-X.Y.Z.tgz`, what `pnpm pack` makes) attached.
- **The docs** on GitHub Pages, at https://rehearse.kurvball.ca, built from the release's tag.
- **npm**, as `@kurvball/rehearse` with provenance, through trusted publishing: written, switched off until the
  package is linked; see [Switches](#switches).

The private docs package, `rehearse-docs`, is never versioned or tagged (`ignore` in `.changeset/config.json`).

## What counts as breaking

Agents, CI gates and tools such as Ashlar read Rehearse only through what it prints, how it exits and the files it reads,
so these are Rehearse's public API:

- **The commands and their options**: `rehearse init`, `check`, `services`, `keys`, `people`, `worlds`, `list`,
  `up`, `down`, `run`, `compare`, `announce`, `drive`, `record`, `stage`, `open`, `clean`, `validate` and `mcp`, every
  flag each one takes, and the global `--json`, `--manifest` and `--help`.
- **The MCP tools and their arguments**: the tools `rehearse mcp` serves (`list`, `compare`, `drive` and `announce`),
  each argument each one takes, and what each answers, which is its command's JSON.
- **The GitHub Action** (`action.yml`): its inputs and outputs, and what it does with them.
- **The exit codes**: 0 when it did what was asked (for `compare`, the comparison is ok), 1 when it failed, 2 for
  usage; 130 or 143 when stopped.
- **The JSON outputs**, as `schema/v1/*.schema.json` describes them.
- **The files it reads**: `rehearse.yaml`, `*.flow.yaml`, `*.rehearse.yaml` and announcements; and the keys the manifest
  names, from 1Password's `op` and this computer's key store, under the service `rehearse` and each key's name.
- **Scenario ids** (`file#name`) and **the stage's address** (`?s=<id>`), which pull requests link to.
- **The exports** of `@kurvball/rehearse`, `@kurvball/rehearse/worlds` and `@kurvball/rehearse/schema/v1/*`.

| Change                                                                                                                                                                                                          | Bump      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| A command, flag, MCP tool or tool argument, manifest key, export or output field removed or renamed; an exit code that means something else; a field's type or meaning changed; a file that read before refused | **major** |
| A new command, flag, MCP tool, optional tool argument, manifest key, export, optional output field, or value of an open string field                                                                            | **minor** |
| A fix that keeps every shape and meaning, or a runner that sees more (its version goes up, and cached baselines run again)                                                                                      | **patch** |

A JSON shape that changes is a major release **and a new schema file**: `schema/v1/comparison.schema.json` stays
as it is, and the new shape is `schema/v2/comparison.schema.json`, with the output's `v` raised to 2. Never edit a
v1 schema to change a shape; adding an optional field is the only edit a v1 schema takes. (Ashlar names its
versions `schema/<name>.v1.json`; Rehearse versions its schemas by folder, `schema/v1/`, as it published them in
0.1.0. The rule is the same.)

## Every pull request

1. Make the change on its own branch. A new command, flag or schema gets its entry in `docs/reference/` with
   `added: unreleased`: the docs build refuses one without it, and the release fills in the version.
2. Add a changeset. Without prompts, as an agent does:

   ```bash
   pnpm changeset add --patch @kurvball/rehearse -m "rehearse list --affected names the package a change reaches."
   ```

   `--minor` or `--major` instead of `--patch`, as [What counts as breaking](#what-counts-as-breaking) says. The
   message is what users read in the changelog: say what changed for them. It writes
   `.changeset/<random-name>.md`, which you commit with the change. A person can run `pnpm changeset` and answer
   its questions instead.

   A change no user would notice (tests, CI, the release machinery) still needs one, empty:

   ```bash
   pnpm changeset --empty
   ```

   A pull request that touches only `docs/` needs none: the docs package is never released. Empty changesets
   make no release: while only empty ones wait, the Release workflow opens no Version Packages pull request
   ("All changesets are empty").

3. Open the pull request. CI runs `changeset status --since=origin/<base>` and fails when the pull request
   has no changeset.

You can also write the file by hand:

```markdown
---
'@kurvball/rehearse': minor
---

`rehearse list --affected` names the package a change reaches.
```

## Release from `main`

1. **Merge pull requests into `main` as usual.** On every push to `main`, the Release workflow
   (`.github/workflows/release.yml`) looks at `.changeset/`. While changesets are waiting, it opens or updates
   one pull request, **Version Packages (main)**, from the branch `changeset-release/main`. That pull request
   runs `pnpm release:version`: `changeset version` raises `package.json`, writes the new section into
   `CHANGELOG.md` and deletes the changesets, then `scripts/changelog.ts` puts the section under the
   changelog's introduction and adds its release date beneath its `## X.Y.Z` heading, and
   `docs/scripts/since.ts` turns every "Added in: unreleased" in the docs' reference into the new version, and
   Prettier formats what changed, since a shorter version can leave a table out of line.
2. **Read the Version Packages pull request.** Its diff is the release: the new version and its changelog
   section. Edit the changelog wording on that branch if it needs it. Check that GitHub doesn't call it
   behind `main`: the workflow rebuilds it on every push to `main`, so a pull request that is behind means
   that run is still going or failed. Wait for it, or re-run it, rather than merging a release that lacks the
   newest changes.
3. **Wait for its checks.** A pull request that a workflow opens with `GITHUB_TOKEN` starts no workflow by
   itself, so the Release workflow starts CI on it with `gh workflow run ci.yml --ref changeset-release/main`
   right after it opens or updates the pull request. The run shows on the pull request's commit. No personal
   token is needed. GitHub also lists a `pull_request` run on that pull request, held as `action_required` with
   no jobs, because a bot opened it. The ruleset on `main` counts it as a pending check, so approve it once you have
   read the diff: `gh api -X POST repos/kurvball/rehearse/actions/runs/<run id>/approve` (or **Approve and run** on
   the pull request). It then runs the same checks, and the pull request can merge.
4. **Merge it** with a merge commit. The push to `main` runs the Release workflow again. With no changesets
   left, it runs `pnpm release:publish` (`scripts/release.ts`), which:
   - stops with an error if the tag `vX.Y.Z` exists on another line (a release branch already shipped that
     version): add a changeset so this branch gets the next one;
   - packs the tarball;
   - tags the commit `vX.Y.Z` and pushes the tag, unless it is there;
   - creates the GitHub Release with the version's changelog section as its notes and the tarball attached,
     marked as the latest release, unless it exists;
   - publishes to npm only when that switch is on, under the dist-tag `latest`, unless that version is there;
   - writes the tag to the file `CHANGESETS_OUTPUT` names, as a `git-tag` event, which is how the Changesets
     action learns that something was released (its `published` output);
   - then, from `main` and while `DOCS_PAGES` is `true`, the Release workflow's `docs` job calls `docs.yml` with
     the new tag, which builds the docs from it and deploys them to GitHub Pages.

Each step skips only itself when it is already done, so **a release that fails halfway is finished by
re-running the Release workflow** on the Version Packages merge commit (Actions › Release › Re-run jobs). Do
the same if a run on that commit was cancelled.

To see what a release would do without doing it, from a checkout of the merged commit:

```bash
node scripts/release.ts --dry-run
```

## Hotfix

**If `main` holds nothing you need to hold back**, a hotfix is an ordinary patch release: fix it on a branch,
add a `patch` changeset, merge, then merge the Version Packages pull request. Done.

**If `main` holds unreleased work that mustn't ship yet** (a major change waiting, for instance), fix the
released line on its own branch:

1. Branch from the last tag of that line, named for its major version:

   ```bash
   git fetch --tags
   git switch -c release/1.x v1.0.2
   git push -u origin release/1.x
   ```

   If `release/1.x` already exists, use it: `git switch release/1.x && git pull`.

   A line cut from a tag before the pipeline came in has no release pipeline yet. Bring it in first, in a pull request into
   `release/1.x`: `git cherry-pick` the commits that added it (`git log --oneline -- RELEASING.md` names
   them).

2. Fix it on a branch off `release/1.x`, with a `patch` changeset, and open the pull request **into
   `release/1.x`**. CI runs on it, and checks the changeset against `release/1.x`.
3. Merge it. The Release workflow runs on `release/1.x` as it does on `main`: it opens **Version Packages
   (release/1.x)** from `changeset-release/release/1.x` into `release/1.x`, and starts CI on it.
4. Merge that pull request. The workflow tags `v1.0.3` and creates its GitHub Release, **not** marked as the
   latest (`--latest=false`), so `main`'s newest release keeps that place. When npm is on, it publishes under
   the dist-tag `release-1.x`, never `latest` (npm refuses a dist-tag such as `v1` that reads as a version
   range).
5. Bring the fix forward to `main`: open a pull request from a branch off `main` that cherry-picks the fix's
   commit (not the version commit):

   ```bash
   git switch -c forward/fix-name main
   git cherry-pick <the fix's commit>
   ```

   Keep the changeset the cherry-pick brought with it; add one only if it brought none.

   Changesets makes one bump from every changeset waiting, so two patches still make one patch. If `main` has
   not released since the line was cut and everything waiting on it is a patch, its next Version Packages
   pull request shows the very version the hotfix took (`1.0.3`), and the release would stop with the "exists
   on another line" error. Before merging that pull request, raise one waiting changeset to `minor` (edit its
   front matter on `main`), so `main` ships `1.1.0`. If it was merged anyway, nothing was tagged: add a
   changeset and the next Version Packages pull request moves past the taken version.

   `main` then ships the fix in its next release, and `CHANGELOG.md` on `main` gains that release's section;
   the hotfix's own section stays on `release/1.x` and in its GitHub Release.

## Switches

Both are written into the Release workflow and off until their repository variable says otherwise. Going
public means flipping them, nothing more.

### npm

Rehearse publishes to npm as `@kurvball/rehearse` through npm's
[trusted publishing](https://docs.npmjs.com/trusted-publishers): the Release workflow proves who it is to npm with a
short-lived OpenID Connect token, so no npm token is stored anywhere, and every version carries a provenance statement
that ties it to the commit and the workflow run that built it. `scripts/release.ts` runs
`npm publish <tarball> --tag <dist-tag> --access public --provenance`; the release job has `id-token: write` and npm
11.5.1 or later. Publishing stays off until the repository variable `NPM_PUBLISH` is `true`.

It is on: 1.2.1 was published once with a token, and 1.3.0 was the first through trusted publishing, which npm records
as published by GitHub Actions with a `trustedPublisher`. For another package, or to set it up again, the package's
owner on npmjs.com:

1. **Links the package to this workflow.** On npmjs.com, the package `@kurvball/rehearse`, then **Settings › Trusted
   publishing**: add a GitHub Actions publisher with the organization `kurvball`, the repository `rehearse`, the
   workflow `release.yml`, and no environment.
2. **If npm only links a package that already exists**, publishes the first version once with a token: create a
   granular access token that may publish `@kurvball/rehearse` in the `@kurvball` scope, add it as the repository secret
   `NPM_TOKEN`, set `NPM_PUBLISH` = `true`, and re-run the Release workflow on the latest Version Packages merge (it
   publishes that version, with provenance). Then link the package as in step 1, and delete both the secret and the
   token: from then on, trusted publishing needs neither.
3. **Sets the repository variable `NPM_PUBLISH` = `true`,** if it isn't already, and re-runs the Release workflow on
   the latest Version Packages merge to publish the version that is out but not yet on npm. Each later release
   publishes on its own.

A release from `main` publishes under the dist-tag `latest`; one from a `release/*` branch under `release-<major>.x`.
A user then installs it with `pnpm add -D @kurvball/rehearse`, pins a version with `@kurvball/rehearse@1.2.1`, or a
line with `@kurvball/rehearse@^1`, and can check where it came from with `npm audit signatures`.

### The docs on GitHub Pages

They are on: https://rehearse.kurvball.ca, Pages with GitHub Actions as its source, the custom domain
`rehearse.kurvball.ca`, and the repository variable `DOCS_PAGES` = `true`. To switch them on for another repository:

1. Turn Pages on with GitHub Actions as its source: `gh api -X POST repos/<owner>/<repo>/pages -f build_type=workflow`
   (or **Settings › Pages › Source: GitHub Actions**). Pages needs a public repository, or GitHub Pro for a private one.
2. Give it its domain, if it has one: `gh api -X PUT repos/<owner>/<repo>/pages -f cname=<domain>` (or **Settings ›
   Pages › Custom domain**), and turn on **Enforce HTTPS** once the certificate is issued.
3. Add the repository variable `DOCS_PAGES` = `true`.
4. Deploy the latest release's docs once: `gh workflow run docs.yml`.

`.github/workflows/docs.yml` deploys them. It builds the docs from a tag, a branch or a commit (its `ref` input; empty
means the latest release), with the Pages address (`DOCS_SITE`) and path (`DOCS_BASE`, such as `/rehearse`), and
deploys `docs/dist`. Two things run it:

- **A release from `main`**: the Release workflow's `docs` job calls it with the new tag, so the site always shows
  what was last released.
- **You, at any time**, to deploy without a release, for a fix to the docs alone:

  ```bash
  gh workflow run docs.yml
  gh workflow run docs.yml -f ref=v1.0.2
  ```

  Run it from `main` (the default): the `github-pages` environment deploys only from the default branch.

At `rehearse.kurvball.ca` the site is served at the root, so `DOCS_BASE` is empty. The build still works for a site
served under a path, such as `/rehearse/` on `kurvball.github.io`: `docs/scripts/build.mjs` gives Astro the base and
moves every root link the pages write under it once the site is built. Either way it then checks every internal link
and asset of the built site: each must lead to a file, and each `#anchor` to an id on its page, or the build fails. CI
builds the docs both ways, at `/` and under `/rehearse`.

## Repository settings the workflow needs

- **Settings › Actions › General › Workflow permissions: "Allow GitHub Actions to create and approve pull
  requests"**, so the Release workflow can open the Version Packages pull request. It is on for `kurvball/rehearse`;
  the default token stays read-only. Without
  it, the workflow's first step fails on a push that carries changesets, and a person makes the Version Packages
  pull request by hand (see [Without the workflow](#without-the-workflow)).
- Nothing else: the workflow uses `GITHUB_TOKEN` only.

## The same pipeline as Ashlar

[Ashlar](https://github.com/kurvball/ashlar) releases the same way, from the same files: `.changeset/`,
`.github/workflows/release.yml`, the changeset check in `ci.yml`, `scripts/changelog.ts`, `scripts/release.ts`,
this file, `AGENTS.md` and the `/release` skill. Where Rehearse differs:

- Its schemas are versioned by folder (`schema/v1/`, then `schema/v2/`), not by file name (`schema/<name>.v1.json`).
- Its docs build is `docs/scripts/build.mjs`: it also syncs the changelog, `llms.txt` and `SKILL.md` in, and fails
  on a broken internal link.
- Its first release through the pipeline is 1.0.0. Versions 0.1.0 to 0.5.0 were never tagged.

## Without the workflow

If the workflow can't run, a person can do the same by hand from a clean checkout of the branch:

```bash
pnpm release:version
git commit -am "Version Packages (main)" && git push
pnpm release:publish
```

`release:publish` needs `gh` signed in, with the right to push tags and create releases.
