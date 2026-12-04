---
'@kurvball/rehearse': minor
---

Flows through a service's own driver each start afresh, the first one too: Rehearse takes the app down, runs the world's `before`, brings the app up, runs its `add` and signs people in again. `rehearse stage` takes `--announce <file>` and `--said <id>`, and Compare on the stage reads the announcement as `rehearse compare` does. `rehearse compare` and `rehearse run` take `--parallel <n>`: groups of scenarios that share no service run at once, and the base beside the head when `budget.services` allows two, with the same verdicts in the same order. A new base checkout is seeded from the newest prepared one with the same lockfile, so `prepare` has less to do; `seed: false` in `rehearse.yaml` turns that off.
