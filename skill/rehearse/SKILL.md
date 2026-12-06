---
name: rehearse
description: Use in a repository with a rehearse.yaml, or when asked to try, compare, prove or check a change before it ships, write piece/flow/call/file scenarios, or drive a running product step by step and save the walk as a flow. Teaches Rehearse's commands and MCP tools, its scenario formats, how to read a comparison's verdicts, and how to announce what a change meant before pushing it.
---

# Rehearse

Rehearse sits beside a repository. It brings the product up, signs in as named people, starts from named worlds, runs
scenarios on a base and on the head, and compares them. Every command takes `--json` and prints one object whose
schema is in Rehearse's `schema/v1/`. Read JSON, not the words: the words are for people.

## Two paths, one answer

When Rehearse's MCP server is there (`rehearse mcp`, often named `rehearse` in `.mcp.json`), call its tools: `list`,
`compare`, `drive`, `announce`, `answer` and `try`. When it isn't, run the command with `--json`. A tool answers with the very object
the command prints, so every field below reads the same either way.

A tool's arguments are the command's words and flags in camelCase. A flag that repeats, or a word that does, is a list.

| Command                                                          | Tool call                                                     |
| ---------------------------------------------------------------- | ------------------------------------------------------------- |
| `rehearse list --affected src/a.ts --json`                       | `list` `{"affected": true, "file": ["src/a.ts"]}`             |
| `rehearse compare --base main --announce-from changesets --json` | `compare` `{"base": "main", "announceFrom": "changesets"}`    |
| `rehearse announce --draft --said 'apps/web/**' --json`          | `announce` `{"draft": true, "said": ["apps/web/**"]}`         |
| `rehearse drive click --name Save --role button --json`          | `drive` `{"step": "click", "name": "Save", "role": "button"}` |

A tool's answer is an error (`isError`) when the command refused, with the `error` object as its text, and when a drive
step failed. A comparison that isn't `ok` is not an error: read its verdicts. `people` and `stage` have no tool: run
them as commands.

## 1. Look before you change anything

```bash
rehearse check --json      # the manifest reads; how many scenarios of each kind; files it couldn't read
rehearse list --json       # every scenario: id, kind, name, file, area
rehearse services --json   # what can come up
rehearse people --json     # who you can sign in as (people holds tokens: never print or store them)
rehearse worlds --json     # the named starting states
```

A scenario's id is its file, then `#` and its name when the file holds more than one:
`apps/api/members.hurl#A member isn't told the directory exists`, `src/Badge.stories.tsx#Primary`,
`flows/sign-in.flow.yaml`.

No `rehearse.yaml` yet? `rehearse init --detect --json` writes one from what the repository has: the base branch,
`prepare`, a service per app's dev server, and globs for the scenarios it finds. Read `detected.findings`: each one
`written: false` says why and what to do `next`. It never writes people or worlds; ask the person before you invent
them. Then run `rehearse check --json`.

## 2. Find what your change reaches

```bash
rehearse list --affected <file>… --json     # or --since main
```

Each scenario comes with `reachedBy`: why the change reaches it.

## 3. Write a scenario beside what it tries

| Kind  | Write                                   | Rehearse compares                                     |
| ----- | --------------------------------------- | ----------------------------------------------------- |
| piece | a CSF story beside the component        | the accessibility tree, logged errors, axe violations |
| flow  | `*.flow.yaml`: steps by accessible name | the tree after each step                              |
| call  | Hurl's plain part, beside the handler   | status, content type, body (ids and times set aside)  |
| file  | `*.rehearse.yaml`: input, run, output   | the output, by column or by line                      |

**A call**, one per thing a person would check, named by the comment above it, sent as a person:

```hurl
# A member isn't told the directory exists
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{member}}
HTTP 404
[Asserts]
jsonpath "$.error.code" == "not_found"
```

`{{api}}` is the calls service's URL; `{{member}}` is that person's token; no `Authorization` means nobody. Only Hurl's
plain part is read: `[Query]`, `[Options]` (retry, retry-interval), `[Captures]`, `[Asserts]` with status, header, body,
duration and jsonpath queries. Anything more is refused by name.

