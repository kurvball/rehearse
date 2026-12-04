---
defs:
  scenarioRef:
    about: A scenario, as every output names it.
    fields:
      area:
        adds: Its area is its package's name, else its package's folder, else its first one or two folders.
  checkout:
    about: A checkout, as every output names it.
    fields:
      dirty:
        adds: Uncommitted changes are tracked edits, or untracked files other than the overlay's and Rehearse's own `.rehearse/`.
  standin:
    fields:
      name: The stand-in's name.
  failure:
    fields:
      line: "The line that failed: a call's assert."
      step: "The step that failed: a flow's."
      expected: What was expected.
      got: What came back.
  setAside:
    fields:
      ids: How many generated ids were set aside.
      times: How many times were set aside.
      opaque: How many opaque values, such as tokens, were set aside.
      order: How many lists, compared without their order, came in another order.
      custom: How many values the `setAside` keys and values of the manifest or the scenario set aside.
    more: Only the kinds with a count above 0 appear. The manifest's [`setAside`](/reference/manifest/#setaside) adds rules of its own.
  refused:
    fields:
      file: The file Rehearse couldn't read.
      line: The line it couldn't read, when it knows it.
      says: Why, in plain words.
---
