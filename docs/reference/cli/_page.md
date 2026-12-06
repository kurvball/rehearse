---
title: CLI
description: Every rehearse command, with its words and flags, its JSON output, its exit codes and a real example.
global:
  json: 0.1.0
  manifest: 0.1.0
  help: 0.1.0
  version: 0.1.0
---

Every command line starts with `rehearse`, then the command, then its words and flags.

```text title="Terminal"
rehearse <command> [options]
```

The examples on this page ran in the shop fixture from Rehearse's repository (`test/fixtures/shop`): a small API with
seven calls, and a report script with one file scenario. Its `main` branch is the base; a `change` branch is the head.
Its folder is shown as `/work/shop`. JSON prints on one line; here it is indented.

## Commands

The commands, in the order `rehearse --help` lists them, each with the [JSON contract](/reference/json/) schema it
prints with `--json`.

<!-- generated: commands -->

## Flags every command takes

<!-- generated: global flags -->

`rehearse`, `rehearse help` and `rehearse --help` list the commands. `rehearse version` is the same as
`rehearse --version`. With `--json`, help prints `{"v": 1, "usage": "…"}` and the version prints
`{"v": 1, "version": "…"}`.

A flag takes its value as `--name value` or `--name=value`. Given twice, the last value counts, except for a flag
marked repeatable, which keeps every value. `--` ends the flags: every word after it is a word, not a flag.

A flag a command doesn't take is a usage error, and the command's usage follows.

```text title="Terminal"
$ rehearse list --foo
rehearse list takes no `--foo`. It takes --on, --since, --manifest, --affected, --json, --help.

Lists the scenarios, or, with --affected, those a change reaches and why.

Usage: rehearse list [--affected <file>… | --since <ref>] [--on <checkout>] [--json]
```

## Which manifest

Every command but `init` reads one `rehearse.yaml`. Rehearse takes the first of these:

1. `--manifest <file>`, relative to the current folder;
2. `$REHEARSE_MANIFEST`;
3. `rehearse.yaml` in the current folder, then in each folder above it.

When none is found, the command refuses with the code `no_manifest`. With `--json`, it prints the refusal as one
object.

```json title="Terminal"
{
  "v": 1,
  "ok": false,
  "error": {
    "code": "no_manifest",
    "says": "No rehearse.yaml here or in a folder above /tmp. Write one with `rehearse init`, or name one with --manifest."
  }
}
```

Rehearse validates the manifest before anything runs, and names a mistake with its line.

```text title="Terminal"
$ rehearse check
rehearse.yaml:5: services.api has no field “readdy”.
```

## Which checkout

A checkout is the product's folder at one commit. When you don't name one, Rehearse runs in the first of these:

1. the manifest's `checkout`, relative to `rehearse.yaml`;
2. the top of the git repository that holds `rehearse.yaml`;
3. the folder that holds `rehearse.yaml`.

`--on` on `check`, `people`, `list`, `up`, `down` and `drive start` names a folder.

`run --on`, and `--base` and `--head` on `compare` and `stage`, take a folder or a git ref. A value that starts with
`./`, `../`, `/` or `~/`, the same with `\` in place of `/`, or a drive letter such as `C:\` is a folder. Anything else is a ref: Rehearse checks its commit out as a detached git worktree
under `.rehearse/checkouts/<commit>`, runs the manifest's `prepare` in it once, and reuses it after that. A new one
is seeded first from the newest prepared one with the same lockfile, so `prepare` has little left to do. To mean a
folder called `main`, write `./main`.

## Output and exit codes

- **stdout** gets the command's answer: words, or one JSON object with `--json`. It does so whatever the exit code.
- **stderr** gets progress (a checkout, a service coming up) and, without `--json`, a refusal's words.
- With `--json`, a refusal is a JSON object on stdout: `{"v": 1, "ok": false, "error": {"code", "says"}}`. See
  [`error`](/reference/json/#error).

| Exit | Means                                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------ |
| 0    | It did what was asked. For `compare`, the comparison is ok.                                                  |
| 1    | It failed: a refusal, a scenario that fails, a file `check` can't read, a comparison that isn't ok.          |
| 2    | Usage: a flag, a word or a value it doesn't take, or one it needs and didn't get. The usage follows in text. |

When you stop a command with Ctrl-C (or `SIGTERM`), Rehearse stops the services that command brought up and hasn't
handed over, then exits 130 (or 143). Services that `rehearse up` or `run --keep` left running stay up.

Set `REHEARSE_DEBUG=1` to see the stack trace of an error Rehearse didn't expect (code `crashed`).

<!-- generated: each command -->

## The .rehearse folder

Rehearse keeps its state in `.rehearse/`, beside `rehearse.yaml`. Add it to `.gitignore`. Rehearse never counts it as
a change to the checkout.

| Path                       | What it holds                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `announce.yaml`            | The default [announcement](/reference/scenario-files/#announcements).                    |
| `checkouts/<commit>/`      | Base checkouts, as git worktrees, each prepared once.                                    |
| `cache/<commit>/`          | Observations of clean commits, by cache key.                                             |
| `compare/<time>/`          | Each comparison and its observations; `latest.json`, `latest-partial.json`.              |
| `runs/`                    | What runs made: screenshots, file outputs.                                               |
| `services/`                | What Rehearse brought up and that still runs.                                            |
| `scratch/`                 | Each running service's scratch folder.                                                   |
| `logs/`                    | Each service's output (`<name>@<hash>.log`), `drive.log`, `stage.log`.                   |
| `stage.json`, `drive.json` | The running stage and the running drive.                                                 |
| `drive-steps.jsonl`        | The steps of the current or latest drive, for `record --from-drive`.                     |
| `tries.jsonl`              | Each Works or Doesn't said on the stage or with `rehearse answer`.                       |
| `try/`                     | The live try in the background: its events, its log, and while it runs, how to reach it. |
