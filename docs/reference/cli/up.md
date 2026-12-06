---
added: 0.2.0
json: up
words:
  service:
    added: 0.2.0
    default: every service
    says: The services to bring up.
flags:
  on:
    added: 0.2.0
    default: the checkout
    says: The folder to bring them up in.
  repository:
    added: unreleased
    default: each repository at its `base`
    says: Brings the services from [another repository](/reference/manifest/#repositories) up at this ref or folder, as `billing=feature-x`. Once for each repository.
  world:
    added: 0.2.0
    default: '`defaults.world`, else the world marked `default`'
    says: The world to build.
  real:
    added: 0.2.0
    says: Uses the real dependency in place of that stand-in. The stand-in needs a `real` entry.
---

In order, `up` does these things:

1. copies the manifest's `overlay` into the checkout;
2. keeps to `budget.services`: it stops services up in other checkouts until there is room;
3. runs each world's `before`, from the root of the chain, when a service is coming up;
4. brings each service up and waits until it is ready;
5. runs each world's `add`, from the root of the chain.

A world's commands get `$REHEARSE_URL`, the default service's URL once it is up, as they do in a run or a comparison,
so a world written with [`worldMain`](/reference/manifest/#worlds) needs no `--url`. A service already up in that
checkout is left as it is, and the world isn't built again on it.

It exits 0. It exits 1 when a service doesn't come up (code `service`), a world doesn't build (`world`) or isn't
declared (`no_world`), a service isn't declared (`no_service`), or a stand-in has no real one (`no_real`). It exits 2
when `--real` names no stand-in.

In the shop fixture, `up` brings the API up with its default world.

```text title="Terminal"
$ rehearse up
api is up at http://127.0.0.1:35245 (pid 404192)
World: stocked.
Stop with `rehearse down`.
```

Progress goes to stderr: `Bringing api up in /work/shop: node packages/api/server.mjs --port 35245`, then
`api is ready at http://127.0.0.1:35245 (268 ms).`

The following is `rehearse up api --world empty --real payments --json`. A stand-in replaced by the real one shows as
`<name>:real`.

```json title="Terminal"
{
  "v": 1,
  "checkout": "/work/shop",
  "world": "empty",
  "services": [
    {
      "name": "api",
      "checkout": "/work/shop",
      "url": "http://127.0.0.1:43679",
      "port": 43679,
      "pid": 405692,
      "since": "2026-12-03T20:57:47.052Z",
      "standins": ["payments:real"]
    }
  ]
}
```
