---
added: 0.1.0
fields:
  base: The base side.
  head: The head side.
  counts: How many scenarios got each verdict, and more.
  counts.same: How many are as on the base.
  counts.said: How many changed and said so.
  counts.unsaid: How many changed without saying so.
  counts.new: How many the base doesn't have.
  counts.fails: How many fail on the head.
  counts.gone: How many the head no longer has.
  scenarios: One entry per scenario with a verdict.
  scenarios[].scenario: The scenario, as the head has it.
  scenarios[].failsOnBase: Whether it fails on the base.
  scenarios[].failsOnHead: Whether it fails on the head.
  scenarios[].differences: What differs, after what is set aside.
  scenarios[].setAside: What was set aside, by kind and count, counted on the head's side.
  scenarios[].observations.base: Where the base's observation is kept; `null` for a new scenario.
  scenarios[].observations.head: Where the head's observation is kept.
  announcedUnchanged[].scenario: The scenario the announcement named.
  announcedUnchanged[].why: The announcement's line.
  byChange[].path: What changed, such as a JSON path or a column.
  byChange[].scenarios: The ids of the scenarios it changed in, most first.
  standins: The stand-ins the head ran with.
  ms: How long it took, in milliseconds.
  notRun[].scenario: The scenario.
  notRun[].side: The side it couldn't run on.
  notRun[].step: 'Where it broke: `world`, `signIn`, `runner`, `driver` or `up`. More may come.'
  notRun[].says: Why, in plain words.
  refused[].side: The side whose file Rehearse couldn't read.
defs:
  side:
    about: One side of the comparison, the base or the head.
    fields:
      checkout: The side's checkout.
      step: Where the side broke, or `null`.
      says: Why it broke, or `null`.
---

`counts` also has three counts that break others down: `announced` and `edited` (of `said`), and `failsOnBoth` (of
`fails`: failing on the base as well, so not this change's doing). `notRun` counts scenarios, not entries.

When the base doesn't come up, `base.ok` is `false`, `line` says why (`The base didn't come up (prepare): …`), and
`scenarios` is empty.
