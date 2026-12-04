---
'@kurvball/rehearse': minor
---

New `rehearse record <file>` writes a flow from a click-through, every step by accessible name, that `rehearse run` passes. With `--from-drive` it writes the steps the current or latest `rehearse drive` took; without it, it opens the service in a Chromium window and records each click, fill, choice and key you make until you close the window or press Ctrl-C. A password field is written as `<password>`, and a name more than one element has keeps its step, each with a warning at its line. With `--json` it prints the new `record` schema. `rehearse drive` now keeps its steps in `.rehearse/drive-steps.jsonl`, and a `fill` step in a select chooses the option with that label, in drive and in flows.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse --help lists the new record command, rehearse record --help says how to use it, and rehearse validate --help lists the record schema.
```
