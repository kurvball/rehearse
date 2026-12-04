---
'@kurvball/rehearse': minor
---

With `--affected`, a changed file that changes no behaviour reaches no scenario on its own, so a pull request that adds a changeset no longer compares everything. By default that is changesets, `.github/`, editor folders, markdown at the repository's root, changelogs, the licence, `.editorconfig` and `.prettierignore`. A scenario still reaches one it covers. `affected.inert` in `rehearse.yaml` replaces the list, and `[]` makes every file count again. `list --affected --json` names them in `inert`.
