---
title: JSON contract
description: What every rehearse command prints with --json, field by field, generated from the schemas in schema/v1/, and the rules that keep it stable within v1.
---

Every command takes `--json` and prints one JSON object on stdout, and nothing else there. A JSON Schema in
`schema/v1/` describes each object, with a sample in `schema/v1/samples/`. An agent, a CI job or another tool reads
Rehearse only through these.

The following pipes one command's JSON into `rehearse validate`, which checks it against its schema.

```text title="Terminal"
$ rehearse services --json | rehearse validate services
It meets the services schema.
```

## The rule

- Every output carries `"v": 1`, the contract's major version.
- Within v1, an output only gains optional fields. A field typed as an open string (one whose schema gives examples,
  such as `failure`, `step` or `fidelity`) may gain new values. A verdict stays one of its five values.
- A reader ignores fields it doesn't know, and reads a value it doesn't know as “something else”, never as an error.
- A refusal is `{"v": 1, "ok": false, "error": {"code": "…", "says": "…"}}`, see [`error`](#error). It exits 2 for a
  usage error and 1 otherwise.

The schemas are JSON Schema 2020-12. Each `$id` is
`https://rehearse.kurvball.ca/schema/v1/<name>.schema.json`: the docs site serves each schema at its id. The
package exports them as `@kurvball/rehearse/schema/v1/*`, and a schema's `$ref` to another
(`common.schema.json#/$defs/…`) resolves beside it, at either address. [`rehearse validate`](/reference/cli/#validate)
checks a file or stdin against one.

Three answers fall outside the schemas: `rehearse <command> --help --json` prints `{"v": 1, "usage": "…"}`,
`rehearse --version --json` prints `{"v": 1, "version": "…"}`, and `rehearse compare --gate` prints a gate answer,
the shape every Kurvball tool answers a pull request report with (see
[Use Rehearse at a gate](/guides/gates/#answer-a-pull-request-report)).

## The schemas

Each command's output has a schema. So do a refusal, a line of `.rehearse/tries.jsonl`, and what Rehearse reads from
an import graph.

<!-- generated: outputs -->

The files you write have schemas too, and `rehearse validate` checks them the same way.

<!-- generated: inputs -->

`common.schema.json` holds what the others share.

## Shared definitions

`common.schema.json` defines these, and the outputs refer to them. It is not an output on its own.

<!-- generated: shared -->

<!-- generated: each output -->
