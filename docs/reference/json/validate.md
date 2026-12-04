---
added: 0.1.0
fields:
  ok: Whether it meets the schema.
  schema: The schema's name.
  file: The file checked, or `null` for stdin.
  errors: What is wrong.
  errors[].at: 'Where: `the top`, or a path such as `services.api` or `scenarios[0]`.'
  errors[].line: The line, when the text has more than one.
  errors[].says: What is wrong, in plain words.
---
