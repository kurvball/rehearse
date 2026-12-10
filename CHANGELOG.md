# Changelog

Every change to Rehearse that a user would notice, newest first. Rehearse follows
[semantic versioning](https://semver.org/spec/v2.0.0.html). From 1.0.0 on, each version's entries are the
changesets merged since the release before it, under its version and release date, grouped as major, minor and
patch changes; see [RELEASING.md](RELEASING.md). Versions up to 0.5.0 follow
[Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/).

## 1.25.0

_Released 2026-12-10._

### Minor Changes

- `$REHEARSE_TRY_SCALE`, from 1 to 3, draws a live try's headless sides at that many pixels per point, so a program showing them on a sharp screen gets sharp frames.

## 1.24.0

_Released 2026-12-10._

### Minor Changes

- When an import graph holds a story's own file, rehearse list --affected and compare --affected reach the story by what it imports and what frames its package's stories (a file at the package's root, the pieces' config, styles or preview, or a file one of those imports), not by every file in its package. A call's or file scenario's own file outside every package reaches that scenario, not every scenario.

## 1.23.0

_Released 2026-12-10._

### Minor Changes

- The SDK exports `upOrder`, `withWhatTheyName` and `servicesNamedBy`: the order `rehearse up` starts a manifest's services in, and the services each one names.

## 1.22.0

_Released 2026-12-06._

### Minor Changes

- Services start and stop on Windows. There, a service's `up`, its `ready` command, its `down` and every other command
  the manifest gives run in Git for Windows' `sh`, or in `cmd.exe` when Git has none. Stopping a service on Windows
  ends it and every process it started, with `taskkill /T /F`. `--on` takes a folder written with backslashes or a
  drive letter, and `~/` in `--on` or a repository's `from` is the home folder on every system.
- A program brings the stage up and down a step at a time. `rehearse stage start` starts the stage in the background with the same flags as `rehearse stage` and answers once it is up; `rehearse stage status` says whether one runs and where; `rehearse stage stop` stops it, with the services it brought up, on every system. Each answers with the new `stage-state` schema with `--json`. The MCP server serves them as the tool `stage`, and the library exports `stageUp`, `stageState` and `stageDown`. `rehearse open` starts its stage the same way, and every message that said to `kill` the stage now says `rehearse stage stop`. Only one stage starts at a time for a repository, and `stop` also ends one still starting. The stage answers `GET /api/who` with its pid, so a stale `.rehearse/stage.json` never stops another process, and `POST /api/stop` stops it only with the secret `stage.json` keeps, which the stage's page can't read. Interrupting any Rehearse command, or stopping a stage that is still starting, now also ends the commands it was running, such as a checkout's `prepare`, which kept running before.

### Patch Changes

- `rehearse list --affected` and `compare --affected` run the checkout's own Ashlar as `node_modules/.bin/ashlar` from the checkout, no longer by its full path. A checkout whose folder name holds shell syntax, such as `$(…)` or a backtick, broke the command and ran that syntax; it no longer reaches the shell. The `graph` field of `list --json` now reads `node_modules/.bin/ashlar dependents`.

## 1.21.0

_Released 2026-12-06._

### Minor Changes

- A service with `attach: cdp` in `rehearse.yaml`, such as an Electron app started with `--remote-debugging-port={{port}}`, is driven in its own window: flows, `rehearse compare` and `rehearse drive` attach to its first window over the DevTools protocol at its url, instead of opening the url in Chromium, and leave the app running. Rehearse signs the person in there (headers, cookies, storage, then a reload and their sign-in steps), fixes the clock and colour scheme, and reads a flow's `start` from the window's own address. A window that isn't shown gives no screenshot: the flow keeps none and says so. `rehearse services --json` gains `attach` (`cdp` or `null`). A service can't have both `drive` and `attach`; `rehearse try` and `rehearse record` refuse an attached service for now.

## 1.20.0

_Released 2026-12-06._

### Minor Changes

- `rehearse try start [<flow>] [--service] [--base] [--on] [--world] [--as]`, `rehearse try events [--since <n>] [--wait <seconds>]`, `rehearse try point base|head` and `rehearse try stop` run a person's live try in the background, one step at a time, for a program that can't hold `rehearse try` open. Each step answers with a `try-events` object (new schema `try-events`): the events it has to tell, each a `try-event`, `next` to pass as `--since`, and whether the try has `ended`. `rehearse mcp` serves the steps as the tool `try`. `$REHEARSE_TRY_CDP_PORTS=<base>,<head>` runs both sides headless with the DevTools protocol on those ports, so a program can act as the person.

## 1.19.0

_Released 2026-12-06._

### Minor Changes

- `rehearse answer <scenario> (--works | --doesnt) --by <kind:name> [--for <person>] [--note] [--mode] [--world] [--as] [--base] [--on] [--json]` keeps a Works or Doesn't without the stage: it adds the line the stage's Works and Doesn't add to `.rehearse/tries.jsonl` (schema `try`), with the latest comparison's verdict and who answered as `speaker`. `--by agent:Lead --for Robin` records an agent answering for a person. `rehearse mcp` serves it as the tool `answer`, and the library's `recordAnswer` does the same. A token a person's `token: { env }` holds is scrubbed from what it keeps. An answer, from here or from the stage, keeps the comparison's verdict and base only when that comparison ran on the head's current commit.

## 1.18.0

_Released 2026-12-06._

### Minor Changes

- `rehearse try [<flow>]` opens a person's live try: it brings the services up on the base and on the head at once, signs the person in on both, and opens each side in a Chromium window, side by side. With a flow, each step ticks on a side as the person takes it, by accessible name, and what they do that the flow doesn't have next is reported as off the flow. Typing `point base` or `point head`, or Alt-clicking, quotes the next element clicked by its role and accessible name, read from the browser's accessibility tree, without the click reaching the page. Mail a side's test inbox keeps is reported as it lands. `--json` prints one event per line (schema `try-event`), and the library's `startLiveTry` yields the same events, with `point(side)` and `stop()`. Each service a side opens needs `port: auto`, since both sides are up at once.
- A try on the stage now records who gave it. Each line of `.rehearse/tries.jsonl` can carry `speaker` (schema `try`), in the shape Acta's records give a speaker: `{ kind: person, agent, teammate or system, name, onBehalfOf? }`, where an agent standing in for a person names them in `onBehalfOf`. The stage's page answers as the person at it, named by git's `user.name`, and shows who said each earlier try. A program posting to the stage's `/api/try` gives its own `speaker`; one Rehearse can't read is refused. Rehearse's copy of Acta's v1 schemas is now Acta 1.3.0's.

## 1.17.0

_Released 2026-12-06._

### Minor Changes

- Rehearse has a test inbox. With `inbox: {}` in `rehearse.yaml`, it runs its own SMTP server as the service `inbox`, on a free port on 127.0.0.1: it keeps every message a service sends it, takes any sign-in, and sends nothing on. A service that names `{{inbox_url}}` (`smtp://127.0.0.1:<port>`) or `{{inbox_port}}` brings it up first. `rehearse inbox [--on <checkout>] [--to <address>] [--json]` lists what it kept while up, oldest first: who sent each message and to whom, its subject, its text and its links (schema `inbox`). `rehearse down` now stops a service before the services it names.

## 1.16.0

_Released 2026-12-06._

### Minor Changes

- A service that names another's `{{<service>_url}}` or `{{<service>_port}}` (in its `up`, `url`, `ready`, `down` or `env`, or a stand-in's `env` or `real.env` for it) now brings that one up first, wherever it comes up: a run, `rehearse up`, `rehearse drive` and the stage. Before, a run brought up only the services its scenario needed, in the order the manifest lists them, so the placeholder could stay unfilled. Services that name each other in a circle are refused when the manifest loads.

