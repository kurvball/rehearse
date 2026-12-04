---
added: 0.1.0
json: init
flags:
  force:
    added: 0.1.0
    default: off
    says: Replaces a `rehearse.yaml` that is already there.
---

`init` writes into the current folder. It doesn't look for a manifest above it.

It exits 0 when it wrote the file, and 1 when a `rehearse.yaml` is already there and `--force` isn't given (code
`exists`).

The following runs `init` three times in an empty folder, shown as `/work/demo`.

```text title="Terminal"
$ rehearse init
Wrote /work/demo/rehearse.yaml.
Keep the blocks this repository has, then run `rehearse check`.

$ rehearse init
/work/demo/rehearse.yaml is already there. Give --force to replace it.

$ rehearse init --force --json
{"v":1,"file":"/work/demo/rehearse.yaml","replaced":true}
```
