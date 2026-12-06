---
'@kurvball/rehearse': minor
---

`rehearse try [<flow>]` opens a person's live try: it brings the services up on the base and on the head at once, signs the person in on both, and opens each side in a Chromium window, side by side. With a flow, each step ticks on a side as the person takes it, by accessible name, and what they do that the flow doesn't have next is reported as off the flow. Typing `point base` or `point head`, or Alt-clicking, quotes the next element clicked by its role and accessible name, read from the browser's accessibility tree, without the click reaching the page. Mail a side's test inbox keeps is reported as it lands. `--json` prints one event per line (schema `try-event`), and the library's `startLiveTry` yields the same events, with `point(side)` and `stop()`. Each service a side opens needs `port: auto`, since both sides are up at once.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse --help lists try, rehearse try --help says how to use it, and rehearse validate --help lists the try-event schema.
```