## 1.15.0

_Released 2026-12-06._

### Minor Changes

- Services can run from other repositories. `repositories` in `rehearse.yaml` names each one and where to clone it from, and a service's `repository` says which one it runs from. Rehearse keeps a clone of each, and runs the service in a fresh copy, prepared once, at the repository's `base`, never in a folder you work in. To run another ref or a folder, `run` and `up` take `--repository billing=feature-x`, and `compare`, `stage` and `announce --draft` take `--head-repository` and `--base-repository`. An observation's `checkout.repositories` gives each copy's folder, ref, commit and whether it held changes, and the cache keys an observation by every copy's commit. `rehearse services --json` gives a service's `repository`, and the `root` each running copy runs in.
- `rehearse init --detect` names the keys each service needs: the secret-looking environment variables (a last word such as `KEY`, `SECRET`, `TOKEN` or `PASSWORD`) that the code running with it reads without a fallback, or that its `.env.example` names. It takes names only, never a value, and never reads `.env`. It writes each under `keys` with no `from`, gives it to the service under its own `keys`, and says how to keep it.

## 1.14.0

_Released 2026-12-06._

### Minor Changes

- Keys: a service's `keys` names the secrets its `up` gets as it starts, and the manifest's `keys` says where each comes from, a password manager's `op://` reference or this computer's own key store (the keychain, the Secret Service, Credential Manager), never its value. Rehearse looks each up as the service starts, refuses one that looks live or is missing, writes none to disk, and shows each as `{{key:<name>}}` in everything it prints or keeps. `rehearse keys` lists them, `--check` looks each up, and `rehearse keys add <key>` keeps one on this computer. The SDK exports `keysOut`, `keepKey` and `withoutKeys`.

