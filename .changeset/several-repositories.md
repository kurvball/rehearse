---
'@kurvball/rehearse': minor
---

Services can run from other repositories. `repositories` in `rehearse.yaml` names each one and where to clone it from, and a service's `repository` says which one it runs from. Rehearse keeps a clone of each, and runs the service in a fresh copy, prepared once, at the repository's `base`, never in a folder you work in. To run another ref or a folder, `run` and `up` take `--repository billing=feature-x`, and `compare`, `stage` and `announce --draft` take `--head-repository` and `--base-repository`. An observation's `checkout.repositories` gives each copy's folder, ref, commit and whether it held changes, and the cache keys an observation by every copy's commit. `rehearse services --json` gives a service's `repository`, and the `root` each running copy runs in.

```announce
rehearse: scenarios/help.rehearse.yaml — run and up take --repository, and compare, announce and stage take --head-repository and --base-repository.
```
