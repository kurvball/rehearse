---
title: MCP and skills
description: How a Kurvball tool serves agents. `<command> mcp` is a stdio MCP server whose tools mirror the commands and answer with the same JSON as `--json`, and `skill/<name>/SKILL.md` teaches the loop.
type: reference
---

An agent reaches a tool in two ways: it runs the command with `--json`, or it calls the tool's MCP server. Both give
the same answer. This page is the pattern every Kurvball tool follows for its server and its skill, so an agent that
knows one tool's JSON knows its tools, and one plugin can install them all.

## The server

`<command> mcp` starts an [MCP](https://modelcontextprotocol.io) server on stdio. The client starts it, talks to it
over stdin and stdout, and stops it. It opens no port.

- **Where it works.** In the directory it is started in, as the command does. Each call is independent, like one run
  of the command, and state between calls lives where the command keeps it. A `rehearse drive` session started
  through the server can be stepped from the terminal, and the other way round.
- **What it is.** The same code as the command, not a second implementation. A call runs what the command runs and
  answers with what the command prints.
- **Its name.** `serverInfo` gives the command's name, such as `rehearse`, and the package's version.
- **Its instructions.** One short paragraph: what the tool is for, and that the skill teaches its loop.
- **Stdout.** It carries only the protocol. Progress and logs go to stderr, as with the command.

## Tools mirror commands

Each tool is one command, named with the command's own word: `compare`, not `rehearse_compare`. Clients already
prefix a tool with its server's name. A command with steps, such as `rehearse drive <step>`, is one tool whose
`step` argument names the step.

| Part        | Mirrors                                                                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Name        | The command's word                                                                                                           |
| Description | The command's help, in a sentence or two, and the name of the schema it answers with                                         |
| Arguments   | The command's options, named as the long option in camelCase (`--announce-from` is `announceFrom`), and its positional words |
| Answer      | The command's `--json` object                                                                                                |

`--json` and `--help` are not arguments: a tool always answers with JSON, and its input schema is its help. An option
that only shapes text for a person is dropped too.

Each tool sets the MCP annotations that apply: `readOnlyHint` for a command that changes no file and starts nothing,
such as `list`, and `idempotentHint` where calling twice does no more than calling once.

### Which commands are tools

A command is a tool when an agent uses it in its loop, and its answer is safe in a transcript.

- A command that serves until stopped, such as `rehearse stage`, is not a tool. A tool that answers with its address,
  such as `open`, may be.
- A command whose answer holds a secret is not a tool. `rehearse people --json` prints tokens, so `people` is not one.

Each tool's docs list its tools.

### Rehearse's tools

[`rehearse mcp`](/reference/cli/#mcp) serves seven. `people` answers with tokens, so it is not a tool. A person's live
try, which `rehearse try` holds open, is the tool `try`, and the stage, which `rehearse stage` holds open, is the tool
`stage`, each one step at a time.

| Tool       | Command                 | Schema                                        | Annotations                               |
| ---------- | ----------------------- | --------------------------------------------- | ----------------------------------------- |
| `list`     | `rehearse list`         | [`list`](/reference/json/#list)               | `readOnlyHint`, `idempotentHint`          |
| `compare`  | `rehearse compare`      | [`comparison`](/reference/json/#comparison)   | `idempotentHint`; `destructiveHint` false |
| `drive`    | `rehearse drive <step>` | [`drive`](/reference/json/#drive)             | none: each step acts on the product       |
| `announce` | `rehearse announce`     | [`announce`](/reference/json/#announce)       | `idempotentHint`; `destructiveHint` false |
| `answer`   | `rehearse answer`       | [`try`](/reference/json/#try)                 | `destructiveHint` false                   |
| `try`      | `rehearse try <step>`   | [`try-events`](/reference/json/#try-events)   | `destructiveHint` false                   |
| `stage`    | `rehearse stage <step>` | [`stage-state`](/reference/json/#stage-state) | `destructiveHint` false                   |

`announce` without `draft` changes no file and starts nothing, but with `draft` it runs a comparison, and a tool's
annotations hold for every call, so it doesn't claim `readOnlyHint`.

## Answers

A tool's answer is its command's `--json` object: the same `v`, the same fields, the same scrubbing. No field exists
only for MCP.

| Result field        | Holds                                                                         |
| ------------------- | ----------------------------------------------------------------------------- |
| `structuredContent` | The object                                                                    |
| `content`           | One text block holding the same object as one line of JSON, for older clients |
| `outputSchema`      | On the tool: the command's v1 schema, with its `$id` and its `$ref`s inlined  |

### Errors

`isError` is true when the command didn't do what was asked:

- **A refusal**, the [`error`](/reference/json/#error) object: `content` holds it, and `structuredContent` is left
  out, since it doesn't meet the tool's output schema.
- **A failed step**, such as a `drive` step with `"ok": false`: both hold the step's object, which meets its schema.

A command that did its work and found something wrong is not an error. A comparison with changes nobody announced
answers with `"ok": false` and `isError: false`: the finding is the answer.

A tool called with arguments its schema doesn't allow is refused the same way, with the `usage` code the command uses.

### Long calls

A call that takes more than a few seconds, such as a comparison, sends `notifications/progress` when the client gives
a progress token, at least every ten seconds, with the same lines the command writes to stderr. A client that resets
its timeout on progress then waits for it. `notifications/cancelled` stops the call as Ctrl-C stops the command.

A command that refuses to run twice at once refuses the same way through the server.

## Use a server

Claude Code starts a server from the repository's `.mcp.json`. The following runs the version the repository
installs.

```json title=".mcp.json"
{
  "mcpServers": {
    "rehearse": { "command": "npx", "args": ["--no-install", "rehearse", "mcp"] }
  }
}
```

Any MCP client that starts a stdio server does the same with that command line.

## The skill

Each tool ships one skill, `skill/<name>/SKILL.md`: in its repository, in its package (`files` includes `skill/`), and
on its docs site at `/SKILL.md`.

- **Front matter:** `name`, the tool's name, and `description`, which says when to use it: the files that mark a
  repository as using the tool, and the requests it answers.
- **The loop,** in order, as the agent works through it.
- **Each step through either path:** the MCP tool when the server is there, the command with `--json` when it isn't.
  The answers are the same, so the skill teaches each field once.
- **The rules,** such as never printing a secret, and stopping what you start.

A skill is plain Markdown with no tool-specific syntax, so Cast can take it as a role later.

## The plugin

One Claude Code plugin, from `kurvball/agent-tools`, installs every tool's server and skill. Each tool gives it two
things: the command line that starts its server, and the path of its skill in the package. The server and the skill
stay in the tool's own package, versioned with it.

## Versions

A tool's MCP tools are part of its public contract, beside its commands:

- Adding a tool, or an optional argument, is a minor release.
- Removing or renaming a tool or an argument, or changing what it means, is a major release.
- An answer's shape follows its JSON schema's rules: a new shape is a new schema version.

## A tool follows this page when

- `<command> mcp` starts a stdio server and writes nothing but the protocol on stdout.
- Every tool is a command, named with its word, its arguments its options.
- Every answer is the command's `--json` object, in `structuredContent` and as text, with the command's schema as
  `outputSchema`.
- `isError` is true for a refusal or a failed step, and false for a finding.
- No tool answers with a secret, and no tool serves until stopped.
- A test calls each tool through an MCP client and checks its answer meets the same schema as the command's
  `--json`.
- `skill/<name>/SKILL.md` ships in the package and teaches both paths.

## Related

- [JSON contract](/reference/json/), the answers every tool returns
- [Rehearse for agents](/guides/agents/)
- [Agent skill](/agent-skill/)
- [The changeset as intent](/reference/changesets/), the other pattern Rehearse sets for the family
