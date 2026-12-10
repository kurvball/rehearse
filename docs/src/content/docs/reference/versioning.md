---
title: Versions and releases
description: What Rehearse promises from one version to the next, what counts as breaking, and how to pin a release.
type: reference
---

Rehearse follows [semantic versioning](https://semver.org/spec/v2.0.0.html). A version is `major.minor.patch`:

- a **patch** release fixes something and changes no shape or meaning;
- a **minor** release adds something: a command, a flag, an MCP tool or argument, a manifest key, an optional field in
  an output;
- a **major** release may break what worked, and its changelog section says how.

## What counts as breaking

Agents, CI gates and other tools read Rehearse only through what it prints, how it exits and the files it reads. So
these are Rehearse's public API. Changing any of them in a way that could break a reader is a major release:

| Public                                                                                                             | Breaking                                                                             |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| The commands and their flags ([CLI](/reference/cli/))                                                              | a command or flag removed or renamed, or doing something else                        |
| The MCP tools `rehearse mcp` serves, and their arguments ([MCP and skills](/reference/mcp/#rehearses-tools))       | a tool or argument removed or renamed, or doing something else                       |
| Rehearse's GitHub Action, its inputs and outputs ([Fail CI on a slip](/recipes/ci-gate/#choose-what-it-compares))  | an input or output removed or renamed, or doing something else                       |
| The exit codes: 0, 1 and 2 ([CLI](/reference/cli/#output-and-exit-codes))                                          | a code that means something else                                                     |
| The JSON outputs, as `schema/v1/*.schema.json` describes them ([JSON contract](/reference/json/))                  | a field removed, renamed, or of another type or meaning                              |
| `rehearse.yaml` ([rehearse.yaml](/reference/manifest/))                                                            | a key removed or renamed, or meaning something else; a file that read before refused |
| The scenario files: `*.flow.yaml`, `*.rehearse.yaml`, announcements ([Scenario files](/reference/scenario-files/)) | the same                                                                             |
| Scenario ids (`file#name`) and the stage's address (`?s=<id>`)                                                     | an id or a link that named a scenario naming another, or none                        |
| The package's exports: `@kurvball/rehearse`, `@kurvball/rehearse/worlds`, `@kurvball/rehearse/schema/v1/*`         | a name removed, or of another type                                                   |

A new command, flag or MCP tool, or a new optional argument to a tool, is a minor release: nothing that worked
stops working. An MCP tool answers with its command's JSON, so its answer follows the JSON outputs' rules.

A new optional field in a JSON output is not breaking: readers ignore what they don't know. Open string fields
(a kind, a driver, a layout) may gain values in a minor release too: a reader treats a value it doesn't know as
unknown, as the [JSON contract](/reference/json/) says.

What a scenario observes can change in any release, when a runner learns to see more: its runner version (such as
`call/2`) goes up, and cached baselines run again. That changes verdicts only where the product changed.

### A JSON shape never changes inside its version

Each output has a schema in `schema/v1/` and prints `"v": 1`. A shape that has to change gets a new file in
`schema/v2/`, prints `"v": 2`, and ships in a major release. A `schema/v1/` file is never edited to describe
another shape, so a tool that validates against v1 never sees v1 change under it. The only edit a v1 schema
takes is a new optional field.

### The SDK

`@kurvball/rehearse` is the SDK: what a program can use without going through the CLI.

- `runCli(argv, { cwd, env, progress })` runs one command line as `rehearse` would and returns what to print:
  `{ json, text, code }`, with `refused: true` when its words belong on stderr. It never exits the process: the
  caller does.
- `bringUp(manifest, service, checkout, options)` brings one service up in a checkout and waits until it is ready.
  The caller stops it with `bringDown(manifest, running)`.
- `keysOut(manifest, { check })` lists the keys a manifest names as `rehearse keys --json` does, and
  `keepKey(manifest, name, value)` keeps one on this computer as `rehearse keys add` does, refusing what it refuses.
  `withoutKeys(text)` replaces each key Rehearse gave in this process with `{{key:<name>}}`.
- `upOrder(manifest)` lists a manifest's services in the order `rehearse up` starts them, each after the services it
  names by `{{<name>_url}}` or `{{<name>_port}}`. `withWhatTheyName(manifest, names)` gives those services with the
  ones they name, in the same order, and `servicesNamedBy(manifest, service)` the services one service names.
- A `RehearseError` is a refusal: its `code` is stable, and its `says` is for people.
- `@kurvball/rehearse/worlds` exports `defineWorld` and `worldMain`, to write [worlds](/reference/manifest/#worlds)
  in TypeScript.

## Pin a release

Each release is a tag, `vX.Y.Z`, a version of `@kurvball/rehearse` on npm, and a GitHub Release on
[kurvball/rehearse](https://github.com/kurvball/rehearse/releases) with the package's tarball attached,
`kurvball-rehearse-X.Y.Z.tgz`. A release from `main` is npm's `latest`; a fix to an older line is published under
`release-<major>.x`.

The following pins 1.3.0 exactly. `@kurvball/rehearse@^1` takes every release of the 1 line instead.

```sh title="Terminal"
pnpm add -D --save-exact @kurvball/rehearse@1.3.0
```

Every version is published from the Release workflow through npm's trusted publishing, with a provenance statement
that ties it to its commit and workflow run. `npm audit signatures` checks it.

To keep the tarball in your repository instead, download it from the release's page, or build it from the tag, and
add it by its path, such as `./vendor/kurvball-rehearse-1.3.0.tgz`. The following builds it from the tag.

```sh title="Terminal"
git clone --branch v1.3.0 https://github.com/kurvball/rehearse.git
cd rehearse
pnpm install
pnpm pack
```

Your `package.json` then names that exact version or tarball, so every install gets it until you change it.

## Where to read what changed

Every version's section is in the [changelog](/changelog/), and in the notes of its GitHub Release. A major version
also gets an [upgrade guide](/upgrade/). This site documents the version its header shows, and each command, flag and
schema in the reference says the version it was added in.
[RELEASING.md](https://github.com/kurvball/rehearse/blob/main/RELEASING.md) says how a release and a hotfix
are made.

## Related

- [CLI](/reference/cli/)
- [JSON contract](/reference/json/)
- [rehearse.yaml](/reference/manifest/)
- [Changelog](/changelog/)
