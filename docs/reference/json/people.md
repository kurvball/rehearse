---
added: 0.1.0
fields:
  people: 'Each signed-in person: a token, or `token` and each field the sign-in gave beside it.'
  about.<name>.default: Whether scenarios run as them by default.
  about.<name>.describe: Who they are.
---

Names in `people` and `about` match `[A-Za-z_][A-Za-z0-9_-]*` and are never `you`, `nobody` or `api`.
