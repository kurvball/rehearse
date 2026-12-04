---
'@kurvball/rehearse': minor
---

A file scenario takes `contract: true`. For such a scenario, such as a command's JSON, editing it no longer counts as saying its output changed: a change that alters the output and edits the scenario together, with nothing announcing it, is changed without saying so. It counts as a contract when either side says so.
