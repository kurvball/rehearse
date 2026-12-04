---
added: 0.1.0
json: validate
words:
  schema:
    added: 0.1.0
    says: The schema to check against, one of those its usage lists.
  file:
    added: 0.1.0
    default: stdin
    says: The JSON or YAML file to check.
---

Each error names where it is and, when the text has more than one line, its line. `validate` exits 0 when the file
meets the schema, 1 when it doesn't, and 2 when the schema isn't one of Rehearse's.

The following checks the output of `services`, then a manifest with a mistake, in words and in JSON.

```text title="Terminal"
$ rehearse services --json | rehearse validate services
It meets the services schema.

$ rehearse validate manifest rehearse.yaml
✗ line 5: services.api has no field “readdy”.

$ rehearse validate manifest rehearse.yaml --json
{"v":1,"ok":false,"schema":"manifest","file":"rehearse.yaml","errors":[{"at":"services.api","line":5,"says":"services.api has no field “readdy”."}]}
```