**A flow**: steps by the names a screen reader says.

```yaml
name: The owner adds two things to the basket
service: web # or piece: src/Counter.stories.tsx#Default
person: owner
steps:
  - fill: Search
    with: pens
  - click: Add to basket
    role: button
  - snapshot: Basket
    role: status
```

**A file scenario**:

```yaml
name: The weekly stock report lists every item with its price
input: { file: stock.json }
run: node report.mjs {{input}} {{output}}/weekly.csv
output: { file: weekly.csv, layout: csv }
```

Layouts: csv, tsv, json, lines, fixed (named columns by position), zip (entries by glob: csv, tsv, json, lines, zip,
skip).

**A piece** is a Storybook story. `play` functions are not run; Storybook's hooks (`useArgs`) and `storybook/test` are
answered by shims.

## 4. Run one, then compare

```bash
rehearse run '<id>' --json                        # one observation on this checkout
rehearse compare --base main --json               # every scenario, base against head
rehearse compare --base main --affected --json    # only what the change reaches
```

Read `line`, then each entry of `scenarios`:

| verdict  | Meaning                                                                | What you do                              |
| -------- | ---------------------------------------------------------------------- | ---------------------------------------- |
| `same`   | as on the base                                                         | nothing                                  |
| `said`   | changed and said so (`said`: announced or edited)                      | check `differences` match what you meant |
| `unsaid` | changed without saying so                                              | fix it, or announce it if you meant it   |
| `new`    | not on the base                                                        | check it passes                          |
| `fails`  | fails on the head (`failures`); `failsOnBase` means the base fails too | fix it unless `failsOnBase` is true      |

`byChange` groups unannounced changes by what changed. `notRun` lists scenarios that couldn't run, and `base.ok: false`
means the base didn't come up. The command exits 0 only when nothing fails on the head and nothing changed unsaid.

When the manifest has `repositories`, a service runs from a fresh copy of its own repository, at that repository's
`base`. If your change is in one of them, name it: `rehearse compare --head-repository api=<your branch or ./folder>`,
and `rehearse run '<id>' --repository api=<…>`. `checkout.repositories` says which commit of each ran.

## 5. Announce what you meant, before you push

Announce every change you made on purpose, so a reviewer sees what you meant apart from what slipped. Before you push:

1. **Compare:** `rehearse compare --base main --json` (tool `compare`).
2. **Draft:** `rehearse announce --draft --base main --json` (tool `announce` with `"draft": true`). It proposes one
   entry per scenario whose verdict is `unsaid`, its `why` the first thing that changed, such as
   `$.items[*].price: 3.5 → "3.50"`. It writes nothing.
3. **Rewrite each why as the reason**, for the reviewer: "Prices are sent with two decimals.", not what the diff says.
   Drop every entry you didn't mean: that change is a bug to fix, not to announce.
4. **Write it down:** in the changeset you add, as an `announce` block
   (`rehearse announce --draft --format changeset` prints one), or in `.rehearse/announce.yaml`.
5. **Compare again** (with `--announce-from changesets` when you wrote a changeset) until nothing is `unsaid` that you
   didn't mean to leave, and nothing `fails` that `failsOnBase` doesn't excuse. Then push.

`rehearse announce --json` without `--draft` prints what a comparison would read as announced right now, from the
file, `--said` and, with `--announce-from changesets`, the changesets you added: check it before you compare.

Write `.rehearse/announce.yaml` beside `rehearse.yaml` (or pass `--announce <file>`, or `--said <id>`):

```yaml
changes:
  - scenario: "apps/api/members.hurl#A creator isn't told the directory exists"
    why: A non-administrator now gets 403 instead of the concealed 404.
  - scenario: 'src/Badge.stories.tsx#*'
    why: Badges use the new colour tokens.
```

Editing a scenario's own definition also counts as saying so. Announce only what you changed on purpose.

In a repository with changesets (`.changeset/`), announce in the changeset you add instead: below its summary, an
`announce` block with one `rehearse: <id or glob>` per line, then `rehearse compare --announce-from changesets --json`.
The summary is each line's why, unless the line ends with ` — <why>`. Leave other tools' lines (`cast:` …) as they are.

