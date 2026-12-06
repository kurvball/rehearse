---
added: 0.4.0
json: open
words:
  scenario:
    added: 0.4.0
    says: The scenario's id, exactly as `rehearse list` shows it.
flags:
  no-start:
    added: 0.4.0
    default: off
    says: 'Never starts a stage: with none running, `open` refuses.'
  port:
    added: 0.4.0
    default: as [`stage`](#stage) chooses
    says: The port, from 1 to 65535, for a stage it starts.
---

A stage that `open` starts runs on after it returns, as [`stage start`](#stage) starts one: stop it with
`rehearse stage stop`. Its log is `.rehearse/logs/stage.log`.

It exits 0. It exits 1 when no scenario has that id (code `no_scenario`), when no stage runs and `--no-start` is
given, or when the stage didn't start within 10 minutes (both code `stage`). It exits 2 when no scenario is named or
`--port` isn't a port.

The following opens one call, starting the stage, then asks again with `--json`.

```text title="Terminal"
$ rehearse open "packages/api/items.hurl#The count is right"
http://127.0.0.1:4400/?s=packages%2Fapi%2Fitems.hurl%23The%20count%20is%20right
The stage started for it; rehearse stage stop stops it.

$ rehearse open "packages/api/items.hurl#The count is right" --json
{"v":1,"url":"http://127.0.0.1:4400/?s=packages%2Fapi%2Fitems.hurl%23The%20count%20is%20right","scenario":"packages/api/items.hurl#The count is right","started":false}
```

With no stage running, `--no-start` refuses.

```text title="Terminal"
$ rehearse open "packages/api/items.hurl#The count is right" --no-start
No stage is running for this repository: run rehearse stage, or open without --no-start.
```
