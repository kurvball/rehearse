---
added: unreleased
json: inbox
flags:
  on:
    added: unreleased
    default: the checkout
    says: The checkout whose inbox to read.
  to:
    added: unreleased
    default: everyone
    says: Lists only the mail sent to this address, in any case.
---

`inbox` lists the mail Rehearse's test inbox kept in a checkout, oldest first: who sent each message and to whom, its
subject, and its links. With `--json` it adds each message's text, its links and whether it has HTML. The inbox keeps
mail only while it is up, and `rehearse down` empties it; while it is down, `inbox` says so, and `url` is `null`. A
manifest with no `inbox` is refused with the code `no_inbox`. It exits 0. [The manifest's `inbox`](/reference/manifest/#inbox)
says how a service sends mail to it.

The following brings the shop's API up, with the inbox before it, has it send a sign-in link, and reads the link.

```text title="Terminal"
$ rehearse up api
inbox is up at smtp://127.0.0.1:41733 (pid 48120)
api is up at http://127.0.0.1:41734 (pid 48121)
Stop with `rehearse down`.
$ curl -s -X POST http://127.0.0.1:41734/sign-in -d email=ada@example.com
$ rehearse inbox
Rehearse's inbox at smtp://127.0.0.1:41733 kept one message:

000001  2026-12-06 10:02  Shop <orders@shop.example> → ada@example.com
  Your sign-in link
  http://127.0.0.1:5173/sign-in?code=4821
```
