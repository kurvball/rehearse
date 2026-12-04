---
'@kurvball/rehearse': minor
---

`rehearse compare` and `rehearse stage` take `--announce-from changesets`: the changesets a change adds announce what it means to change, in an `announce` block below their summary, one `rehearse: <scenario>` per line. The release's changelog and notes leave those blocks out.
