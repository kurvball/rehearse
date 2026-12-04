---
added: 0.1.0
shapes:
  '1':
    ok: The step is done.
    command: 'The step: `start`, `click`, `type`, `key`, `fill`, `snapshot`, `screenshot`, `record` or `stop`.'
    ms: How long it took, in milliseconds.
  '2':
    ok: The step failed.
    command: The step, even for a usage error, or `null` when the first word names no step.
    ms: How long it took, in milliseconds.
    says: What went wrong and what to do, in plain words.
---

Every step answers in one of these two shapes, even a usage error. `drive` exits 0 when the step is done, 1 when it
failed, and 2 for usage.
