---
'@kurvball/rehearse': minor
---

A service that names another's `{{<service>_url}}` or `{{<service>_port}}` (in its `up`, `url`, `ready`, `down` or `env`, or a stand-in's `env` or `real.env` for it) now brings that one up first, wherever it comes up: a run, `rehearse up`, `rehearse drive` and the stage. Before, a run brought up only the services its scenario needed, in the order the manifest lists them, so the placeholder could stay unfilled. Services that name each other in a circle are refused when the manifest loads.
