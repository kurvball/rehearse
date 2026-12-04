---
'@kurvball/rehearse': minor
---

`rehearse announce` prints what a change announces, and with `--draft` proposes an announcement for each scenario that changed without saying so, as YAML or as a changeset's `announce` block. `rehearse mcp` serves `list`, `compare`, `drive` and `announce` as MCP tools on stdio, each answering with its command's `--json` object.

```announce
rehearse: scenarios/help.rehearse.yaml — The help lists announce and mcp, and says how to use each.
```
