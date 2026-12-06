---
added: 1.5.0
json: announce
words:
  scenario:
    added: 1.5.0
    default: every scenario
    says: 'With `--draft`, the scenarios to compare: ids, or globs over ids, as `compare` takes them.'
flags:
  draft:
    added: 1.5.0
    default: off
    says: Compares, as `compare` does, and proposes one entry for each scenario that changed without saying so.
  affected:
    added: 1.5.0
    default: off
    says: With `--draft`, compares only the scenarios the change reaches, as [`compare --affected`](#compare) does.
  base:
    added: 1.5.0
    default: the manifest's `base`
    says: The base. Without `--draft`, only `--announce-from changesets` reads it, to find the changesets the change adds.
  head:
    added: 1.5.0
    default: this checkout as it is now, uncommitted changes included
    says: The head.
  base-repository:
    added: unreleased
    default: each repository at its `base`
    says: With `--draft`, the base of [another repository](/reference/manifest/#repositories), as `billing=v2.3.0`. Once for each repository.
  head-repository:
    added: unreleased
    default: each repository at its `base`
    says: With `--draft`, the head of another repository, as `billing=feature-x`, a ref or a folder. Once for each repository.
  announce:
    added: 1.5.0
    default: '`.rehearse/announce.yaml` beside `rehearse.yaml`, when it is there'
    says: The announcement to read, relative to the current folder.
  announce-from:
    added: 1.5.0
    says: Also reads the announcements that changesets carry, as [`compare`](#compare) does. `changesets` is its one value.
  said:
    added: 1.5.0
    says: Counts a scenario (an id or a glob) as announced, with the line “Said on the command line.”
  world:
    added: 1.5.0
    default: each scenario's own
    says: With `--draft`, runs every scenario from this world.
  as:
    added: 1.5.0
    default: each scenario's own
    says: With `--draft`, runs every scenario as this person.
  real:
    added: 1.5.0
    says: With `--draft`, uses the real dependency in place of that stand-in, on both sides.
  fresh:
    added: 1.5.0
    default: off
    says: "With `--draft`, doesn't read the cache: both sides run again."
  parallel:
    added: 1.5.0
    default: 1, one thing at a time
    says: With `--draft`, runs up to this many groups of scenarios at once, as [`compare --parallel`](#compare) does.
  format:
    added: 1.5.0
    default: yaml
    says: "What it prints without `--json`: `yaml`, for `.rehearse/announce.yaml`, or `changeset`, an `announce` block for the changeset you add, in the [changeset's format](/reference/changesets/). `--json` ignores it."
---

It writes no file: you decide what to announce, and where.

Without `--draft`, it prints what a comparison would read as announced right now: the announcement file, then, with
`--announce-from changesets`, the changesets the change adds, then each `--said`. It runs nothing. The scenario words,
`--affected`, `--world`, `--as`, `--real`, `--fresh` and `--parallel` shape a comparison, so it takes them only with
`--draft`.

With `--draft`, it runs the comparison `compare` would run with the same words and flags, and proposes one entry for
each scenario whose verdict is `unsaid`. Each `why` is one line saying what changed, from the scenario's first
difference: rewrite it as the reason before you announce it. A scenario already announced is `said`, so it isn't
proposed again. With nothing unsaid, `changes` is empty. When the comparison can't run because the base or the head
didn't come up, it refuses with the code `not_compared`, and `says` is what `compare` would have said.

In the shop fixture, two scenarios changed without saying so.

```text title="Terminal"
$ rehearse announce --draft
changes:
  - scenario: packages/api/items.hurl#The owner sees every item
    why: '$.items[*].price: 3.5 → "3.50"'
  - scenario: packages/report/weekly.rehearse.yaml
    why: 'weekly.csv column 3 "price": "3.5" → "3.50"'
```

`--format changeset` prints the same as a block for the changeset you add.

````text title="Terminal"
$ rehearse announce --draft --format changeset
```announce
rehearse: packages/api/items.hurl#The owner sees every item — $.items[*].price: 3.5 → "3.50"
rehearse: packages/report/weekly.rehearse.yaml — weekly.csv column 3 "price": "3.5" → "3.50"
```
````

It exits 0 when it printed the announcement, even an empty one, and 1 when it refused, `not_compared` included.
