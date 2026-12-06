# Acta's run record schemas, v1

Copied unchanged from Acta 1.3.0 (`package/schema/v1/` in its release), the version Rehearse signed off on. Each keeps
its own `$id`, under `https://acta.kurvball.ca/schema/v1/`, so a reader resolves it as Acta's.

Rehearse's agent kind reads Acta's records and canonical forms through these. Within v1, Acta only adds optional fields
and event types, so a newer v1 record still meets them; a new shape is Acta's `schema/v2/`.

Acta is MIT-licensed, Copyright (c) 2026 Kurvball: see [LICENSE](LICENSE), copied with them.

To update: download a later v1 release of Acta, copy its `schema/v1/*.schema.json` here unchanged, and run
`pnpm lint`, which checks no file names a reserved project.
