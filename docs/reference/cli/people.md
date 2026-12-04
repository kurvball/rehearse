---
added: 0.1.0
json: people
flags:
  on:
    added: 0.1.0
    default: the checkout
    says: The checkout the sign-in runs in, and whose running services it uses.
---

To learn who gets a token, `people` runs the manifest's `signIn`, then each person's own `token`. It prints tokens
only with `--json`. When `signIn` names a service that isn't up in that checkout, `people` doesn't run the sign-in
and says why: bring the service up first with [`rehearse up`](#up).

It exits 0, even when the sign-in fails: the reason is in `said`.

In the shop fixture, `people` names everyone before the API is up, then signs them in once it is.

```text title="Terminal"
$ rehearse people
owner (default) — local: Runs the shop
member — local: A customer with an account
The sign-in needs the service api up in /work/shop: `rehearse up api`.

$ rehearse up api
…
$ rehearse people
owner (default) — local: Runs the shop · token (16 characters, hidden; --json prints it)
member — local: A customer with an account · token (17 characters, hidden; --json prints it)
variables: owner_role, member_role, shop
```

With `--json`, it prints the tokens too.

```json title="Terminal"
{
  "v": 1,
  "people": {
    "owner": { "role": "owner", "token": "local-owner-0001" },
    "member": { "role": "member", "token": "local-member-0002" }
  },
  "variables": { "owner_role": "owner", "member_role": "member", "shop": "main-street" },
  "about": {
    "owner": { "real": "local", "default": true, "describe": "Runs the shop", "signedIn": true },
    "member": {
      "real": "local",
      "default": false,
      "describe": "A customer with an account",
      "signedIn": true
    }
  },
  "signedIn": true,
  "said": null
}
```
