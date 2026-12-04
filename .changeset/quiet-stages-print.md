---
'@kurvball/rehearse': minor
---

`rehearse stage --static <dir>` writes the stage of the latest comparison into a folder of plain files, with every address relative, so any static host can serve it as a pull request's preview: the list with each verdict, each scenario in Base, Head and Diff, and why it changed, with no Rehearse behind it. With `--json` it prints the new `static` schema.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse stage --help names --static <dir>, which writes the stage as plain files, and rehearse validate --help lists the static schema.
```
