---
'@kurvball/rehearse': patch
---

`rehearse list --affected` and `compare --affected` run the checkout's own Ashlar as `node_modules/.bin/ashlar` from the checkout, no longer by its full path. A checkout whose folder name holds shell syntax, such as `$(…)` or a backtick, broke the command and ran that syntax; it no longer reaches the shell. The `graph` field of `list --json` now reads `node_modules/.bin/ashlar dependents`.