## 1.13.3

_Released 2026-12-06._

### Patch Changes

- A service's `env` is no longer written to `.rehearse/services/`: Rehearse keeps it in memory and builds it again from the manifest when a later command stops, restarts or drives the service. A service an earlier version brought up keeps the file it wrote until it goes down.

## 1.13.2

_Released 2026-12-06._

### Patch Changes

- `drive fill` on a name that isn't on the page answers after 5 seconds, not 10. `drive start` and `run --keep-up` wait for a driven service's late handover before they leave it up, as `rehearse up` does. `rehearse record` hides a secret that the page rewrites as it is typed, such as a field that turns what you type into capitals, in the form the page shows as well as the form you typed.

## 1.13.1

_Released 2026-12-04._

### Patch Changes

- `rehearse record` hides a password typed into one field in the name of the next field typed into, also when the page navigated on its own in between.
- A step in a flow or in `drive` that names an element now waits up to 5 seconds for it to appear, so a page that shows it only once its data loads no longer fails now and then with `not_found`. A service whose `up` hands over to a daemon a moment after the app is ready now counts as one, so flows through its own driver still bring it up afresh. The flow runner is now `flow/6`, so flow observations cached by an earlier Rehearse are taken again once.

## 1.13.0

_Released 2026-12-04._

### Minor Changes

- New `rehearse record <file>` writes a flow from a click-through, every step by accessible name, that `rehearse run` passes. With `--from-drive` it writes the steps the current or latest `rehearse drive` took; without it, it opens the service in a Chromium window and records each click, fill, choice and key you make until you close the window or press Ctrl-C. Rehearse keeps typed text only for plain fields it can see: native text, email, search, url, tel and number inputs and textareas that aren't secret, checked again when the step is written. A secret field (ever a password, a secret `autocomplete`, masked by CSS, or named, labelled or placeheld as a password, key, pin, token or code) is written as `<password>`, and anything else as `<not recorded>`, each with a warning at its line that never quotes the text, so you fill it in. Every field you typed in is checked again whenever the page changes, and a drive writes typed text to its log only after that check. A name more than one element has keeps its step, with a warning too. With `--json` it prints the new `record` schema. `rehearse drive` now keeps its steps in `.rehearse/drive-steps.jsonl`, a `fill` step in a select chooses the option with that label, in drive and in flows, and a flow's `fill` step takes an optional `literal: true`, which types `with` as written instead of filling in `{{token}}`.

  The flow runner is now `flow/5`, so flow observations cached by an earlier Rehearse are taken again once.

  Trees and recorded names no longer hide pieces of a secret typed key by key: Rehearse remembers a secret field's whole value, not each prefix of it, so a button named "Run tests" stays as it is after a password `testpass9` is typed.

