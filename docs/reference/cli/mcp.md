---
added: 1.5.0
json: none
---

`rehearse mcp` is an [MCP](https://modelcontextprotocol.io) server on stdio, built to the pattern on
[MCP and skills](/reference/mcp/). An MCP client starts it, talks to it over stdin and stdout, and stops it. It opens
no port, and it runs until the client closes its stdin.

Its tools are six commands, each named with the command's word: `list`, `compare`, `drive`, `announce`, `answer` and
`try`. A call runs `rehearse <command> --json` in the folder the server started in, and answers with the object it
prints: in `structuredContent`, and as one line of JSON text. Each tool's `outputSchema` is the command's schema. Its
arguments are the command's words and flags, in camelCase, such as `announceFrom` for `--announce-from`. `drive` is
one tool, whose `step` argument names the step, and so is `try`, whose steps run a person's live try in the background
and answer with [`try-events`](/reference/json/#try-events). `announce` takes no `format`: it shapes only the words.

- **A refusal**, the [`error`](/reference/json/#error) object, is an error (`isError: true`), with no
  `structuredContent`. So is a call whose arguments the tool's input schema doesn't allow, with the code `usage`.
- **A drive step that failed** (`"ok": false`) is an error too, and keeps its `structuredContent`.
- **A comparison that isn't ok** is an answer, not an error: the finding is the answer.

A long call, such as `compare`, `announce` with `draft`, or `drive` or `try` with `start`, sends `notifications/progress` when
the client gives a progress token: each line the command writes to stderr, and at least every ten seconds a line
saying it is still working. `notifications/cancelled` stops the call as Ctrl-C stops the command: Rehearse stops what
the call brought up.

The following is the `.mcp.json` that starts the version the repository installs.

```json title=".mcp.json"
{
  "mcpServers": {
    "rehearse": { "command": "npx", "args": ["--no-install", "rehearse", "mcp"] }
  }
}
```

`--manifest` given to `rehearse mcp` is the manifest every call reads, unless a call names its own. Stdout carries
only the protocol, so `rehearse mcp --json` is a usage error. Progress and logs go to stderr.
