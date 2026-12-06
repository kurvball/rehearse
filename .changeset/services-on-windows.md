---
'@kurvball/rehearse': minor
---

Services start and stop on Windows. There, a service's `up`, its `ready` command, its `down` and every other command
the manifest gives run in Git for Windows' `sh`, or in `cmd.exe` when Git has none. Stopping a service on Windows
ends it and every process it started, with `taskkill /T /F`. `--on` takes a folder written with backslashes or a
drive letter, and `~/` in `--on` or a repository's `from` is the home folder on every system.