## 1.12.2

_Released 2026-12-04._

### Patch Changes

- `compare --gate` keeps the code spans in the words a changeset announces, so `a value` shows as code in the details instead of with its backticks escaped.

## 1.12.1

_Released 2026-12-04._

### Patch Changes

- The accessibility trees Rehearse keeps no longer show what is in a secret field. In every version before 1.12.1, the value of a password field, of a field whose `autocomplete` is a password, a one-time code or a card's number, expiry or code, or of a field a text-security style masks, showed in `rehearse drive snapshot`, in a flow's or a piece's observed trees, and so in comparison output and the stage; from 1.9.0 also in the stage's static copy, which the GitHub Action uploads as an artifact. Such values now read `‹secret›` wherever they appear in a tree, however Playwright writes them, a row's or a heading's name included, and a value typed into a password field stays secret after a "show" toggle or a swap for a plain field. Screenshots still show what the page showed, and a value the page reformats (regrouped card digits, a different case) isn't recognised. A tree whose secret fields can't be read is withheld. Flow and piece observations are taken again rather than read from the cache, and `rehearse stage --static` refuses, with `stale_comparison`, a comparison taken before this release: compare again first. Comparisons, cached observations and uploaded artifacts made by an earlier version still hold what they held; `rehearse clean --all` removes the local ones.

## 1.12.0

_Released 2026-12-04._

### Minor Changes

- A file scenario takes `contract: true`, for a command's JSON and other contracts: only an announcement says its output changed on purpose. Without one, each of these is changed without saying so: its output changing while its definition is edited, its definition edited while its output stays the same (a new `setAside` rule, a `run` pointed elsewhere), new `setAside` rules in `rehearse.yaml`, and the contract gone from the head (renamed, split, deleted or unreadable; announce its old id). It counts as a contract when either side says so. Gone scenarios in the comparison's JSON carry `contract: true`.

## 1.11.0

_Released 2026-12-04._

### Minor Changes

- With `--affected`, a changed file outside every package that changes no behaviour no longer reaches every scenario, so a pull request that adds a changeset no longer compares everything. By default that is `.changeset/*.md`, GitHub's workflows, templates, `CODEOWNERS` and `dependabot.yml`, editor folders, markdown at the repository's root, and the licence. Such a file still reaches what covers it, what the import graph says, and its own package; the manifest and scenario files never count. `affected.inert` in `rehearse.yaml` replaces the list, and `[]` makes every file count again. `list --affected --json` names them in `inert`, and `compare --affected` says so in its log.

## 1.10.0

_Released 2026-12-04._

### Minor Changes

- `rehearse init --detect` writes a `rehearse.yaml` from what the repository has: the base branch from `origin/HEAD`, `prepare` from the lockfile (with the build of a workspace package an app uses through built output), a service on a free port for each app whose dev script runs Vite, Next, Astro or a Node server that reads `PORT`, and globs for the stories, flows, `.hurl` calls and file scenarios it finds. Each block says what it was detected from and the rest stay commented. What it found but couldn't write, such as an OpenAPI file, Playwright tests or a dev server it can't give a port, is named with the next step. With `--json`, the `init` object gains an optional `detected`. A backslash in a scenario glob now takes the next character as it is, so a folder named `[id]` is written `app/\[id\]/**`.

## 1.9.0

_Released 2026-12-04._

### Minor Changes

- `rehearse stage --static <dir>` writes the stage of the latest comparison of this checkout with the base into a folder of plain files, with every address relative, so any static host can serve it as a pull request's preview: the list with each verdict, each scenario in Base, Head and Diff, and why it changed, with no Rehearse behind it. It holds only what a public preview may: local paths become `{{checkout}}` and `~`, an input is copied only when git tracks it unchanged, and anything but an image is copied as scrubbed plain text. Read a copy made on your own machine before you publish it. With `--json` it prints the new `static` schema.

