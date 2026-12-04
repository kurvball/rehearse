## Why

<!-- What problem this solves, in your own words. -->

## Linked issue

<!-- Fixes #… for a bug, or the accepted issue it does. Docs fixes and typos need none. -->

## What changes

<!-- One or two sentences: what this change does. -->

## What a person tries

<!-- The commands or clicks that show it working, and what you saw. -->

## AI use

<!-- Which tools you used, and for how much of the work: "none", "Claude Code for the tests", … See AI_POLICY.md. -->

## Checks

- [ ] `pnpm lint`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm docs:build`
- [ ] A schema in `schema/v1/` changed only by adding optional fields

## Changeset

- [ ] A changeset says what users will notice (`pnpm changeset`), or an empty one says they won't
      (`pnpm changeset --empty`). `CHANGELOG.md` and the version are left alone: the release writes them.
