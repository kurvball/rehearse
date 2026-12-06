---
added: 0.2.0
json: up
words:
  service:
    added: 0.2.0
    default: every one up in the checkout
    says: The services to stop.
flags:
  on:
    added: 0.2.0
    default: the checkout
    says: The checkout to stop them in.
  all:
    added: 0.2.0
    default: off
    says: Stops what Rehearse brought up in every checkout.
---

To stop a service, Rehearse runs its `down` command when it has one, ends its process group (`SIGTERM`, then `SIGKILL`
after 5 seconds; on Windows, the process and every process it started, with `taskkill /T /F`), and removes its scratch
folder. With `--json` and `--all`, `checkout` is `null`; `world` is always
`null`. It exits 0.

The following stops the shop's API, then finds nothing left to stop.

```text title="Terminal"
$ rehearse down
api is down (/work/shop)

$ rehearse down
Nothing Rehearse brought up is running.
```