### Patch Changes

- The GitHub Action passes `rehearse stage --static` the same base it compared with, so the static copy of the stage it uploads is of that comparison.

## 1.8.0

_Released 2026-12-04._

### Minor Changes

- Rehearse ships a GitHub Action, `kurvball/rehearse`. On every pull request it compares the change with its base (`--affected`, announcements from changesets), posts one comment it updates on every push, places each finding on its line, uploads a static copy of the stage as the artifact `rehearse-stage`, and fails the check unless the change passes. `preview-url` links a published copy.

## 1.7.0

_Released 2026-12-04._

### Minor Changes

- `rehearse compare --gate` prints the gate answer instead of the comparison: `ok`, a one-line `summary`, Markdown `details` ending in an `announce` block to paste into the changeset, `annotations` on each scenario's file and line, and `links` (`--preview <url>` as the stage preview, and the CI run on GitHub Actions). It exits 0 when ok, 1 when not, and 2 when it can't compare.

## 1.6.0

_Released 2026-12-04._

### Minor Changes

- A file scenario's `setAside` takes `keys`, regular expressions over a JSON output's keys whose values are set aside, such as `^ms$` or `^version$`. A new recipe shows how to protect a command's `--json` output with file scenarios, so a shape change fails CI unless a changeset announces it.

## 1.5.0

_Released 2026-12-04._

### Minor Changes

- `rehearse announce` prints what a change announces, and with `--draft` proposes an announcement for each scenario that changed without saying so, as YAML or as a changeset's `announce` block. `rehearse mcp` serves `list`, `compare`, `drive` and `announce` as MCP tools on stdio, each answering with its command's `--json` object.

### Patch Changes

- Stopping a comparison with Ctrl-C no longer leaves running a service that came up while Rehearse was stopping. A `--json` given before `--` is no longer read as a word after it.

## 1.4.0

_Released 2026-12-04._

### Minor Changes

- `rehearse compare` and `rehearse stage` take `--announce-from changesets`: the changesets a change adds announce what it means to change, in an `announce` block below their summary, one `rehearse: <scenario>` per line. The release's changelog and notes leave those blocks out.

### Patch Changes

- Pieces keep Vite's cache in the repository's `.rehearse/pieces/` instead of the system's temp folder, and `rehearse clean` removes a cache unused for a week (all of them with `--all`).

## 1.3.0

_Released 2026-12-04._

### Minor Changes

- Flows through a service's own driver each start afresh, the first one too: Rehearse takes the app down, runs the world's `before`, brings the app up, runs its `add` and signs people in again. `rehearse stage` takes `--announce <file>` and `--said <id>`, and Compare on the stage reads the announcement as `rehearse compare` does. `rehearse compare` and `rehearse run` take `--parallel <n>`: groups of scenarios that share no service run at once, and the base beside the head when `budget.services` allows two, with the same verdicts in the same order. A new base checkout is seeded from the newest prepared one with the same lockfile, so `prepare` has less to do; `seed: false` in `rehearse.yaml` turns that off.

### Patch Changes

- The docs and README wear Kurvball's open-source brand: the project's mark, Kurvball's colours and type, and code on Deep Forest.

## 1.2.1

_Released 2026-12-04._

### Patch Changes

- The package can be published to npm as @kurvball/rehearse through npm's trusted publishing, with provenance and no stored token. Publishing stays off until the package is linked on npmjs.com; RELEASING.md says how.

## 1.2.0

_Released 2026-12-04._

### Minor Changes

- The docs' home is https://rehearse.kurvball.ca, served at the root. Every schema's `$id` is now its address there,
  `https://rehearse.kurvball.ca/schema/v1/<name>.schema.json`, no longer on `kurvball.github.io/rehearse`, and the
  package's `homepage` points there. Shapes and validation are unchanged. A tool that matched schemas by their 1.1
  `$id` must use the new ones; there is no public consumer yet, so this ships in a minor release.

