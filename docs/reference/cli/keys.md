---
added: unreleased
json: keys
words:
  key:
    added: unreleased
    says: With `add`, the key to keep on this computer, by its name in the manifest's `keys`.
flags:
  check:
    added: unreleased
    default: off
    says: Looks each key up, and says whether it is there. Never prints a key.
---

`keys` lists the keys the manifest names: where each comes from, and which services get it, as which variable. It
never prints a key. With `--check` it looks each one up, as a service starting would, and says what it found: `found`,
`missing`, `live` (it, or its `op://` reference, says live or production), `short` (fewer than 8 characters) or
`unreadable` (the password manager or key store didn't answer). A password manager may ask you to unlock it. It exits
0, or 1 with `--check` when a key isn't there. [The manifest's `keys`](/reference/manifest/#keys) says where keys come
from.

The following lists the shop's two keys, then checks them.

```text title="Terminal"
$ rehearse keys
payments, from op://Shop/Payments/test secret key, for api as PAYMENTS_KEY
carrier, from this computer (the Secret Service), for api as CARRIER_KEY
$ rehearse keys --check
payments, from op://Shop/Payments/test secret key, for api as PAYMENTS_KEY
  It's there.
carrier, from this computer (the Secret Service), for api as CARRIER_KEY
  It isn't kept on this computer: add it with `rehearse keys add carrier`. Where to find it: The carrier's developer page, under Sandbox keys
```

`rehearse keys add <key>` keeps a key on this computer, in its own key store, for every project here that names it.
Type it after the prompt, where it isn't shown, or pipe it in: Rehearse reads stdin to its end, less one final newline.
It refuses a key that looks live or is shorter than 8 characters (code `live_key` or `key`, exit 1), one with spaces,
control characters or letters outside ASCII (code `key`), a name the manifest doesn't have (code `no_key`, exit 1), and
a key with a `from`, which is changed in its password manager (exit 2). With `--json` it prints the key's row, checked.

```text title="Terminal"
$ rehearse keys add carrier
The key carrier (it isn't shown), then Enter:
carrier is kept on this computer, in the Secret Service.
```

With `--json`, `keys --check` prints the same as one object.

```json title="Terminal"
{
  "v": 1,
  "kept": "the Secret Service",
  "keys": [
    {
      "name": "payments",
      "from": "op://Shop/Payments/test secret key",
      "find": null,
      "services": [{ "service": "api", "env": "PAYMENTS_KEY" }],
      "state": "found",
      "says": "It's there."
    },
    {
      "name": "carrier",
      "from": null,
      "find": "The carrier's developer page, under Sandbox keys",
      "services": [{ "service": "api", "env": "CARRIER_KEY" }],
      "state": "missing",
      "says": "It isn't kept on this computer: add it with `rehearse keys add carrier`. Where to find it: The carrier's developer page, under Sandbox keys"
    }
  ]
}
```
