---
added: 0.1.0
page: /reference/scenario-files/#announcements
label: Announcements
printedBy: The announcement you write, and what `rehearse announce --json` prints
fields:
  changes: The scenarios the change means to change, each with why.
---

`rehearse announce --json` prints it with `"v": 1`, and only `scenario` and `why` in each entry. The file you write
may leave `v` out.