## 1.1.1

_Released 2026-12-04._

### Patch Changes

- The docs meet Kurvball's docs standard. Get started routes to a new Tutorial, the old walkthrough becomes its unit 1, and Recipes and Upgrade guides join a sidebar grouped as Start, Learn, Do, Look up and For agents. The CLI and JSON contract pages are generated from the commands and the schemas, every command, flag and schema says the version it was added in, the header shows the version the site documents, every page has an Edit page link, and the site's llms.txt is generated from its pages.

## 1.1.0

_Released 2026-12-03._

### Minor Changes

- Rehearse's public identity, set before its first public release:

  - The package is `@kurvball/rehearse`; its command stays `rehearse`. Its exports are `@kurvball/rehearse`,
    `@kurvball/rehearse/worlds` and `@kurvball/rehearse/schema/v1/*`, and its tarball is
    `kurvball-rehearse-X.Y.Z.tgz`.
  - Every schema's `$id` is its address on the docs site:
    `https://kurvball.github.io/rehearse/schema/v1/<name>.schema.json`, no longer a file in the old repository. The docs
    site serves the schemas there. Shapes and validation are unchanged.
  - `repository`, `homepage` and `bugs`, and every link to the repository, point at `kurvball/rehearse` and the docs site,
    where Rehearse moves when it goes public.

  A tool that matched schemas by their old `$id` must use the new ones. There is no public consumer yet, so this ships
  in a minor release.

### Patch Changes

- Rehearse is MIT-licensed (`LICENSE`, Copyright (c) 2026 Kurvball), and ready for contributors:

  - `AI_POLICY.md` says how to contribute with AI tools, and AGENTS.md tells an agent never to open an issue, a
    discussion or a pull request unless the person running it asked.
  - CONTRIBUTING opens with what is likely to be accepted. Questions and ideas go to Discussions, issues are for bugs
    and accepted work, and it states the reply times and the merge rules.
  - A bug form replaces the issue templates. The pull request template asks why, the linked issue, and the AI use.
  - Security and conduct reports go privately to oss@kurvball.ca. SECURITY gives a 3-business-day acknowledgement, an
    escalation, what is out of scope, and which versions get fixes.
  - The workflows' actions are pinned to commits, and Dependabot keeps them current.

## 1.0.2

_Released 2026-12-03._

### Patch Changes

