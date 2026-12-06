---
added: unreleased
---

A program follows a live try in the background a step at a time, and each step answers with one of these:
`rehearse try start`, `events`, `point` and `stop` with `--json`, and the MCP tool `try`. Each event in `events` is a
[`try-event`](#try-event), as `rehearse try --json` prints them. To follow a try, pass `next` as `--since` to
`rehearse try events --wait <seconds>` until `ended` is true. `next` counts every event the try has had, so a reader
that missed an answer asks again from the last `next` it read and misses nothing.
