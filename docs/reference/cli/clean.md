---
added: 0.2.0
json: clean
flags:
  all:
    added: 0.2.0
    default: off
    says: Removes every base checkout, every run and comparison, every piece's Vite cache, and the baseline cache.
---

Without `--all`, `clean` keeps the newest `budget.checkouts` base checkouts (default 3). Either way it keeps
`.rehearse/compare/latest.json` and `latest-partial.json`. Rehearse also removes base checkouts beyond the budget each
time it makes a new one. Pieces keep Vite's cache under `.rehearse/pieces/`, and `clean` removes one unused for a
week. It exits 0.

In a folder with nothing old, `clean` removes nothing.

```text title="Terminal"
$ rehearse clean
Nothing to remove.
```
