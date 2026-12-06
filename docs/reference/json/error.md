---
added: 0.1.0
printedBy: Any command that refuses, with `--json`
fields:
  ok: Always `false`.
  error: The refusal.
  error.file: The file at fault.
  error.line: The line at fault.
---

Each `code` is one of these, and new codes may come within v1. Read `says` to a person; branch on `code`.

| Code                                               | When                                                                                                                   |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `usage`                                            | A flag, word or value the command doesn't take, or one it needs. Exit 2.                                               |
| `no_manifest`, `manifest`, `yaml`                  | No `rehearse.yaml` was found or read; it doesn't meet its schema; it isn't YAML.                                       |
| `exists`                                           | `init` found a `rehearse.yaml` already there; `stage --static` found a folder of other files.                          |
| `no_checkout`, `git`, `prepare`, `overlay`         | A checkout isn't there; git couldn't do it; `prepare` failed; an overlay file is missing.                              |
| `no_scenario`, `no_service`, `no_world`, `no_real` | A scenario, service or world isn't declared; a stand-in has no real one.                                               |
| `service`, `world`, `sign_in`                      | A service didn't come up; a world didn't build; the sign-in failed.                                                    |
| `no_key`, `live_key`, `key`                        | A service's key isn't there; it looks live; it is too short, or its password manager or key store didn't answer.       |
| `announce`, `no_browser`, `piece`                  | An announcement can't be read; no Chromium; a piece's package can't render.                                            |
| `not_compared`                                     | `announce --draft` couldn't compare: the base or the head didn't come up.                                              |
| `no_comparison`                                    | `stage --static` found no comparison of this checkout with the base that it can read.                                  |
| `stale_comparison`                                 | `stage --static` found a flow or piece observation taken before Rehearse hid secret fields in trees: compare again.    |
| `stage`                                            | The stage didn't start, its port is taken, one already runs, none runs for `open --no-start`, or its page isn't built. |
| `crashed`                                          | Something Rehearse didn't expect. `REHEARSE_DEBUG=1` shows the stack.                                                  |

The stage's API answers its own refusals in this shape too, with codes such as `refused` (not its own page),
`no_world` and `no_person` (a world or person the manifest doesn't declare), `not_run` and `not_found`. See
[the stage's API](/reference/cli/#the-stages-api).
