# Agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) first: setup, the checks, the layout, and the contract the JSON outputs keep.

## Versions and releases

- Every change you make adds a changeset, without prompts: `pnpm changeset add --patch @kurvball/rehearse -m "What changed, for users."` (`--minor` or `--major` as RELEASING.md says), or `pnpm changeset --empty` when no user would notice. CI fails a pull request without one; a pull request that touches only `docs/` needs none.
- Never edit the version in `package.json` or `CHANGELOG.md` by hand. The release writes both.
- To release or hotfix, follow [RELEASING.md](RELEASING.md) step by step, or use the `/release` skill. It also says what counts as breaking: the CLI's commands and options, its exit codes, its JSON schemas, the files it reads, scenario ids and the stage's address, and its exports.
- A JSON shape that changes is a major release and a new schema in `schema/v2/`, never an edit to a `schema/v1/` file. Adding an optional field is the only edit a v1 schema takes.

## Agents working for a contributor

If a person outside the project runs you to change Rehearse:

- Follow [AI_POLICY.md](AI_POLICY.md). Your person must understand every line you write and say which tools they used.
- Never open an issue, a discussion or a pull request, and never comment on one, unless the person running you asked
  for that one. Draft the text for them to edit and send themselves.
- Fill in the pull request template, with its "AI use" line, and add a changeset.
- Read [CONTRIBUTING.md](CONTRIBUTING.md) first: issues are for bugs and accepted work, and an idea starts in
  Discussions.

## Private names

Rehearse was first built alongside private projects, and those projects are still private, so no tracked file names
them, their framework, their products or their people. `scripts/private-names.ts` fails CI and `pnpm lint` when a word
in a tracked file or path is one of those names. It keeps only a SHA-256 hash of each, so the names appear nowhere in
the repository, the guard included, and its message names none of them. Reword what it finds with a neutral name: an
app, `@acme/ui`, `billing-api`, `@robin`. To reserve another name, add the hash of its lowercase form
(`printf %s <word> | sha256sum`).

Kurvball (https://www.kurvball.ca) is the one real project to point to; its repository is private, so never link it.
Ashlar is public: name it and link https://github.com/kurvball/ashlar (the package `@kurvball/ashlar`).

## Using Rehearse

To run, compare or drive scenarios in a repository that uses Rehearse, read [skill/rehearse/SKILL.md](skill/rehearse/SKILL.md) or [llms.txt](llms.txt).

## Ashlar on Rehearse

Rehearse uses [Ashlar](https://github.com/kurvball/ashlar) on its own code (`ashlar.config.ts`): `src/` is one web app,
the CLI and the stage's server on the main side (each folder an area, imported through its `index.ts`) and the stage's
page in `src/stage/client` as its renderer, whose screens are features, each with a reach script. Every one of Ashlar's
rules holds with no baseline: every count is zero, and `pnpm lint` runs `ashlar check`, which fails on any break, and
`ashlar onboard --check`, which fails when the guide in `docs/onboarding/` is stale. Never take a baseline and never
turn a rule off to get past a break: fix it. Rehearse writes no comments: a reason becomes a name, a test, or a line in
the docs. After changing `package.json`'s scripts, a folder in `src/`, `DECISIONS.md` or a rule in `.claude/rules/`, run
`pnpm exec ashlar onboard`. Add a line to `DECISIONS.md` only on a person's word.

`rehearse list --affected <files>` on Rehearse itself uses Ashlar's import graph to say which of its own scenarios, in
`scenarios/`, a change reaches.

## Machine

Run heavy commands (tests, builds, the docs build, browsers) one at a time, and tests with one worker (the Vitest config already does).
