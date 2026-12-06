---
added: 0.2.0
json: observation
words:
  scenario:
    added: 0.2.0
    says: The scenario's id, as `rehearse list` shows it. When no id matches, the first scenario whose id ends with it, or whose name is it, runs.
flags:
  on:
    added: 0.2.0
    default: the checkout
    says: Where to run it. A ref is checked out under `.rehearse/checkouts/`.
  repository:
    added: unreleased
    default: each repository at its `base`
    says: Runs the services from [another repository](/reference/manifest/#repositories) at this ref or folder, as `billing=feature-x`. Once for each repository.
  world:
    added: 0.2.0
    default: the scenario's own
    says: Runs it from this world.
  as:
    added: 0.2.0
    default: the scenario's own
    says: Runs it as this person.
  real:
    added: 0.2.0
    says: Uses the real dependency in place of that stand-in.
  keep:
    added: 0.2.0
    default: off
    says: Leaves the services it brought up running. Stop them with `rehearse down`.
  parallel:
    added: 1.3.0
    default: 1
    says: Runs up to this many groups of scenarios at once, as [`compare --parallel`](#compare) does. `run` runs one scenario, one group, so it takes the flag for scripts that pass the same flags to both; with `--keep`, it does one thing at a time.
---

`run` copies the overlay in, brings up the services the scenario needs (all of them when its world adds anything, and
the sign-in's service), builds the world, signs in, runs the scenario, and stops what it brought up. It uses services
already up in that checkout when they hold the same world. When they hold another world, it doesn't run the scenario
and says so: stop them with `rehearse down`, or give `--world`.

Rehearse keeps an observation of a clean commit in the baseline cache, so a later `compare` can read it.

It exits 0 when the scenario passes; 1 when it fails or couldn't run, or no scenario has that id (code
`no_scenario`); and 2 when no scenario is named.

The following runs one call that passes and one that fails.

```text title="Terminal"
$ rehearse run "packages/api/items.hurl#The owner sees every item"
✓ The owner sees every item  (packages/api/items.hurl#The owner sees every item)
  on /work/shop at bfa1a3d5b868 · world stocked · as owner
  GET /items as owner → 200
  stand-ins: payments (fake)

$ rehearse run "packages/api/items.hurl#The count is right"
✗ The count is right  (packages/api/items.hurl#The count is right)
  on /work/shop at bfa1a3d5b868 · world stocked · as owner
  GET /items/count as owner → 200
  stand-ins: payments (fake)
  line 30: jsonpath "$.count" == 3
    expected 3, got 2
```

With `--json`, the failing run prints this observation.

```json title="Terminal"
{
  "v": 1,
  "ok": false,
  "scenario": {
    "id": "packages/api/items.hurl#The count is right",
    "kind": "call",
    "name": "The count is right",
    "file": "packages/api/items.hurl",
    "line": 26,
    "area": "@shop/api",
    "from": "checkout",
    "definition": "aa6cb16c288d575a"
  },
  "checkout": {
    "path": "/work/shop",
    "ref": null,
    "commit": "bfa1a3d5b868111551e3b7912257f1390d5efd7e",
    "dirty": false
  },
  "world": "stocked",
  "person": "owner",
  "standins": [
    {
      "name": "payments",
      "replaces": "The payment provider",
      "by": "packages/api/server.mjs (its fake provider)",
      "fidelity": "fake",
      "real": false
    }
  ],
  "failures": [{ "line": 30, "text": "jsonpath \"$.count\" == 3", "expected": "3", "got": "2" }],
  "broke": null,
  "observed": {
    "kind": "call",
    "request": "GET /items/count",
    "who": "owner",
    "status": 200,
    "contentType": "application/json",
    "body": { "count": 2 },
    "tries": [],
    "before": 4
  },
  "artifacts": [],
  "ms": 27,
  "at": "2026-12-03T20:57:37.295Z",
  "rehearse": "1.0.0",
  "runner": "call/2",
  "cacheKey": null,
  "cached": false
}
```

`before: 4` says four earlier calls in the file ran first, since a call's answer can depend on what they did.
`cacheKey` is `null` here because the run used a service someone else left up: Rehearse can't vouch for its state, so
it doesn't cache what ran on it.
