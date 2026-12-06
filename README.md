<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/brand/readme-dark.png">
    <img alt="Rehearse" src=".github/brand/readme-light.png" width="640">
  </picture>
</h1>

Rehearse a change before it ships.

[Docs](https://rehearse.kurvball.ca/) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) ·
[Changelog](CHANGELOG.md)

Rehearse sits beside any repository. It brings the product up, signs in as named people, starts from named worlds
with stand-ins for what can't run, runs scenarios on a baseline and on the head, and compares them. A person tries any
scenario on one page, the stage. An agent does the same through commands that print JSON.

```bash
rehearse compare --base main
```

```text
11 as on the base · 1 new · 1 changed and said so · 4 changed without saying so · 1 fails on the head
```

## What a repository declares

One file, `rehearse.yaml`. Every block is optional: a repository declares what it has. `rehearse init --detect` writes
it from what it finds: the base branch, the install, a service for each app's dev server, and the scenarios.

```yaml
base: main
services:
  api:
    up: pnpm --filter api serve --port {{port}}
    port: auto
    ready: http://127.0.0.1:{{port}}/health
signIn: 'node scripts/people.mjs --api {{api_url}}'
people:
  owner: { default: true }
worlds:
  one-org: { add: 'node scripts/seed.mjs --api {{api_url}}', default: true }
scenarios:
  pieces: ['packages/ui/src/**/*.stories.tsx']
  calls: ['apps/api/src/**/*.hurl']
  files: ['**/*.rehearse.yaml']
  flows: ['**/*.flow.yaml']
```

Scenarios use formats agents already write:

| Kind  | Format                                | What is compared                               |
| ----- | ------------------------------------- | ---------------------------------------------- |
| piece | Storybook's CSF, beside the component | the accessibility tree, errors, axe violations |
| flow  | steps by accessible name              | the accessibility tree after each step         |
| call  | Hurl's plain part, beside the handler | status and body, with ids and times set aside  |
| file  | `*.rehearse.yaml`: input, run, output | the output's fields, by column                 |

## Commands

| Command                                     | What it does                                                |
| ------------------------------------------- | ----------------------------------------------------------- |
| `rehearse init [--detect]`                  | Writes `rehearse.yaml`, filled in from the repo             |
| `rehearse check`                            | Reads the manifest and every scenario file                  |
| `rehearse services`, `people`, `worlds`     | What can come up, who you can be, where you start           |
| `rehearse list [--affected <file>…]`        | The scenarios, or those a change reaches, and why           |
| `rehearse up`, `rehearse down`              | Brings services up with a world, and stops them             |
| `rehearse run <scenario> [--on <checkout>]` | One observation of one scenario                             |
| `rehearse compare [--base <ref>]`           | Every scenario on the base and the head, compared           |
| `rehearse announce [--draft]`               | What the change announces, or a draft to rewrite            |
| `rehearse drive <step>`                     | One step for an agent: click, fill, snapshot…               |
| `rehearse record <file> [--from-drive]`     | Writes a flow from a click-through or a drive               |
| `rehearse clean`                            | Removes old base checkouts, runs and comparisons            |
| `rehearse answer <scenario> --works --by …` | Keeps a Works or Doesn't, with who gave it                  |
| `rehearse validate <schema> [file]`         | Checks a file or stdin against a schema in v1               |
| `rehearse mcp`                              | Serves list, compare, drive, announce, answer, try over MCP |

Every command takes `--json` and prints one object described by a schema in [`schema/v1/`](schema/v1/). Within v1 an
output only gains optional fields and new values in open fields, so a reader ignores what it doesn't know.

```bash
rehearse services --json | rehearse validate services
```

## Examples

Rehearse runs on [Kurvball](https://www.kurvball.ca) from a scratch clone, with every kind of scenario compared. See
[examples/kurvball](examples/kurvball/): its `prove.sh` makes the whole proof again.

## Status

Rehearse 1.0 is built on [the decisions in its design](docs/plans/v1.md). [CHANGELOG.md](CHANGELOG.md) says what each version
changed, and [RELEASING.md](RELEASING.md) how a change gets its changeset and how a release and a hotfix go. Each
release is a tag, a version on [npm](https://www.npmjs.com/package/@kurvball/rehearse) published with provenance, and a
[GitHub Release](https://github.com/kurvball/rehearse/releases) with the package's tarball.

It runs on its own. Other tools read it only through its JSON commands, and [Ashlar](https://github.com/kurvball/ashlar), when present, lends it an import
graph. Neither is required.

## Name

The package is `@kurvball/rehearse`; its command is `rehearse`. The bare name `rehearse` is taken on npm and on PyPI by
unrelated projects. Install it with `pnpm add -D @kurvball/rehearse`.

## Licence

MIT, [Copyright (c) 2026 Kurvball](LICENSE). The licence covers the code, not the names: Kurvball, Rehearse and Ashlar
are Kurvball's, and a fork that changes the code should go by another name.

## Contributing

Ask a question or propose an idea in [Discussions](https://github.com/kurvball/rehearse/discussions); report a bug with
the [bug form](https://github.com/kurvball/rehearse/issues/new/choose). [CONTRIBUTING.md](CONTRIBUTING.md) says what is
likely to be accepted, [AI_POLICY.md](AI_POLICY.md) how to contribute with AI tools, and [SECURITY.md](SECURITY.md) how
to report a security problem privately.
