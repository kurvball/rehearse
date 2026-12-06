# Contributing to Rehearse

Thank you for helping. Rehearse has one maintainer, so this file starts with what is likely to be accepted, then says how
the project is built and what a change needs before it merges.

## What is likely to be accepted

- **Bug fixes** with a test that failed before the fix.
- **Docs fixes**: a wrong command, a broken example, a sentence that misleads. Typos and docs fixes need no issue.
- **Work on an issue labelled `accepted`**: the maintainer has agreed it should be done.

Less likely: a new kind of scenario, a new command or a new manifest key nobody agreed to first, a change to the JSON
contract in `schema/v1/` (see [The contract](#the-contract)), and broad refactors or restyling.

## Where things go

- **A question** goes to [Discussions](https://github.com/kurvball/rehearse/discussions), in Q&A.
- **An idea** goes to Discussions, in Ideas. When the maintainer agrees, the maintainer opens an issue labelled `accepted`.
- **A bug** goes to the [bug form](https://github.com/kurvball/rehearse/issues/new/choose), which labels it
  `needs-triage`.
- **A security problem** is reported privately, as [SECURITY.md](SECURITY.md) says, never in a public issue or
  discussion.

Issues are for bugs and accepted work. A pull request links a bug issue or an accepted issue; docs fixes and typos link
nothing.

## Claiming an issue

Say in the issue that you are taking it, and open a draft pull request when you start. An issue nobody has claimed is
free; one claimed with no pull request after two weeks is free again.

## Reply times

- An issue or a pull request gets a first reply within 7 days.
- An issue labelled `needs-info` closes after 14 days without an answer. You can reopen it at any time.
- A pull request closes after 30 days without a response to a review.
- A security report is acknowledged within 3 business days, as [SECURITY.md](SECURITY.md) says.

No bot closes an accepted issue for its age.

## Contributions written with AI

Rehearse is built with agents, and [AGENTS.md](AGENTS.md) is there so yours works well here. [AI_POLICY.md](AI_POLICY.md)
is the rule: say which tools you used, understand every line you send, and write issues and pull request descriptions
yourself.

## Set up

You need Node 22.18 or later and pnpm 11.

```bash
pnpm install
pnpm build
node dist/cli.js --help
```

`pnpm build` runs `scripts/build.mjs`, which builds `dist/`: the CLI and the SDK with `tsc`, the stage's page with its
own `tsconfig.json` in `src/stage/client/`, and the page's static files (HTML, CSS, SVG) copied beside it.

The piece and flow tests drive Chromium through Playwright. Install it once:

```bash
pnpm exec playwright-core install chromium
```

## The checks

Every change passes the same checks CI runs:

```bash
pnpm lint        # no private names, Ashlar's rules, oxlint and Prettier
pnpm typecheck   # TypeScript, strict
pnpm test        # Vitest, one worker, one file at a time
pnpm docs:build  # the docs site, with no warnings
```

Tests run with one worker on purpose: browser tests are heavy, and many machines are shared.

CI also runs the tests on Windows, where commands run in Git for Windows' `sh`. The tests that don't pass there yet are
named in `test/not-yet-on-windows.ts`, each by its full name as Vitest prints it (`suite > test`), and the Vitest config
skips them on Windows only. A change keeps every other test passing there; a fix for one takes it off the list.

## How the code is laid out

| Folder                                        | What is there                                                  |
| --------------------------------------------- | -------------------------------------------------------------- |
| `src/manifest/`                               | Reading and checking `rehearse.yaml`                           |
| `src/services/`, `src/people/`, `src/worlds/` | Bringing the product up, signing in, starting states           |
| `src/kinds/`                                  | One folder per kind of scenario: how it is read, run and shown |
| `src/compare/`                                | Setting aside, differences, verdicts, the baseline cache       |
| `src/stage/`                                  | The stage's server and its page                                |
| `src/stage/client/`                           | The stage's page, with no framework                            |
| `schema/v1/`                                  | The JSON contract, one schema per output                       |
| `docs/`                                       | The docs site (Astro Starlight)                                |
| `examples/`                                   | Rehearse on real repositories                                  |

The stage's page has a folder per screen in `src/stage/client/features/`, imported only through its `index.ts`. Only
`client/` calls the server, and `primitives/` holds what the screens build on. Each screen has a reach script,
`reach.ts`: how a person gets to it, as flow steps. Rehearse runs them as flows on its own stage, which
`scripts/stage-demo.mjs` brings up on the shop fixture: `node src/cli.ts run src/stage/client/features/list/reach.ts`.
`test/reach.test.ts` runs them all.

## The contract

The JSON a command prints is a contract other programs read. Within v1, a schema in `schema/v1/` may only gain optional
fields. Anything else is a major release and a new schema in `schema/v2/`. A change to a schema updates its sample
in `schema/v1/samples/`.

## Writing

Messages people read (errors, help, docs) use plain words and short sentences. Say what happened and what to do.
Examples come before explanations.

## Commits and pull requests

- One change per pull request, with what a person tries to see it work. Fill in the template: why, the linked issue,
  and your AI use.
- Add a changeset: `pnpm changeset`, which asks for patch, minor or major and the line the changelog will show. Without
  prompts: `pnpm changeset add --patch @kurvball/rehearse -m "What changed, for users."`. A change nobody would notice
  adds an empty one, `pnpm changeset --empty`. CI fails a pull request with neither; one that touches only `docs/`
  needs none. The changelog line thanks an outside contributor by handle.
- A change to what a command prints with `--json`, or to its `--help`, shows in CI's comparison of
  `scenarios/*.rehearse.yaml` with the base. When you meant it, announce it in the changeset: an `announce` block with
  `rehearse: scenarios/<the scenario>.rehearse.yaml`. See
  [Protect a command's JSON output](https://rehearse.kurvball.ca/recipes/json-contract/).
- Never edit the version in `package.json` or `CHANGELOG.md` by hand: the release does both.
  [RELEASING.md](RELEASING.md) says how a release and a hotfix go, and what counts as breaking.
- CI must be green: the same checks as above.
- Pull requests merge with a merge commit, never squashed or rebased, and the branch is deleted on merge. `main` is
  protected: it takes changes only through a pull request with green CI, and never a force-push. "Allow edits by
  maintainers" stays on, so the maintainer can finish a branch.

## Code of conduct

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
