---
'@kurvball/rehearse': minor
---

A try on the stage now records who gave it. Each line of `.rehearse/tries.jsonl` can carry `speaker` (schema `try`), in the shape Acta's records give a speaker: `{ kind: person, agent, teammate or system, name, onBehalfOf? }`, where an agent standing in for a person names them in `onBehalfOf`. The stage's page answers as the person at it, named by git's `user.name`, and shows who said each earlier try. A program posting to the stage's `/api/try` gives its own `speaker`; one Rehearse can't read is refused. Rehearse's copy of Acta's v1 schemas is now Acta 1.3.0's.
