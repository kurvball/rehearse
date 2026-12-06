---
added: 0.1.0
json: services
---

`services` lists every service in every checkout. Its `up` and `url` are shown before their placeholders are filled,
and `running` lists each copy that is up, one per checkout. A service from
[another repository](/reference/manifest/#repositories) names it in `repository`, and each of its running copies
gives the folder it runs in as `root`. It exits 0.

In the shop fixture, with the API up, `services` prints the following.

```text title="Terminal"
$ rehearse services
api
  `node packages/api/server.mjs --port {{port}}` at http://127.0.0.1:{{port}}
  up: http://127.0.0.1:35245 (/work/shop)
  stand-ins: payments
```

With `--json`, it prints the same as one object.

```json title="Terminal"
{
  "v": 1,
  "services": [
    {
      "name": "api",
      "describe": null,
      "up": "node packages/api/server.mjs --port {{port}}",
      "cwd": null,
      "url": "http://127.0.0.1:{{port}}",
      "port": "auto",
      "ready": { "http": "http://127.0.0.1:{{port}}/health" },
      "down": null,
      "isolate": { "env": "SHOP_STATE" },
      "drive": null,
      "keys": {},
      "repository": null,
      "standins": ["payments"],
      "running": [
        {
          "checkout": "/work/shop",
          "url": "http://127.0.0.1:35245",
          "port": 35245,
          "pid": 404192,
          "since": "2026-12-03T20:57:01.677Z"
        }
      ]
    }
  ]
}
```
