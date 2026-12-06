---
'@kurvball/rehearse': minor
---

`rehearse init --detect` names the keys each service needs: the secret-looking environment variables its code reads or its `.env.example` names (a last word such as `KEY`, `SECRET`, `TOKEN` or `PASSWORD`), by name only, never a value, and never from `.env`. It writes each under `keys` with no `from`, gives it to the service under its own `keys`, and says how to keep it.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse init --help says --detect also names the keys services read.
```
