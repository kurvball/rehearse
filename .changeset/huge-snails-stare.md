---
'@kurvball/rehearse': minor
---

New `rehearse record <file>` writes a flow from a click-through, every step by accessible name, that `rehearse run` passes. With `--from-drive` it writes the steps the current or latest `rehearse drive` took; without it, it opens the service in a Chromium window and records each click, fill, choice and key you make until you close the window or press Ctrl-C. Rehearse keeps typed text only for plain fields it can see: native text, email, search, url, tel and number inputs and textareas that aren't secret, checked again when the step is written. A secret field (ever a password, a secret `autocomplete`, masked by CSS, or named, labelled or placeheld as a password, key, pin, token or code) is written as `<password>`, and anything else as `<not recorded>`, each with a warning at its line that never quotes the text, so you fill it in. Every field you typed in is checked again whenever the page changes, and a drive writes typed text to its log only after that check. A name more than one element has keeps its step, with a warning too. With `--json` it prints the new `record` schema. `rehearse drive` now keeps its steps in `.rehearse/drive-steps.jsonl`, a `fill` step in a select chooses the option with that label, in drive and in flows, and a flow's `fill` step takes an optional `literal: true`, which types `with` as written instead of filling in `{{token}}`.

The flow runner is now `flow/5`, so flow observations cached by an earlier Rehearse are taken again once.

Trees and recorded names no longer hide pieces of a secret typed key by key: Rehearse remembers a secret field's whole value, not each prefix of it, so a button named "Run tests" stays as it is after a password `testpass9` is typed.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse --help lists the new record command, rehearse record --help says how to use it, and rehearse validate --help lists the record schema.
```
