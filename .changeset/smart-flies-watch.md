---
'@kurvball/rehearse': minor
---

A file scenario takes `contract: true`, for a command's JSON and other contracts: only an announcement says its output changed on purpose. Without one, each of these is changed without saying so: its output changing while its definition is edited, its definition edited while its output stays the same (a new `setAside` rule, a `run` pointed elsewhere), new `setAside` rules in `rehearse.yaml`, and the contract gone from the head (renamed, split, deleted or unreadable; announce its old id). It counts as a contract when either side says so. Gone scenarios in the comparison's JSON carry `contract: true`.

```announce
rehearse: scenarios/help.rehearse.yaml — Marked a contract; its output is unchanged.
rehearse: scenarios/list.rehearse.yaml — Marked a contract; its output is unchanged.
rehearse: scenarios/compare.rehearse.yaml — Marked a contract; its output is unchanged.
```
