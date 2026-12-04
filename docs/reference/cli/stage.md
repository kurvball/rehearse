---
added: 0.4.0
json: stage
flags:
  base:
    added: 0.4.0
    default: the manifest's `base`
    says: The base.
  head:
    added: 0.4.0
    default: this checkout as it is now
    says: The head.
  port:
    added: 0.4.0
    default: 4400, or a free port when 4400 is taken
    says: The port, from 1 to 65535. A port given that is taken is refused.
  announce:
    added: 1.3.0
    default: '`.rehearse/announce.yaml` beside `rehearse.yaml`, when it is there'
    says: The announcement **Compare** on the stage reads, relative to the current folder, as [`compare`](#compare) reads it. The stage checks it can read it when it starts, and reads it again at each **Compare**, so an edit shows at the next one.
  announce-from:
    added: unreleased
    says: Also reads the announcements in the changesets the change adds at each **Compare**, as [`compare --announce-from changesets`](#compare) does.
  said:
    added: 1.3.0
    says: Counts a scenario (an id or a glob) as announced at each **Compare**, with the line “Said on the command line.”
---

The stage listens on 127.0.0.1 only, and runs until you stop it with Ctrl-C or `kill <pid>`. It then stops the
services and piece servers it started. One stage runs per repository: a second is refused, naming the first one's
address and pid.

While it runs, `.rehearse/stage.json` holds its address and pid, so [`open`](#open) finds it. It shows the verdicts of
the latest comparison of every scenario (`.rehearse/compare/latest.json`), with any later comparison of a few
(`latest-partial.json`) folded over it: for each scenario, the newer counts. Only a comparison of this base and this
head counts. With no comparison of every scenario, its top line reads “3 of 8 compared · …”. Each Works or Doesn't is
added as one line to `.rehearse/tries.jsonl` (schema [`try`](/reference/json/#try)).

**Compare** on the stage, for one scenario, reads the same announcement as `rehearse compare`: the file
`--announce` names, or `.rehearse/announce.yaml` when you give none, and each `--said`. A scenario it names shows
`Announced: <why>` under its verdict.

```text title="Terminal"
$ rehearse stage --announce announce.yaml --said 'packages/report/**'
The stage is at http://127.0.0.1:4400/
Stop it with Ctrl-C, or kill 453619.
```

With `--json`, it prints the `stage` object once it listens, and keeps running after it. When you stop it, it exits
as an interrupted command does (130, or 143 for `kill`). It exits 1 when it can't start: the port given is taken, a
stage already runs for this repository (code `stage`), or it can't read the announcement `--announce` names (code
`announce`). It exits 2 when `--port` isn't a port.

The following starts the stage, stops it, starts it with `--json`, then tries a second one.

```text title="Terminal"
$ rehearse stage
The stage is at http://127.0.0.1:4400/
Stop it with Ctrl-C, or kill 453619.
^C
Stopping what Rehearse brought up (SIGINT).

$ rehearse stage --json
{"v":1,"url":"http://127.0.0.1:4400/","port":4400,"pid":453848}

$ rehearse stage
A stage already runs for this repository at http://127.0.0.1:4400/ (pid 453848). Open it, or stop it with kill 453848.
```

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