````md
---
'@acme/shop': minor
---

Prices are sent with two decimals.

```announce
rehearse: packages/api/items.hurl#The owner sees every item
rehearse: packages/report/weekly.rehearse.yaml — The weekly report prints prices with two decimals.
```
````

## 6. Drive the product step by step

Each step is one call: `rehearse drive <step> … --json`, or the `drive` tool with `step` and the step's arguments.

```bash
rehearse drive start --json                         # --service, --piece, --world, --as, --scheme dark
rehearse drive snapshot --json                      # the accessibility tree
rehearse drive click --name "Add to basket" --role button --json
rehearse drive fill --name Search --with pens --json
rehearse drive key Enter --json
rehearse drive screenshot shot.png --json
rehearse drive stop --json
```

A result is `{ok, command, ms, file, tree}` or `{ok: false, failure, says}`. On `not_found`, `says` lists the names
close to the one you asked for. Exit 0 done, 1 failed, 2 usage.

A desktop app, such as an Electron app, is driven the same way in its own window when its service has `attach: cdp`
and its `up` starts it with `--remote-debugging-port={{port}}`. Flows on that service run in its window too.

When the walk shows something worth keeping, save it as a flow, then run it:

```bash
rehearse record flows/two-pens.flow.yaml --from-drive --json   # the steps the current or latest drive took
rehearse run flows/two-pens.flow.yaml --json
```

It keeps each click, fill, type and key that worked, and each `snapshot --name` as a check that the element is there;
it leaves out failed steps and looks. Read `warnings`: each points to a `line` of the file. Rehearse keeps typed text
only for plain fields it can see: a secret field is written as `<password>`, anything else as `<not recorded>`. Put
the real text there. Two elements with one name stop the flow: give each its own name. It refuses
with code `exists` when the file is there (`--force` replaces it), and `no_steps` when there is nothing to keep.

## 7. Show a person

```bash
rehearse open '<id>' --json      # the stage's address for it, for a PR or a message
rehearse stage --static <dir> --json   # the latest comparison's stage as plain files, for a PR's preview
rehearse try '<flow>'            # base and head side by side, for a person to try; its steps tick as they go
```

To follow a person's try from an agent, run it in the background (the `try` tool takes `step` the same way):

```bash
rehearse try start '<flow>' --json            # opens both sides for the person; answers once they're up
rehearse try events --since 1 --wait 60 --json   # what they did since; pass next as --since, until ended
rehearse try point head --json                # quotes the next element they click on the head
rehearse try stop --json                      # ends it and brings down what it brought up
```

To give a person the stage while you keep working, start it in the background (the `stage` tool takes `step` too):

```bash
rehearse stage start --base main --json   # answers once it is up: stage.url is the page to give them
rehearse stage status --json              # whether one runs, and where
rehearse stage stop --json                # stops it, with the services it brought up
```

The person tries it, not you: don't click in their windows. Read `step` (a flow step ticked on a side), `off` (what
they did that the flow doesn't have next), `pointed` (`quote`, such as `button "Save"`) and `ended`.

The stage's Works and Doesn't answer as the person at it. Don't click them yourself: a person's try is their evidence.
To give an answer as an agent, say who you are and who you answer for (the MCP tool `answer` takes the same):

```bash
rehearse answer '<id>' --doesnt --by agent:<you> --for <person> --note 'What you saw.' --json
```

When a person tells you their answer, keep it as theirs: `--by person:<their name>`.

## Rules

- Never print, log or commit a token from `rehearse people --json`. Rehearse scrubs them from what it keeps.
- Never ask for a key's value, and never pass one on a command line. When a service needs a key that isn't there
  (`no_key`), `rehearse keys --check --json` says which; a person adds it with `rehearse keys add <key>`, or in the
  password manager its `from` names. Rehearse refuses live-looking keys (`live_key`) and shows a key it gave as
  `{{key:<name>}}`.
- Run one comparison at a time: services, browsers and builds are heavy.
- `rehearse down --all` and `rehearse drive stop` stop what you started.
