---
'@kurvball/rehearse': minor
---

When an import graph holds a story's own file, rehearse list --affected and compare --affected reach the story by what it imports and what frames its package's stories (a file at the package's root, the pieces' config, styles or preview, or a file one of those imports), not by every file in its package. A call's or file scenario's own file outside every package reaches that scenario, not every scenario.
