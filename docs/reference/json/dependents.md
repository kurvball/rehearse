---
added: 0.1.0
printedBy: An import graph, such as `ashlar dependents`, for Rehearse to read
fields:
  dependents: 'For each file given, every file that reaches it through imports, directly or not, itself excluded: `[]` when nothing reaches it.'
---

Rehearse reads it for `rehearse list --affected` and `compare --affected`. It runs `ashlar dependents <files> --json`,
or the manifest's [`affected.graph`](/reference/manifest/#affected) with the files and `--json` appended, at the
checkout's root. Any import-graph tool that prints this shape can be named there.
