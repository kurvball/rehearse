---
'@kurvball/rehearse': minor
---

`rehearse stage --static <dir>` writes the stage of the latest comparison of this checkout with the base into a folder of plain files, with every address relative, so any static host can serve it as a pull request's preview: the list with each verdict, each scenario in Base, Head and Diff, and why it changed, with no Rehearse behind it. It holds only what a public preview may: local paths become `{{checkout}}` and `~`, an input is copied only when git tracks it unchanged, and anything but an image is copied as scrubbed plain text. Read a copy made on your own machine before you publish it. With `--json` it prints the new `static` schema.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse stage --help names --static <dir>, which writes the stage as plain files, and rehearse validate --help lists the static schema.
```
