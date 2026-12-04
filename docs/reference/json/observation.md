---
added: 0.1.0
fields:
  scenario: The scenario.
  checkout: Where it ran.
  world: The world it started from.
  standins: The stand-ins it ran with.
  failures: How it fails.
  artifacts[].kind: "What it is: `screenshot`, `output` (a file scenario's output folder) or `input`."
  artifacts[].path: Where it is kept.
  artifacts[].label: 'What the stage calls it, such as `step 2` or `dark`.'
  ms: How long it took, in milliseconds.
  at: When it ran.
defs:
  call:
    about: What a call observes.
    fields:
      kind: Always `call`.
      body:
        adds: A body that isn't JSON is clipped to its first 200,000 characters.
      status: The status; `null` when it got no answer.
      contentType: The answer's content type, without parameters.
  file:
    about: What a file scenario observes.
    fields:
      kind: Always `file`.
      exit: The exit code of its `run`; `null` when it didn't run.
      outputs: Each output it wrote.
  output:
    about: One output a file scenario wrote, read by its layout.
    fields:
      file: The output's file.
      layout: 'How it was read: `csv`, `tsv`, `json`, `lines`, `fixed`, `zip`, `skip`, or `missing` when nothing was written there.'
      columns: The columns of a table layout.
      rows: The rows of a table layout.
      lines: The lines, for a `lines` layout.
      json: The parsed JSON, for a `json` layout.
      entries: The entries of a `zip`, each read by its own layout.
    more: A file that isn't text, or JSON that doesn't parse, is read as `lines`.
  flow:
    about: What a flow observes.
    fields:
      kind: Always `flow`.
      steps: Each step, from 1. Step 1 opens the page.
      steps[].n: Its number, from 1.
      steps[].step: 'The step as written, or `{open: <path>}` for step 1.'
      steps[].ok: Whether it did what it says.
      steps[].says: What went wrong, when it didn't.
      steps[].screenshot: "Allowed, never written: Rehearse keeps each step's screenshot in `artifacts`."
  piece:
    about: What a piece observes.
    fields:
      kind: Always `piece`.
      schemes: For each colour scheme it rendered in, `light` and, when asked, `dark`.
      schemes.<name>.tree: The accessibility tree.
      schemes.<name>.threw: What the story threw while rendering, if it did.
      schemes.<name>.errors: What the page logged as errors.
      schemes.<name>.violations: The axe violations.
      schemes.<name>.violations[].id: The axe rule's id.
      schemes.<name>.violations[].help: What the rule asks for.
      schemes.<name>.violations[].nodes: How many elements break it.
      schemes.<name>.screenshot: "Allowed, never written: Rehearse keeps each scheme's screenshot in `artifacts`."
  other:
    about: What a later kind, or one a repository adds, observes. It has at least `kind`.
    fields:
      kind: The kind.
---

`broke.step` is an open string: `prepare`, `overlay`, `up`, `ready`, `signIn`, `world`, `driver`, `runner`. In
`observed`, `failures` and `broke`, Rehearse writes the checkout's folder as `{{checkout}}`, so what a scenario saw
doesn't depend on where its checkout sits. The manifest's folder is written as its place in the checkout
(`{{checkout}}/<folder>`), or as `{{manifest}}` when the manifest sits outside the checkout.
