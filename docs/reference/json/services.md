---
added: 0.1.0
fields:
  services: One entry per service the manifest declares.
  services[].name: Its name.
  services[].describe: One line about it.
  services[].cwd: Where it runs, relative to the checkout.
  services[].url: Where it answers, before placeholders are filled.
  services[].port: Its port, or `auto` for a free one Rehearse picks.
  services[].ready: How Rehearse knows it is ready.
  services[].down: The command that stops it.
  services[].isolate: The variable that gives each copy its own scratch folder.
  services[].running[].checkout: The checkout this copy runs in.
  services[].running[].url: Where this copy answers.
  services[].running[].port: Its port.
  services[].running[].pid: The pid of its `up` command.
  services[].running[].since: When it came up.
---
