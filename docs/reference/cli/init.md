---
added: 0.1.0
json: init
flags:
  detect:
    added: 1.10.0
    default: off
    says: Looks at the repository and fills in what it finds, each block saying what it was detected from.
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

### Detect what the repository has

`--detect` reads the repository instead of writing every block commented. It writes only `rehearse.yaml` and changes
nothing else. Each block it fills in starts with a comment saying what it was detected from; every block it didn't
fill in stays commented, so you still see every option.

| It finds                                                                                  | It writes                                                                                              |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `origin/HEAD`, else a `main` or `master` branch                                           | `base`                                                                                                 |
| `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `bun.lock`                            | `prepare`: the frozen install, and the `build` of a workspace package an app uses through built output |
| A `dev` (or `start`) script running Vite, Next, Astro, or a Node server that reads `PORT` | A service on a free port, with a `ready` URL; one per app in pnpm, npm and Yarn workspaces             |
| Storybook stories in a package with Vite and React, and `.storybook/preview.*`            | `scenarios.pieces`, with `preview`                                                                     |
| `*.flow.yaml` and reach scripts, `*.hurl`, `*.rehearse.yaml`                              | `scenarios.flows`, `scenarios.calls`, `scenarios.files`                                                |
| A secret's name a service's code reads, or its `.env.example` names                       | `keys`, by name, and the service's `keys`                                                              |

A service runs the package's own script, as `pnpm run dev --port {{port}}`, so every step of the script runs as it
does for you. When Rehearse can't run exactly what the script runs, it writes no service and says why instead: a script
that fixes its own port, runs two commands side by side (`&`) or pipes its output (`|`), or hands over through
`npm run` without `--`, which doesn't pass the port on. It installs with the manager `packageManager` names; when
lockfiles disagree and nothing says which one installs, it writes no `prepare`. It writes `preview` only when every
story package has its preview at the same path, and a flows or files glob only when every file it holds reads.

A secret's name is an environment variable whose last word is `KEY`, `SECRET`, `TOKEN`, `PASSWORD`, `PASSWD`,
`PASS`, `CREDENTIAL` or `CREDENTIALS`, unless a word says it's meant to be seen (`PUBLIC`, `PUBLISHABLE`) or the key
names data (`SORT_KEY`, `CACHE_KEY`, `IDEMPOTENCY_KEY` and the like): `STRIPE_SECRET_KEY` is one,
`NEXT_PUBLIC_MAPS_KEY` and `CACHE_KEY_PREFIX` aren't. It reads names only, never a value and never `.env`:

- in the code that runs with the app: the files at the top of its package and under `src/`, `app/`, `pages/`,
  `server/`, `lib/`, `api/` and `routes/`, but not tests, stories, fixtures or `*.config.*` files. A read counts only
  without a fallback: `process.env.X ?? 'dev'`, `process.env.X ? … : …` and `{ X = 'dev' } = process.env` don't.
- in a `.env.example`, `.env.sample` or `.env.template` at the top of its package, or one with a name between, as
  `.env.local.example`.

Each key it writes has no `from`, so the service doesn't come up until the key is there: keep it with
[`rehearse keys add`](#keys), or say where it is with `from: op://…` (see [keys](/reference/manifest/#keys)).

What it finds and can't write, it names with the next step: an OpenAPI file (Rehearse compares calls written in Hurl,
see [Calls](/guides/calls/)), Playwright tests (see [Flows](/guides/flows/)), a dev script it can't run as it is, a
Node server that doesn't read `PORT`, lockfiles that disagree, and `.rehearse/` missing from `.gitignore`.

The following runs it in a small API on its `main` branch, shown as `/work/greeter`.

```text title="Terminal"
$ rehearse init --detect
Wrote /work/greeter/rehearse.yaml from what the repository has.

Found and written:
  base         main, the default branch  (refs/heads/main)
  prepare      npm ci  (package-lock.json)
  service api  a Node server that reads PORT, on a free port  (package.json)
  calls        1 .hurl file, sent to api  (calls/**/*.hurl)

Found, not written:
  openapi    openapi.yaml: Rehearse compares calls written in Hurl, and doesn't read an OpenAPI description.
             Write a .hurl file beside the handlers, one call for each answer that matters: https://rehearse.kurvball.ca/guides/calls/
  gitignore  .gitignore: Rehearse keeps base checkouts, its cache and runs in .rehearse/, and git doesn't ignore it.
             Add .rehearse/ to .gitignore.

Next:
  rehearse check                reads the manifest and every scenario file
  rehearse list                 lists every scenario it found
  rehearse compare --base main  on a change: runs each scenario on the base and here, and compares them
```

It wrote this manifest, with the commented blocks shortened here.

```yaml title="rehearse.yaml"
# The branch production runs. Comparisons use it as the base.
# Detected from refs/heads/main.
base: main

# Run once in a fresh checkout of a base commit, before anything else.
# Detected from package-lock.json.
prepare: npm ci

# What can come up. {{port}} is filled with the port; port: auto picks a free one.
services:
  # Detected from package.json: a Node server that reads PORT.
  api:
    up: npm run start
    port: auto
    ready: http://127.0.0.1:{{port}}/health
    env:
      PORT: '{{port}}'

# Where the scenarios are. A path starting with ./ is read beside this file; any other, from each checkout.
scenarios:
  # pieces: ['src/**/*.stories.tsx']
  # flows: ['**/*.flow.yaml']
  # Detected from 1 .hurl file.
  calls: ['calls/**/*.hurl']
  # files: ['**/*.rehearse.yaml']
```

With `--json`, the `init` object also holds `detected`: the base it wrote, each finding with its `kind`, where it came
`from`, whether it was `written` and `why`, and the `next` commands.
