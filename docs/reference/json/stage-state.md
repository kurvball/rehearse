---
added: unreleased
---

A program brings the stage up and down a step at a time, and each step answers with one of these:
`rehearse stage start`, `status` and `stop` with `--json`, and the MCP tool `stage`. `start` answers once the stage is
up, with where it is; `status` says whether one runs; `stop` answers once it has stopped, with the services it brought
up. One stage runs per repository: a second `start` is refused (`usage`) until `stop`.
