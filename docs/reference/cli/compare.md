---
added: 0.2.0
json: comparison
words:
  scenario:
    added: 0.2.0
    default: every scenario
    says: "Scenario ids, or globs over ids (`*` stops at `/`, `**` doesn't): `'packages/api/**'`."
flags:
  affected:
    added: 0.2.0
    default: off
    says: Compares only the scenarios the change between base and head reaches, as [`list --affected`](#list) decides, with the files git says differ (untracked ones too).
  base:
    added: 0.2.0
    default: the manifest's `base`
    says: The base.
  head:
    added: 0.2.0
    default: this checkout as it is now, uncommitted changes included
    says: The head.
  base-repository:
    added: unreleased
    default: each repository at its `base`
    says: The base of [another repository](/reference/manifest/#repositories), as `billing=v2.3.0`. Once for each repository.
  head-repository:
    added: unreleased
    default: each repository at its `base`
    says: The head of another repository, as `billing=feature-x`, a ref or a folder. Once for each repository.
  announce:
    added: 0.2.0
    default: '`.rehearse/announce.yaml` beside `rehearse.yaml`, when it is there'
    says: The announcement to read, relative to the current folder.
  announce-from:
    added: 1.4.0
    says: Also reads the announcements that changesets carry. `changesets` is its one value. Each changeset the change adds names what it announces in an `announce` block, as [The changeset as intent](/reference/changesets/) says.
  said:
    added: 0.2.0
    says: Counts a scenario (an id or a glob) as announced, with the line “Said on the command line.”
  world:
    added: 0.2.0
    default: each scenario's own
    says: Runs every scenario from this world.
  as:
    added: 0.2.0
    default: each scenario's own
    says: Runs every scenario as this person.
  real:
    added: 0.2.0
    says: Uses the real dependency in place of that stand-in, on both sides.
  fresh:
    added: 0.2.0
    default: off
    says: "Doesn't read the cache: both sides run again."
  parallel:
    added: 1.3.0
    default: 1, one thing at a time
    says: Runs up to this many groups of scenarios at once, and the base beside the head when `budget.services` allows two sets of services. The verdicts, and their order in the JSON, are the same as one at a time.
  gate:
    added: 1.7.0
    default: off
    says: "Prints the gate answer instead of the comparison, one JSON object a pull request report reads. It exits 0 when ok, 1 when not, and 2 when it can't compare: a refusal, or a base that doesn't come up. See [Use Rehearse at a gate](/guides/gates/#answer-a-pull-request-report)."
  preview:
    added: 1.7.0
    says: With `--gate`, the address of the stage preview, linked first in the answer.
---

Each scenario gets one verdict. When more than one applies, the first in this list wins.

| Verdict  | Words                     | Means                                                                         |
| -------- | ------------------------- | ----------------------------------------------------------------------------- |
| `fails`  | fails on the head         | Its own checks fail on the head. `failsOnBase` says it fails on the base too. |
| `new`    | new                       | The base doesn't have it.                                                     |
| `unsaid` | changed without saying so | What it observed changed, and nothing said it would.                          |
| `said`   | changed and said so       | It changed, and the change announced it, or its own definition was edited.    |
| `same`   | as on the base            | Nothing it observed changed.                                                  |

A comparison runs this way:

- The head's `rehearse.yaml` drives both sides. Its commands run in each checkout.
- The base is checked out under `.rehearse/checkouts/<commit>` and prepared once. If it can't be checked out or
  prepared, or its services don't come up, the comparison says so once (`base.ok: false`) and gives no verdicts.
- The base runs first, and runs only the scenarios the head still has. One gone from the head is listed under
  `gone`, never run. With `--parallel 2` or more, and `budget.services` of 2 or more, the base and the head run at
  once instead (see [Parallel](#parallel) below).
- A base checkout made for a new commit is seeded before `prepare` runs, when an older base checkout was prepared with
  the same lockfile: its `node_modules` folders are copied over, hard-linked where they already share files with a
  store such as pnpm's, so `prepare` has little left to do. If `prepare` fails on what was seeded, Rehearse removes it
  and runs `prepare` again from nothing.
- Observations of a clean commit are cached under `.rehearse/cache/`. A later comparison reads them instead of running
  them again, and says so. A side with uncommitted changes is never cached. Scenarios that share services in one
  world are cached, and run, as a group.
- A scenario read beside the manifest (a path starting with `./`) is the same file on both sides: it is never `new`
  and never edited. Only an announcement says it changed.

Rehearse keeps each comparison in `.rehearse/compare/<time>/comparison.json`, with each observation beside it, and in
`.rehearse/compare/latest.json`. When you name scenarios or give `--affected`, it goes to `latest-partial.json`
instead, never to `latest.json`, even when the base doesn't come up. The stage reads both, and for each scenario shows
the newer.

A comparison of every scenario also checks the announcement. An entry that names no scenario at all (none compared,
gone or not run) is listed under `refused`, with “The announcement names X, which matches no scenario compared.” It
doesn't change the exit code.

### Parallel

By default a comparison does one thing at a time. `--parallel <n>` lets it do up to `n` at once:

- **Groups that share no service.** In one checkout, scenarios that need none of the same services, in worlds whose
  `before` and `add` build nothing, run at the same time, each group with its own services. A world that builds
  something runs alone in its checkout, and scenarios that need no service run one group at a time.
- **The base and the head.** When `budget.services` is 2 or more, and no other checkout has services up, the head
  runs beside the base. Each side is one set of services, so the budget still holds. A head at the base's own
  commit, with no changes, still waits for the base, so it can read what the base just cached.

Whatever `n` is, the comparison is the one a run one at a time gives: the same verdicts, and the same order in the
JSON. Only the time differs.

It exits 0 when the comparison is ok: both sides came up, every scenario ran, and nothing fails on the head or changed
without saying so. It exits 1 otherwise, including for a scenario that fails on both sides, and 2 when the base and
the head are the same checkout.

In the shop fixture, the `change` branch slips twice, edits two calls, adds one, drops one and breaks one.

```text title="Terminal"
$ rehearse compare
2 as on the base · 1 new · 2 changed and said so (2 edited) · 2 changed without saying so · 1 fails on the head · 1 gone

changed without saying so:
  The owner sees every item  (packages/api/items.hurl:14)
    $.items[*].price: 3.5 → "3.50"  (3 places)
  The weekly stock report lists every item with its price  (packages/report/weekly.rehearse.yaml)
    weekly.csv column 3 "price": "3.5" → "3.50"  (2 places)

fails on the head:
  The count is right  (packages/api/items.hurl:26)
    $.count: 3 → 2
    line 30: jsonpath "$.count" == 3 · expected 3, got 2

changed and said so:
  The shop names itself  (packages/api/items.hurl:8) — its definition was edited
    $.name: "Shop" → "The Shop"
  A member isn't told the admin page exists  (packages/api/items.hurl:21) — its definition was edited
    status: 404 → 403
    $.error.code: "not_found" → "forbidden"

new:
  The owner finds items by name  (packages/api/items.hurl:33)

unannounced, by what changed:
  $.items[*].price — in 1 scenario
  weekly.csv column 3 "price" — in 1 scenario

gone from the head:
  The legacy ping answers  (packages/api/items.hurl)

8 ids, times and opaque values were set aside before comparing.
Stand-ins: payments (fake, for The payment provider).
```

The following `.rehearse/announce.yaml` announces the two price changes, and names one scenario that stays as it is.

```yaml title=".rehearse/announce.yaml"
changes:
  - scenario: 'packages/api/items.hurl#The owner sees every item'
    why: Prices are now strings with two decimals.
  - scenario: 'packages/report/*.rehearse.yaml'
    why: The weekly report prints prices with two decimals.
  - scenario: 'packages/api/items.hurl#Nobody is let in without a token'
    why: Checking that this one stays as it is.
```

The next comparison reads the base from the cache.

```text title="Terminal"
$ rehearse compare
2 as on the base · 1 new · 4 changed and said so (2 announced, 2 edited) · 1 fails on the head · 1 gone

fails on the head:
  The count is right  (packages/api/items.hurl:26)
    $.count: 3 → 2
    line 30: jsonpath "$.count" == 3 · expected 3, got 2

changed and said so:
  The shop names itself  (packages/api/items.hurl:8) — its definition was edited
    $.name: "Shop" → "The Shop"
  The owner sees every item  (packages/api/items.hurl:14) — announced: Prices are now strings with two decimals.
    $.items[*].price: 3.5 → "3.50"  (3 places)
  A member isn't told the admin page exists  (packages/api/items.hurl:21) — its definition was edited
    status: 404 → 403
    $.error.code: "not_found" → "forbidden"
  The weekly stock report lists every item with its price  (packages/report/weekly.rehearse.yaml) — announced: The weekly report prints prices with two decimals.
    weekly.csv column 3 "price": "3.5" → "3.50"  (2 places)

new:
  The owner finds items by name  (packages/api/items.hurl:33)

gone from the head:
  The legacy ping answers  (packages/api/items.hurl)

announced, but as on the base:
  packages/api/items.hurl#Nobody is let in without a token — Checking that this one stays as it is.

8 ids, times and opaque values were set aside before comparing.
Stand-ins: payments (fake, for The payment provider).
7 base observations came from the cache (dd60eefb0253).
```

It still exits 1: one scenario fails on the head. The following is the JSON of a smaller comparison,
`rehearse compare 'packages/api/items.hurl#The count is right' 'packages/report/**' --json`.

```json title="Terminal"
{
  "v": 1,
  "ok": false,
  "base": {
    "checkout": {
      "path": "/work/shop/.rehearse/checkouts/dd60eefb0253",
      "ref": "main",
      "commit": "dd60eefb025321602821762eeddfc9c06d3485e6",
      "dirty": false
    },
    "ok": true,
    "step": null,
    "says": null,
    "cached": 1
  },
  "head": {
    "checkout": {
      "path": "/work/shop",
      "ref": null,
      "commit": "bfa1a3d5b868111551e3b7912257f1390d5efd7e",
      "dirty": false
    },
    "ok": true,
    "step": null,
    "says": null,
    "cached": 1
  },
  "line": "0 as on the base · 1 changed and said so (1 announced) · 1 fails on the head",
  "counts": {
    "same": 0,
    "said": 1,
    "announced": 1,
    "edited": 0,
    "unsaid": 0,
    "new": 0,
    "fails": 1,
    "failsOnBoth": 0,
    "gone": 0,
    "notRun": 0
  },
  "scenarios": [
    {
      "scenario": {
        "id": "packages/api/items.hurl#The count is right",
        "kind": "call",
        "name": "The count is right",
        "file": "packages/api/items.hurl",
        "line": 26,
        "area": "@shop/api",
        "from": "checkout",
        "definition": "aa6cb16c288d575a"
      },
      "verdict": "fails",
      "changed": true,
      "said": null,
      "edited": false,
      "why": null,
      "failsOnBase": false,
      "failsOnHead": true,
      "differences": [{ "path": "$.count", "base": "3", "head": "2", "count": 1 }],
      "setAside": {},
      "failures": [{ "line": 30, "text": "jsonpath \"$.count\" == 3", "expected": "3", "got": "2" }],
      "baseFailures": [],
      "cached": false,
      "observations": {
        "base": "/work/shop/.rehearse/compare/2026-12-03T20-58-05-772Z/base/258686013d015253.json",
        "head": "/work/shop/.rehearse/compare/2026-12-03T20-58-05-772Z/head/258686013d015253.json"
      }
    },
    {
      "scenario": {
        "id": "packages/report/weekly.rehearse.yaml",
        "kind": "file",
        "name": "The weekly stock report lists every item with its price",
        "file": "packages/report/weekly.rehearse.yaml",
        "area": "@shop/report",
        "from": "checkout",
        "definition": "87bd6a4c805db977"
      },
      "verdict": "said",
      "changed": true,
      "said": "announced",
      "edited": false,
      "why": "The weekly report prints prices with two decimals.",
      "failsOnBase": false,
      "failsOnHead": false,
      "differences": [
        { "path": "weekly.csv column 3 \"price\"", "base": "\"3.5\"", "head": "\"3.50\"", "count": 2 }
      ],
      "setAside": {},
      "failures": [],
      "baseFailures": [],
      "cached": true,
      "observations": {
        "base": "/work/shop/.rehearse/compare/2026-12-03T20-58-05-772Z/base/0b004100d6c5506a.json",
        "head": "/work/shop/.rehearse/compare/2026-12-03T20-58-05-772Z/head/0b004100d6c5506a.json"
      }
    }
  ],
  "notRun": [],
  "gone": [],
  "announcedUnchanged": [],
  "byChange": [],
  "standins": [
    {
      "name": "payments",
      "replaces": "The payment provider",
      "by": "packages/api/server.mjs (its fake provider)",
      "fidelity": "fake",
      "real": false
    }
  ],
  "refused": [],
  "ms": 1226
}
```
