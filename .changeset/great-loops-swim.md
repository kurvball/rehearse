---
'@kurvball/rehearse': minor
---

A file scenario's `setAside` takes `keys`, regular expressions over a JSON output's keys whose values are set aside, such as `^ms$` or `^version$`. A new recipe shows how to protect a command's `--json` output with file scenarios, so a shape change fails CI unless a changeset announces it.

```announce
rehearse: scenarios/list.rehearse.yaml — The list scenario now lists the shop's scenarios, from a repository built in its run.
```