- `rehearse list --affected` and `compare --affected` let an import graph decide for every file it holds. A file outside
  every package used to reach every scenario even when the graph said what imports it, so in a repository that is one
  package a change reached everything. Now only a file the graph doesn't hold falls back to that rule.

  Rehearse also uses Ashlar (https://github.com/kurvball/ashlar) on its own code: a baseline, `ashlar check` and its
  onboarding guide in CI, and two scenarios of its own that `list --affected` reaches through Ashlar's graph. The docs say
  how to install `@kurvball/ashlar` from its release.

## 1.0.1

_Released 2026-12-03._

### Patch Changes

- The docs, examples, schema descriptions and messages name only Kurvball (https://www.kurvball.ca) as a real project,
  and neutral made-up apps elsewhere. A check in CI keeps it so. Validation and behaviour are unchanged.

  - The examples hold Kurvball's proof only. `examples/kurvball/prove.sh` has no default source: set `KURVBALL_REPO` to a
    clone you can read.
  - `docs/plans/v1.md` is now the design: what v1 is and the decisions it rests on.
  - Conduct reports go through the issue tracker, and security reports through private vulnerability reporting.

## 1.0.0

_Released 2026-12-03._

### Major Changes

- Rehearse 1.0. Its commands and options, exit codes, JSON outputs (`schema/v1/`), `rehearse.yaml`, scenario files,
  scenario ids and the stage's address are now its public API, kept within 1.x: the docs' Versions and releases page
  says what counts as breaking.

  - The docs: Overview, Get started, Concepts, Guides, Reference (the CLI, `rehearse.yaml`, scenario files, the JSON
    contract, versions and releases), the Kurvball example, the agent skill and the changelog.
  - `rehearse up` builds a world with the same builder as runs and comparisons, so world commands get `$REHEARSE_URL`
    there too.
  - A flow observation's logged `errors` are in its schema, and an observation of a scenario that didn't run names
    its runner's real version.
  - Releases go through Changesets: each version is a tag and a GitHub Release with the package's tarball attached.
    RELEASING.md says how a release and a hotfix go.

## [0.5.0] - 2026-12-03

### Added

- **Examples:** real products on Rehearse, such as Kurvball in `examples/kurvball/`. Each has its manifest, the files
  the product would commit to adopt Rehearse (`adopt/`), a head with announced changes and a slip (`head.mjs`,
  `announce.yaml`), a `prove.sh` that runs the whole proof from a fresh scratch clone, and the comparison it made
  (`compare.json`). Every kind is compared.
- A zip output's entries can be `skip` (only whether the entry is there is compared, for files that carry their own
  render time, such as a PDF) or `zip` (an archive inside the archive, such as a Word file).

### Changed

- What a scenario saw is kept with its side's folders written as `{{checkout}}` and `{{manifest}}`, so a base worktree
  and the head no longer differ by where they sit. Each kind's runner version is now 2: baselines cached before are
  run again.
- Flows through a service's own driver start from the world afresh: Rehearse brings the driver's app up again between
  flows (when it is a daemon with a down command), so one flow never starts where the last one left the app.

- `rehearse drive stop` with nothing being driven is done (`ok: true`, `driver: null`), so whatever drives Rehearse
  can stop first to start clean. A step drive can't read still names its command.
- Why `list --affected` reaches a scenario says "it depends on", not "it imports": Ashlar's graph also links a
  feature's files to its `reach.ts`.
- A flow module's default export may say what it `covers`, as a flow file does.
- `rehearse drive start --scheme dark` (or `DRIVE_SCHEME=dark`, which a service's own driver may read too) drives
  Rehearse's browser in the dark scheme.
- `rehearse clean` keeps the latest partial comparison as well as the latest whole one.
- A story's definition no longer includes the file's imports: adding an import for a new story doesn't mark every
  other story "edited". Pieces' cached baselines run again once.
- A flow's logged errors are compared, as a piece's are.
- In a whole comparison, an announcement that names no scenario is listed under `refused`, not dropped.
- `list --affected` finds Ashlar on `PATH` as well as in `node_modules/.bin`.

### Fixed

- "1 id, time or opaque value was set aside", in the singular.
- A world's `before` runs for `drive start` and for calls sent from the stage, as it does for `up` and `run`.
- World commands get `$REHEARSE_URL`, the main service's address, which `rehearse/worlds` reads when `--url` isn't
  given.
- `rehearse stage --json` prints nothing more when it stops.
- A field that takes several types says "string or number or boolean".
- On the stage, a zip entry that is skipped says so.

## [0.4.0] - 2026-12-03

### Added

- **The stage:** `rehearse stage` serves one page where a person tries any scenario. Every scenario is listed by area,
  with Find; a switch for the world and the person; Base, Head and Diff; the verdict and why; and Works, Doesn't and a
  note, kept in `.rehearse/tries.jsonl`. The canvas is the kind's own view: a piece renders live, a flow shows each
  step's tree and screen, a call's request can be edited and sent to either side, and a file's output rows show which
  cells changed. Later kinds (job, agent, plan) and a repository's own have a place for their view.
- `rehearse open <scenario>` prints the stage's address for a scenario, starting the stage when none is running.
- `schema/v1/stage.schema.json` for `rehearse stage --json`: its address, port and pid.

### Changed

- A comparison of a few scenarios is kept beside the latest full one, not in its place, so the stage keeps the whole
  picture. This holds when the base doesn't come up, too.

### Security

- The stage answers only its own page at its own address: another site's page, another host name for it, and a body
  that isn't JSON are turned away. A call sent by hand goes only to the product's own services, so a person's token
  never leaves them. Files are served only from the checkouts and `.rehearse`, never through a link out of them or
  from `.git`.

## [0.3.0] - 2026-12-03

### Added

- **Piece scenarios:** Storybook's CSF, read without running it. Each story renders on its own canvas, in its package's
  own Vite and React, with its meta's and the preview's args, decorators and loaders, on a fixed clock, in light and,
  when asked, dark. Storybook's hooks (`useArgs` and the rest), `storybook/test` and actions are answered by shims, so
  stories and previews written for Storybook render. `play` functions are not run. Rehearse observes the accessibility
  tree, logged errors, axe violations and a screenshot.
- **Flow scenarios:** `*.flow.yaml`, or a module whose default export is `{name, steps}` (a reach script), read as
  data and never run. Steps click, fill, type and press keys by accessible name; Rehearse observes the tree after each.
  A flow opens a service's page, signed in as the person (headers, storage or cookies), or a piece's canvas. A service
  with its own driver (`drive:`) is driven through it.
- **`rehearse drive`:** one step at a time for an agent, in the drive result shape (`{ok, command, ms, file, tree}`, plus
  `v` and `driver`). `start` opens the service in
  Rehearse's browser (kept by a small daemon on 127.0.0.1) or through the service's own driver; `stop` ends both.

## [0.2.0] - 2026-12-03

### Added

- **Services:** `rehearse up` and `rehearse down`. A service comes up on a free port (`port: auto`), is ready when a URL
  answers, a command exits 0 or its log says so, keeps apart from another copy (`isolate`), may start a daemon and exit,
  and is stopped by its `down` command or its process group. One set of services runs at a time unless the budget says
  more.
- **Worlds and stand-ins:** worlds build on each other, before or after services come up. `defineWorld` writes them in
  TypeScript (`rehearse/worlds`). A stand-in is named in every result; `--real <name>` chooses the real dependency.
- **Call scenarios:** Hurl's plain part, one scenario per call, named by the comment above it and sent as the person
  its `Authorization` names.
- **File scenarios:** `*.rehearse.yaml` with an input, a run and an output, read as CSV, TSV, JSON, lines, fixed-width
  columns or a zip, and compared by column.
- `rehearse run <scenario> --on <checkout|ref>` prints one observation.
- `rehearse compare` runs scenarios on the base and the head, sets aside ids, times and opaque values, and sorts each
  scenario into a verdict: as on the base, changed and said so (announced or edited), changed without saying so, new,
  or fails on the head. The base is a git worktree prepared once, and its observations are cached by commit.
- `rehearse list --affected` lists the scenarios a change reaches, through an import graph when one is here (Ashlar's,
  or the manifest's `affected.graph`), else through packages and the packages that depend on them.
- `rehearse clean` removes old base checkouts, runs and comparisons.
- Scenarios that run on the same services in the same world are cached, and run, as a group, so a scenario run alone
  never stands in for one that ran after others. A call always runs after the calls before it in its file.
- A service Rehearse brought up is stopped when Rehearse is interrupted. One whose process is gone is asked again
  before it is used. A service left up with another world isn't used.

## [0.1.0] - 2026-12-03

### Added

- The JSON contract, v1: one schema per command's output in `schema/v1/`, the schemas for `rehearse.yaml`,
  `*.flow.yaml`, `*.rehearse.yaml` and announcements, and `dependents`, what Rehearse reads from an import graph. Each
  has a sample in `schema/v1/samples/`.
- `rehearse.yaml`: read, checked against its schema, and refused in plain words with the line that is wrong.
- `rehearse init`, `check`, `services`, `people`, `worlds` and `validate`, each with `--json`.
- `rehearse people` keeps the sign-in shape (`{"people": {"name": "token" | {token, …}}}`), describes everyone apart (how real, the
  default), and prints tokens only with `--json`.
- An agent skill and `llms.txt`, first drafts.
- The project's files: README, CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, issue and pull request templates, and CI.
