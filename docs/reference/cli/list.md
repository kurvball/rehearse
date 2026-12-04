---
added: 0.2.0
json: list
words:
  file:
    added: 0.2.0
    says: With `--affected`, the files the change touches, relative to the checkout.
flags:
  affected:
    added: 0.2.0
    default: off
    says: Lists only the scenarios the files after it reach, each with why.
  since:
    added: 0.2.0
    says: Takes the files that differ between `<ref>` and the checkout, committed, staged, unstaged and untracked. It implies `--affected`, and adds to any files you name.
  on:
    added: 0.2.0
    default: the checkout
    says: The folder to read scenarios from.
---

`list` groups the scenarios by area. With `--affected` or `--since`, it lists only those a change reaches.

A change reaches a scenario in these ways:

- **The covering rule**, for one file: the scenario is reached when the file is its own file, when the file is in the
  scenario's package or in its service's package, or when the file matches the scenario's `covers` globs.
- **With an import graph** (the manifest's [`affected.graph`](/reference/manifest/#affected), or [Ashlar](https://github.com/kurvball/ashlar) when the
  checkout has an `ashlar.config.*` and Ashlar is in `node_modules/.bin` or on `PATH`): the rule applies to each
  changed file, and to every file the graph says depends on it, directly or not. A changed file the graph doesn't hold
  is read as below.
- **Without a graph**, or when the graph fails (`said` says why): the rule applies to each changed file, and a
  scenario is also reached when its package, or its service's package, depends on the changed file's package, directly
  or not, in a pnpm, npm or yarn workspace.
- A changed file outside every package (a lockfile, `rehearse.yaml`) reaches every scenario, unless an import graph
  holds it: then the graph says what it reaches.
- A scenario read beside the manifest that names no `covers` is always reached.

A package is the nearest folder with `package.json`, `pyproject.toml`, `Cargo.toml` or `go.mod`. Workspace links are
read for JavaScript packages only.

It exits 0; 2 when you name files without `--affected`, or give `--affected` with no files; and 1 when git can't find
the `--since` ref (code `git`).

In the shop fixture, `list` shows the seven calls and the file scenario.

```text title="Terminal"
$ rehearse list
@shop/api
  call   packages/api/items.hurl#The shop says it is up
  call   packages/api/items.hurl#The shop names itself
  call   packages/api/items.hurl#The owner sees every item
  call   packages/api/items.hurl#A member isn't told the admin page exists
  call   packages/api/items.hurl#The count is right
  call   packages/api/items.hurl#The owner finds items by name
  call   packages/api/items.hurl#Nobody is let in without a token

@shop/report
  file   packages/report/weekly.rehearse.yaml
```

A change to the report script reaches only the report's scenario.

```text title="Terminal"
$ rehearse list --affected packages/report/report.mjs
1 of 8 scenarios are reached by 1 file.
No import graph is here (no Ashlar, no affected.graph), so Rehearse took the touched packages and the packages that depend on them. v1 reads workspace links for JavaScript packages only: other languages’ packages count as folders.
  file   packages/report/weekly.rehearse.yaml
           it is in @shop/report, which the change touches
```

With `--json`, each scenario carries `reachedBy`. The following is one entry of `rehearse list --since main --json`.

```json title="Terminal"
{
  "id": "packages/report/weekly.rehearse.yaml",
  "kind": "file",
  "name": "The weekly stock report lists every item with its price",
  "file": "packages/report/weekly.rehearse.yaml",
  "area": "@shop/report",
  "from": "checkout",
  "definition": "87bd6a4c805db977",
  "world": "stocked",
  "person": "owner",
  "service": null,
  "reachedBy": [
    "it is in @shop/report, which depends on @shop/api",
    "it is in @shop/report, which the change touches"
  ]
}
```
