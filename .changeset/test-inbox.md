---
'@kurvball/rehearse': minor
---

Rehearse has a test inbox. With `inbox: {}` in `rehearse.yaml`, it runs its own SMTP server as the service `inbox`, on a free port on 127.0.0.1: it keeps every message a service sends it, takes any sign-in, and sends nothing on. A service that names `{{inbox_url}}` (`smtp://127.0.0.1:<port>`) or `{{inbox_port}}` brings it up first. `rehearse inbox [--on <checkout>] [--to <address>] [--json]` lists what it kept while up, oldest first: who sent each message and to whom, its subject, its text and its links (schema `inbox`). `rehearse down` now stops a service before the services it names.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse --help lists inbox, rehearse inbox --help says how to use it, and rehearse validate --help lists the inbox schema.
```
