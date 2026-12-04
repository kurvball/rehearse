---
added: 0.1.0
json: worlds
---

`worlds` lists each world with the chain of worlds it is built from. It exits 0.

The shop fixture has two worlds.

```text title="Terminal"
$ rehearse worlds
empty — No items
stocked (default) — Three items in stock
  built from empty → stocked
```

With `--json`, it prints the same as one object.

```json title="Terminal"
{
  "v": 1,
  "worlds": [
    {
      "name": "empty",
      "describe": "No items",
      "extends": null,
      "chain": ["empty"],
      "add": null,
      "default": false
    },
    {
      "name": "stocked",
      "describe": "Three items in stock",
      "extends": "empty",
      "chain": ["empty", "stocked"],
      "add": "node seed.mjs {{api_url}}",
      "default": true
    }
  ]
}
```
