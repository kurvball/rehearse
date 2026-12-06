---
'@kurvball/rehearse': minor
---

`rehearse answer <scenario> (--works | --doesnt) --by <kind:name> [--for <person>] [--note] [--mode] [--world] [--as] [--base] [--on] [--json]` keeps a Works or Doesn't without the stage: it adds the line the stage's Works and Doesn't add to `.rehearse/tries.jsonl` (schema `try`), with the latest comparison's verdict and who answered as `speaker`. `--by agent:Lead --for Robin` records an agent answering for a person. `rehearse mcp` serves it as the tool `answer`, and the library's `recordAnswer` does the same. A token a person's `token: { env }` holds is scrubbed from what it keeps. An answer, from here or from the stage, keeps the comparison's verdict and base only when that comparison ran on the head's current commit.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse --help lists answer, rehearse answer --help says how to use it, and rehearse mcp's summary names the answer tool.
```
