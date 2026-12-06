---
added: 0.4.0
json: stage
steps:
  start:
    added: unreleased
    says: Starts the stage in the background, with the same flags as `stage` without a step, and answers once it is up.
  status:
    added: unreleased
    says: Answers whether a stage runs for this repository, and where.
  stop:
    added: unreleased
    says: Stops the stage, with the services and piece servers it started, and answers once it has stopped.
flags:
  base:
    added: 0.4.0
    default: the manifest's `base`
    says: The base. With `--static`, the base of the comparison to copy, as `compare` was given it.
  head:
    added: 0.4.0
    default: this checkout as it is now
    says: The head.
  port:
    added: 0.4.0
    default: 4400, or a free port when 4400 is taken
    says: The port, from 1 to 65535. A port given that is taken is refused.
  base-repository:
    added: 1.15.0
    default: each repository at its `base`
    says: The base of [another repository](/reference/manifest/#repositories), as `billing=v2.3.0`. Once for each repository.
  head-repository:
    added: 1.15.0
    default: each repository at its `base`
    says: The head of another repository, as `billing=feature-x`, a ref or a folder. Once for each repository.
  announce:
    added: 1.3.0
    default: '`.rehearse/announce.yaml` beside `rehearse.yaml`, when it is there'
    says: The announcement **Compare** on the stage reads, relative to the current folder, as [`compare`](#compare) reads it. The stage checks it can read it when it starts, and reads it again at each **Compare**, so an edit shows at the next one.
  announce-from:
    added: 1.4.0
    says: Also reads the announcements in the changesets the change adds at each **Compare**, as [`compare --announce-from changesets`](#compare) does.
  said:
    added: 1.3.0
    says: Counts a scenario (an id or a glob) as announced at each **Compare**, with the line “Said on the command line.”
  static:
    added: 1.9.0
    says: Writes a static copy of the stage into this folder, relative to the current folder, from the latest comparison of this checkout with the base, then exits. It runs nothing and starts no stage. See [A static copy](#a-static-copy).
---

The stage listens on 127.0.0.1 only, and runs until you stop it with Ctrl-C or `rehearse stage stop`. It then stops
the services and piece servers it started. One stage runs per repository: a second is refused, naming the first one's
address and pid.

While it runs, `.rehearse/stage.json` holds its address and pid, so [`open`](#open) finds it. It shows the verdicts of
the latest comparison of every scenario (`.rehearse/compare/latest.json`), with any later comparison of a few
(`latest-partial.json`) folded over it: for each scenario, the newer counts. Only a comparison of this base and this
head counts. With no comparison of every scenario, its top line reads “3 of 8 compared · …”. Each Works or Doesn't is
added as one line to `.rehearse/tries.jsonl` (schema [`try`](/reference/json/#try)), with who gave it as `speaker`:
the page answers as the person at it, named by git's `user.name` in the checkout, and the earlier tries show who said
each.

**Compare** on the stage, for one scenario, reads the same announcement as `rehearse compare`: the file
`--announce` names, or `.rehearse/announce.yaml` when you give none, and each `--said`. A scenario it names shows
`Announced: <why>` under its verdict.

```text title="Terminal"
$ rehearse stage --announce announce.yaml --said 'packages/report/**'
The stage is at http://127.0.0.1:4400/
Stop it with Ctrl-C, or rehearse stage stop.
```

With `--json`, it prints the `stage` object once it listens, and keeps running after it. When you stop it, it exits
as an interrupted command does (130, or 143 for `kill`). It exits 1 when it can't start: the port given is taken, a
stage already runs for this repository (code `stage`), or it can't read the announcement `--announce` names (code
`announce`). It exits 2 when `--port` isn't a port.

The following starts the stage, stops it, starts it with `--json`, then tries a second one.

```text title="Terminal"
$ rehearse stage
The stage is at http://127.0.0.1:4400/
Stop it with Ctrl-C, or rehearse stage stop.
^C
Stopping what Rehearse brought up (SIGINT).

$ rehearse stage --json
{"v":1,"url":"http://127.0.0.1:4400/","port":4400,"pid":453848}

$ rehearse stage
A stage already runs for this repository at http://127.0.0.1:4400/ (pid 453848). Open it, or stop it with rehearse stage stop.
```

**In the background, for a program.** A program that can't hold `stage` open, such as an agent through the [MCP tool
`stage`](#mcp), brings it up and down one step at a time. `stage start` takes the same flags as `stage`, starts it in
the background, and answers once it is up, with what it said while starting on stderr. Checking out a ref and running
its `prepare` can take a while: it waits up to 10 minutes. `stage status` says whether one runs, and `stage stop`
stops it with the services it brought up, and answers once it has. Each answers with one
[`stage-state`](/reference/json/#stage-state) object: the `step`, whether a stage is `running` once the step is done,
and the `stage` it started, found or stopped, with its `url`, `port`, `pid`, `since`, `base` and `head`. A second
`stage start` is refused with code `usage`, and so is one asked while another is still starting; `stop` with no stage
running answers with `stage` null, and stops a stage that is still starting. A `start` that fails exits 1 with code
`stage` and the end of the stage's log, `.rehearse/logs/stage.log`, or “The stage was stopped before it started.”
Interrupting it, as cancelling the MCP call does, stops the stage it was starting, and so does ending the program that
asked: a stage still starting stops once what started it is gone. Either way, it ends the commands the stage was
running, such as a checkout's `prepare`. [`open`](#open) starts a stage the same way.

```text title="Terminal"
$ rehearse stage start --base main
The stage started at http://127.0.0.1:4400/ (pid 453912), comparing this checkout with main.
rehearse stage stop stops it.

$ rehearse stage status --json
{"v":1,"step":"status","running":true,"stage":{"url":"http://127.0.0.1:4400/","port":4400,"pid":453912,"since":"2026-01-15T12:00:00.000Z","base":"main","head":null}}

$ rehearse stage stop
The stage at http://127.0.0.1:4400/ stopped.
```

`stage stop` asks the stage over its API, with the secret the stage keeps in `.rehearse/stage.json`, so it stops the
same way on every system, Windows included. `stage status` and `stop` count a stage as running only when the process
`stage.json` names is alive and the stage at its address answers with that pid, so a stale file never stops another
process. A stage that answers but refuses the secret isn't stopped: `stop` exits 1 with code `stage`. One that doesn't
answer, such as one an earlier version started, gets `SIGTERM`, then `SIGKILL` after 2 minutes. On Windows that is a
kill at once, which leaves the services the stage started up: [`down --all`](#down) stops them.

### A static copy

`rehearse stage --static <dir>` writes the stage of the latest comparison into `<dir>` as plain files, and exits. A CI
job publishes the folder as a preview of a pull request: any static host serves it, under any path.

```text title="Terminal"
$ rehearse compare --base main
$ rehearse stage --static preview
Wrote a static copy of the comparison of 7fdc0ca2 with main@39a0af82 to /work/shop/preview: 8 scenarios.
Serve the folder with any static file server; a browser won't run it opened from disk.
```

It copies the newer of `.rehearse/compare/latest.json`, the comparison of every scenario, and `latest-partial.json`,
the comparison of a few, of those that compare this checkout with the base: `--base`, or the manifest's `base`, as
`compare` was given it. A ref matches by its name; a folder, such as `--base ../other`, by the folder it names. Newer
means the file was written later: a comparison doesn't record when it was made. In CI, give both the same `--base`,
such as `origin/main`. Of the live stage's flags it takes only `--base`: compare as you want it first. The folder
holds:

| Path                    | What it holds                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `index.html`            | The stage's page, marked as a static copy.                                          |
| `page/`                 | The page's script and CSS.                                                          |
| `data/index.json`       | The list: each scenario, its verdict, and the comparison's line.                    |
| `data/scenarios/*.json` | One file per scenario: its comparison and what each side observed.                  |
| `data/files/<hash>/<f>` | The files the page shows from an observation: screenshots, a file scenario's input. |

Every address in it is relative. A pull request's preview may be public, so the copy holds only what the page shows.
Rehearse already scrubs tokens from what it observes, and the copy also:

- turns every path in what ran, in why a scenario didn't run, in the line and in each file it publishes as text into a
  placeholder. The checkouts and the manifest's folder become `{{checkout}}` or `{{manifest}}`, and the home folder
  becomes `~`, however they are written: with `/` or `\`, escaped as in JSON, or percent-encoded. Anyone's home
  becomes `~` too: `/home/<name>`, `/Users/<name>` (also after `/mnt/c` or `/c`), `/var/home`, `/export/home`
  and `/data/home`, `/root`, and `C:\Users\<name>`, in any case, with single or doubled backslashes, escaped as in
  JSON, or percent-encoded;
- copies an input only when git tracks it in the checkout it is in and it is as committed, with no staged or unstaged
  change: never an untracked or ignored file such as `.env`, and never a tracked one an overlay or an edit changed.
  From `.rehearse`, it copies only what a run made under `runs/`, never a log;
- copies a PNG, JPEG, WebP or GIF as it is, and any other file as plain text, its name ending in `.txt`, so an `.html`
  or an `.svg` never runs at the preview's address. A screenshot that isn't an image is left out.

A pattern can't catch everything. A name with a space in it, such as `/Users/John Smith/`, keeps its second word, and
a path written another way, such as in a base64 blob, stays as it is. Read a copy made on your own machine before you
publish it.

Written into a folder an earlier copy wrote, it replaces that copy and keeps any other file there. It reads and checks
everything it needs first, so a refusal leaves the folder as it was. Write it outside the checkout, or into a folder
git ignores: Rehearse counts an untracked folder as part of the change.

With `--json`, it prints one [`static`](/reference/json/#static) object instead of `stage`. It exits 1 with the code
`stale_comparison` when a flow or piece observation in it was taken by a Rehearse before 1.12.1, whose trees kept
secret fields' values: compare again first. `no_comparison` when there is no comparison of this checkout with the base, or none it can read with its observations,
`exists` when the folder holds files an earlier copy didn't write, and `stage` when Rehearse's page isn't built. It
exits 2 when it is given a flag only the live stage takes.

### The stage's API

The stage's page talks to it through a small JSON API at the same address. The API is for that page only:

- A request whose `Host` isn't `127.0.0.1:<port>` or `localhost:<port>`, or whose `Origin` is another site, is
  refused with 403.
- Another site may link to the stage's page, but can't ask its API or its files anything, even by `GET`: a request
  that a browser marks as coming from another site is refused with 403, unless it is a `GET` of the page.
- A `POST` whose body isn't `application/json` is refused with 415.
- A refusal is the [`error`](/reference/json/#error) shape, with codes such as `refused`, `usage`, `no_scenario`,
  `no_world` (a world the manifest doesn't declare) and `no_person` (a person it doesn't declare).
- A call you edit and send on the stage goes only to the product's own services that are up, so a person's token
  never leaves them. A line Rehearse can't read is answered with 400 and `Line N: …`.
- Files are shown only from the checkouts it compares and from `.rehearse`, never through a link out of them, and
  never from `.git`.
- Runs, comparisons and sends happen one at a time, on one set of services.
- `POST /api/stop` stops the stage only when its `x-rehearse-stage` header holds the secret in `.rehearse/stage.json`,
  as `rehearse stage stop` sends it; the page itself can't stop it, and can't read `stage.json` through its files.
- `GET /api/who` answers with the stage's pid, as `{"v":1,"pid":453912}`, so Rehearse knows the stage at an address is
  the one `stage.json` names.
