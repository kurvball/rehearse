# Kurvball on Rehearse

[Kurvball](https://www.kurvball.ca) is a pnpm monorepo: a Tauri desktop app, a Fastify API and a worker. This example runs Rehearse over a
scratch clone of Kurvball's `main`, compares a head with it, and shows the result on the stage. Nothing is pushed.

## Run it

You need:

- Node 22.18 or later and pnpm 11.
- A clone of Kurvball you can read: set `KURVBALL_REPO` to its URL or path. Kurvball's repository is private.
- Rehearse's own dependencies and its browser, once:

```bash
pnpm install && pnpm build                        # in Rehearse
pnpm exec playwright-core install chromium        # the browser pieces and flows run in
```

Then:

```bash
examples/kurvball/prove.sh       # clones Kurvball, adopts Rehearse, makes a head, compares, opens the stage
```

It works in a new folder under `/var/tmp` (set `REHEARSE_SCRATCH` to choose one), keeps the comparison in
`examples/kurvball/compare.json`, and ends on the stage. Ctrl-C stops the stage and everything it brought up.
`REHEARSE_NO_STAGE=1` stops after the comparison.

## What each kind is here

| Kind  | Scenario                                                                | How it runs                                                  |
| ----- | ----------------------------------------------------------------------- | ------------------------------------------------------------ |
| piece | the stories in `apps/desktop/src/stories/auth-components-*.stories.tsx` | the desktop's own Vite and React, with its Storybook preview |
| flow  | `apps/desktop/src/stories/auth-password.flow.yaml`                      | the password field's story, its play function as steps       |
| call  | `apps/api/src/routes/v1/organization-members.hurl`                      | Kurvball's real API on its in-memory test runtime            |
| file  | `packages/modules/handoff/rehearse/handoff.rehearse.yaml`               | the handoff renderer, its zip read entry by entry            |
| job   | the worker                                                              | later: Rehearse v1 has no job kind                           |

**The API without Docker.** Kurvball's local stack needs Docker and a MinIO image that can no longer be pulled. The
stand-in in `adopt/apps/api/rehearse/serve.ts` (from an earlier spike) serves Kurvball's real Fastify app, routes,
schemas and JWT verifier, with a signing key it makes at start and the seed's four people in memory. The manifest names
it as two stand-ins, `identity` and `directory`, so every result says so. `sign-in.mjs` signs a token for each person.

## The files

- `rehearse.yaml`: the manifest, kept outside Kurvball; its `checkout` is the scratch clone.
- `adopt/`: what Kurvball would commit to adopt Rehearse, at the paths it would take.
- `head.mjs`: the change compared. It announces one change (non-administrators get 403, and field hints are notes),
  updates one call for it and forgets another, adds a call, and slips one change in unsaid (the directory sends empty
  capability lists).
- `announce.yaml`: what the head says it changes.
- `compare.json`: the comparison `prove.sh` made last.
