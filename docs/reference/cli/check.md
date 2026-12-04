---
added: 0.1.0
json: check
flags:
  on:
    added: 0.1.0
    default: the checkout
    says: The folder to read scenario files from.
---

`check` reads `rehearse.yaml` and every scenario file its globs find. It exits 0 when every file reads, and 1 when a
scenario file is refused, or the manifest is.

In the shop fixture, every file reads.

```text title="Terminal"
$ rehearse check
/work/shop/rehearse.yaml reads well.
  base       main
  services   1
  people     2
  worlds     2
  stand-ins  1
  pieces     0
  flows      0
  calls      7
  files      1
```

In a repository with three files Rehearse can't read, `check` lists each, with its line when it knows it, and exits 1.

```text title="Terminal"
✗ flows/settings.reach.ts: Rehearse reads a flow module’s default export as plain data, and couldn’t: line 3: “name” needs a value after a colon (a shorthand is code, not a literal).
✗ calls/items.hurl:5: the filter nth isn’t read by Rehearse
✗ calls/login.hurl:3: [FormParams] isn’t read by Rehearse: it reads Hurl’s plain part
```
