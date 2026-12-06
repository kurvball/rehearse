---
'@kurvball/rehearse': minor
---

A program brings the stage up and down a step at a time. `rehearse stage start` starts the stage in the background with the same flags as `rehearse stage` and answers once it is up; `rehearse stage status` says whether one runs and where; `rehearse stage stop` stops it, with the services it brought up, on every system. Each answers with the new `stage-state` schema with `--json`. The MCP server serves them as the tool `stage`, and the library exports `stageUp`, `stageState` and `stageDown`. `rehearse open` starts its stage the same way, and every message that said to `kill` the stage now says `rehearse stage stop`. Only one stage starts at a time for a repository, and `stop` also ends one still starting. The stage answers `GET /api/who` with its pid, so a stale `.rehearse/stage.json` never stops another process, and `POST /api/stop` stops it only with the secret `stage.json` keeps, which the stage's page can't read. Interrupting any Rehearse command, or stopping a stage that is still starting, now also ends the commands it was running, such as a checkout's `prepare`, which kept running before.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse stage --help lists the steps start, status and stop, and rehearse mcp --help lists the tool stage.
```
