---
title: The changeset as intent
description: How a changeset says what a change means to change, so Rehearse reads it as announced changes, release notes come from it, and other tools check against it.
type: reference
---

A changeset already says, in words, what a change means to change. This page is the format that lets tools read that
too: Rehearse reads it as its announced changes, release tooling publishes its words as release notes, and a tool such
as Cast checks that a change to what an agent is told was announced. Every Kurvball tool follows this page; none
invents its own.

:::note
Rehearse reads changesets with `--announce-from changesets` from its next minor release. The format is fixed now, so
the other tools can follow it.
:::

## The format

A changeset keeps everything [Changesets](https://github.com/changesets/changesets) reads: its front matter, then its
summary. Below the summary, a fenced block whose language is `announce` names what the change means to change:

````md title=".changeset/two-decimal-prices.md"
---
'@acme/shop': minor
---

Prices are sent and written with two decimals.

```announce
rehearse: packages/api/items.hurl#The owner sees every item
rehearse: packages/report/*.rehearse.yaml
cast: pricing-assistant
```
````

Each line of the block is one target:

| Part     | What it is                                                                                                       |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| `<tool>` | The tool the target belongs to, before the first `:`. `rehearse` names a scenario; `cast` names a role.          |
| target   | What the tool knows it by. For `rehearse`, a scenario's id or a glob over ids, exactly as in an `announce.yaml`. |
| `— why`  | Optional, after a space, an em dash and a space: why this target changes, when it differs from the summary.      |

The summary is the `why` of every target that doesn't give its own. In the example, both scenarios are announced
with "Prices are sent and written with two decimals."

Blank lines and lines that start with `#` in the block are skipped. A changeset may hold more than one `announce`
block; their lines add up.

## Which changesets a change announces

A change announces what the changesets it **adds** say: the files under `.changeset/` that are on the head and not on
the base. A changeset already on the base was written for an earlier change, and says nothing about this one.
Changesets' own `config.json` and `README.md` are not changesets.

An empty changeset (`pnpm changeset --empty`, no packages in its front matter) may carry an `announce` block too: a
change no user would notice can still mean to change a scenario.

## What each tool does with it

- **Rehearse** reads the `rehearse:` lines with `rehearse compare --announce-from changesets`, beside or instead of an
  `announce.yaml`, as announced changes: a scenario they name that changed is **changed and said so**.
- **Release tooling** publishes the summary as release notes and drops every `announce` block from them and from the
  changelog: the block is for tools, not readers. Rehearse's own `release:version` drops it, and so does Marquee.
- **Cast** reads the `cast:` lines: a change to what an agent is told fails its check unless a changeset added by the
  same change announces that role.
- **Any other tool** reads only the lines of its own name and ignores the rest. A tool adds its name here before it
  reads one.

## Rules every reader keeps

- Read only the changesets the change adds, as above.
- Read only your own tool's lines, and ignore a tool name you don't know.
- Treat a line you can't read as a refusal to report, not a crash: say the changeset's file and the line.
- Never change a changeset: it belongs to the person who wrote it.

## Related

- [Announce what a change changes](/guides/announce/)
- [Versions and releases](/reference/versioning/)
- [RELEASING.md](https://github.com/kurvball/rehearse/blob/main/RELEASING.md), for how a changeset becomes a release
