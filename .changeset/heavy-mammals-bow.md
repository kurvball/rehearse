---
'@kurvball/rehearse': patch
---

A service's `env` is no longer written to `.rehearse/services/`: Rehearse keeps it in memory and builds it again from the manifest when a later command stops, restarts or drives the service. A service an earlier version brought up keeps the file it wrote until it goes down.
