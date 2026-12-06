---
added: 0.1.0
printedBy: Each line of `.rehearse/tries.jsonl`, written by the stage and by `rehearse answer`
fields:
  scenario: The scenario's id.
  note: What the person wrote, up to 4,000 characters.
  world: The world they tried it in.
  at: When they said it.
---

The stage appends one line per try, each time a person says Works or Doesn't.

`speaker` takes the shape Acta's records give a speaker, so a try reads as one more answer in an agent session's
record. The stage's page answers as the person at it, named by git's `user.name` in the checkout, and leaves `speaker`
out when git has no name. A program that posts a try to the stage says who it answers as, and an agent answering for a
person names them: `{ "kind": "agent", "name": "Lead", "onBehalfOf": "Robin" }`. Rehearse keeps only those three
fields, each name in one line and up to 200 characters, and refuses a speaker it can't read (code `usage`). A try
without one was given before Rehearse kept who answered, or by a program that didn't say.
