---
'@kurvball/rehearse': minor
---

`rehearse compare --gate` prints the gate answer instead of the comparison: `ok`, a one-line `summary`, Markdown `details` ending in an `announce` block to paste into the changeset, `annotations` on each scenario's file and line, and `links` (`--preview <url>` as the stage preview, and the CI run on GitHub Actions). It exits 0 when ok, 1 when not, and 2 when it can't compare.

```announce
rehearse: scenarios/help.rehearse.yaml — compare's help names --gate and --preview.
```
