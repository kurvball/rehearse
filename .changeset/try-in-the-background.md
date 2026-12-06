---
'@kurvball/rehearse': minor
---

`rehearse try start [<flow>] [--service] [--base] [--on] [--world] [--as]`, `rehearse try events [--since <n>] [--wait <seconds>]`, `rehearse try point base|head` and `rehearse try stop` run a person's live try in the background, one step at a time, for a program that can't hold `rehearse try` open. Each step answers with a `try-events` object (new schema `try-events`): the events it has to tell, each a `try-event`, `next` to pass as `--since`, and whether the try has `ended`. `rehearse mcp` serves the steps as the tool `try`. `$REHEARSE_TRY_CDP_PORTS=<base>,<head>` runs both sides headless with the DevTools protocol on those ports, so a program can act as the person.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse try --help shows the steps that run a try in the background, and rehearse mcp's summary names the try tool.
```
