---
'@kurvball/rehearse': minor
---

Rehearse ships a GitHub Action, `kurvball/rehearse`. On every pull request it compares the change with its base (`--affected`, announcements from changesets), posts one comment it updates on every push, places each finding on its line, uploads a static copy of the stage as the artifact `rehearse-stage`, and fails the check unless the change passes. `preview-url` links a published copy.
