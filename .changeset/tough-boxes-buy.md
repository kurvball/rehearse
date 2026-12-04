---
'@kurvball/rehearse': minor
---

`rehearse init --detect` writes a `rehearse.yaml` from what the repository has: the base branch from `origin/HEAD`, `prepare` from the lockfile (with the build of a workspace package an app uses through built output), a service on a free port for each app whose dev script runs Vite, Next, Astro or a Node server that reads `PORT`, and globs for the stories, flows, `.hurl` calls and file scenarios it finds. Each block says what it was detected from and the rest stay commented. What it found but couldn't write, such as an OpenAPI file, Playwright tests or a dev server it can't give a port, is named with the next step. With `--json`, the `init` object gains an optional `detected`. A backslash in a scenario glob now takes the next character as it is, so a folder named `[id]` is written `app/\[id\]/**`.

```announce
rehearse: scenarios/help.rehearse.yaml — init's help names --detect, and its summary says what it fills in.
```
