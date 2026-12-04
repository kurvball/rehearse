---
title: Protect a command's JSON output
description: Compare what a command prints with --json on the base and on the head, so a shape change fails CI unless a changeset announces it. The recipe every Kurvball tool follows for its contract scenarios.
type: recipe
---

Make a change to what a command prints with `--json` fail its pull request, unless the change says it meant it.

A tool whose JSON other tools, agents or CI jobs read has a contract: its schema says the shape, and a reader trusts
it. A file scenario runs the command on each side and compares the JSON by path, so a field that appears, goes, or
changes type shows as a difference. Every Kurvball tool protects its JSON this way, and Rehearse does it on itself.

## Write one scenario per command

Each scenario runs that side's own build of the command, never an installed copy, and writes what it prints into
`{{output}}`. Give the command fixed input: a fixture, not live state, so the only difference left is the change.

```yaml title="contracts/status.rehearse.yaml"
name: The status, as acme status --json prints it
describe: What a CI job reads after every deploy. A field that changes here changes for every reader of status.schema.json.
covers: ['src/commands/status.ts']
contract: true
run: node src/cli.ts status --manifest test/fixtures/acme.yaml --json > {{output}}/status.json
output:
  file: status.json
  layout: json
setAside:
  keys: ['^ms$', '^version$']
```

- `run` runs in each checkout. A command that exits 1 to say "not ok" still printed its answer: end the line with
  `|| test $? -eq 1`, so only a crash fails the scenario.
- `covers` names the files that make the output, so [`rehearse list --affected`](/concepts/affected/) reaches the
  scenario when they change.
- `contract: true` keeps an edit to the scenario from counting as a statement of intent. Without it, a change that
  alters the output and edits the scenario in the same pull request is "changed and said so" by the edit alone. With
  it, the change still needs a `rehearse:` line in its changeset, and so does an edit that blanks the output, a new
  `setAside` rule in `rehearse.yaml`, or renaming or deleting the scenario. See
  [Comparing](/concepts/comparing/).
- A command that needs a git repository gets one built in `{{output}}`, with fixed author, committer and dates, so its
  commits have the same hash on every run. Rehearse's
  [`scenarios/shop-repository.mjs`](https://github.com/kurvball/rehearse/blob/main/scenarios/shop-repository.mjs)
  does that in twenty lines.

## Point the manifest at them

```yaml title="rehearse.yaml"
base: main
prepare: pnpm install --frozen-lockfile --prefer-offline
scenarios:
  files: ['contracts/*.rehearse.yaml']
```

`prepare` runs once in each base checkout, so the base side has its own dependencies and build. See
[prepare](/reference/manifest/#prepare).

## Set aside what changes every run

The `json` layout already sets aside ids, times and opaque values. What else changes every run, or with every
release, needs a rule in the scenario's `setAside`.

| What changes                                     | By default | Rule                                 |
| ------------------------------------------------ | ---------- | ------------------------------------ |
| UUIDs and ULIDs, values under `id` or `…Id` keys | set aside  |                                      |
| ISO date-times, numbers under `…At` keys         | set aside  |                                      |
| tokens, cursors, etags and other opaque values   | set aside  |                                      |
| a duration, such as `ms`                         | compared   | `keys: ['^ms$']`                     |
| the tool's own version                           | compared   | `keys: ['^version$']`                |
| a scratch folder's name inside a path            | compared   | `values: ['\.rehearse/runs/[^/]+/']` |
| a version inside text, such as help              | compared   | `values: ['acme \d+\.\d+\.\d+']`     |
| a field a rule would set aside, but you protect  | —          | `keep: ['$.expiresAt']`              |

`keys` are regular expressions over JSON keys, `values` over text, and `keep` names JSON paths. Set the version
aside: a release pull request changes it and adds no changeset, so nothing could announce it. To find what varies,
run the scenario twice with `rehearse run <id> --json` and compare the two `observed` outputs.

## See a shape change fail

On a branch that adds `total` to `rehearse list --json`, the comparison fails.

```text title="Terminal"
$ rehearse compare --base main --announce-from changesets 'scenarios/*.rehearse.yaml'
2 as on the base · 1 changed without saying so

changed without saying so:
  The shop's scenarios are read and listed  (scenarios/list.rehearse.yaml)
    list.json $.total: (absent) → 8

unannounced, by what changed:
  list.json $.total — in 1 scenario

19 ids, times and opaque values were set aside before comparing.
```

It exits 1.

## Announce it in the changeset

The change meant it, so its changeset says so: below the summary, an `announce` block names the scenario. See
[The changeset as intent](/reference/changesets/).

````md title=".changeset/list-counts.md"
---
'@kurvball/rehearse': minor
---

`rehearse list --json` says how many scenarios it found, in `total`.

```announce
rehearse: scenarios/list.rehearse.yaml
```
````

Compare again. The difference is still shown, now as said, with the changeset's words, and it exits 0.

```text title="Terminal"
$ rehearse compare --base main --announce-from changesets 'scenarios/*.rehearse.yaml'
2 as on the base · 1 changed and said so (1 announced)

changed and said so:
  The shop's scenarios are read and listed  (scenarios/list.rehearse.yaml) — announced: `rehearse list --json` says how many scenarios it found, in `total`.
    list.json $.total: (absent) → 8
```

A new field is a minor release, and a field removed, renamed or retyped a major one, with a new schema version. The
comparison shows the change; the changeset's bump says what kind it is.

## Run it in CI

Add the comparison to the job that checks every pull request. It needs the whole history, so `origin/main` is there to
check out as the base.

```yaml title=".github/workflows/ci.yml"
- uses: actions/checkout@v5
  with:
    fetch-depth: 0
# … install, build, test …
- name: The JSON contracts, compared with the base
  if: github.event_name != 'push'
  run: pnpm exec rehearse compare --base origin/${{ github.base_ref || 'main' }} --announce-from changesets 'contracts/**'
- if: always() && github.event_name != 'push'
  run: pnpm exec rehearse down --all
```

Naming the scenarios (`'contracts/**'`) keeps the step to the contracts, even when the repository has other scenarios.

## See it on Rehearse

Rehearse protects its own JSON and help this way, and its CI runs the comparison on every pull request.

| Scenario                                                                                                            | Protects                                                                           |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [`scenarios/list.rehearse.yaml`](https://github.com/kurvball/rehearse/blob/main/scenarios/list.rehearse.yaml)       | `rehearse list --json`, on the shop fixture's change                               |
| [`scenarios/compare.rehearse.yaml`](https://github.com/kurvball/rehearse/blob/main/scenarios/compare.rehearse.yaml) | `rehearse compare --json`, with every verdict; `ms` and the run's folder set aside |
| [`scenarios/help.rehearse.yaml`](https://github.com/kurvball/rehearse/blob/main/scenarios/help.rehearse.yaml)       | every command's `--help`, with the version set aside                               |

The step is in [`.github/workflows/ci.yml`](https://github.com/kurvball/rehearse/blob/main/.github/workflows/ci.yml).
