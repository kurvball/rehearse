---
added: 0.2.0
fields:
  world: The world built on them. Always `null` for `down`.
  services: One entry per service.
  services[].name: Its name.
  services[].checkout: The checkout it runs in.
  services[].url: Where it answers.
  services[].port: Its port.
  services[].pid: The pid of its `up` command.
  services[].since: When it came up.
---
