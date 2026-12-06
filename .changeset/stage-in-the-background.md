---
'@kurvball/rehearse': minor
---

A program brings the stage up and down a step at a time. `rehearse stage start` starts the stage in the background with the same flags as `rehearse stage` and answers once it is up; `rehearse stage status` says whether one runs and where; `rehearse stage stop` stops it, with the services it brought up, on every system. Each answers with the new `stage-state` schema with `--json`. The MCP server serves them as the tool `stage`, and the library exports `stageUp`, `stageState` and `stageDown`. `rehearse open` starts its stage the same way, and every message that said to `kill` the stage now says `rehearse stage stop`.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse stage --help lists the steps start, status and stop, and rehearse mcp --help lists the tool stage.
```
