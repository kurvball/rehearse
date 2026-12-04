---
'@kurvball/rehearse': minor
---

With `--affected`, a changed file outside every package that changes no behaviour no longer reaches every scenario, so a pull request that adds a changeset no longer compares everything. By default that is `.changeset/*.md`, GitHub's workflows, templates, `CODEOWNERS` and `dependabot.yml`, editor folders, markdown at the repository's root, and the licence. Such a file still reaches what covers it, what the import graph says, and its own package; the manifest and scenario files never count. `affected.inert` in `rehearse.yaml` replaces the list, and `[]` makes every file count again. `list --affected --json` names them in `inert`, and `compare --affected` says so in its log.
