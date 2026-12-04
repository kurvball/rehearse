---
'@kurvball/rehearse': patch
---

Pieces keep Vite's cache in the repository's `.rehearse/pieces/` instead of the system's temp folder, and `rehearse clean` removes a cache unused for a week (all of them with `--all`).
