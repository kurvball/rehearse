# Decisions

One line per decision a person made, newest last: its date, who decided, the areas it covers (`*` for the whole
project), its kind, and what was decided. `ashlar onboard` reads them into the guide in `docs/onboarding/`, and its
open questions say what is still to decide. Add a line only on a person's word; Git keeps the history.

- 2026-12-03 @daguenette [*] owner: @daguenette
- 2026-12-03 @daguenette [src] decision: Rehearse is one web app in src/. The CLI and the stage's server are its main side, each folder of src a service area imported through its index.ts; the stage's page, src/stage/client, is its renderer, and the page's screens are features, so Ashlar's UI rules apply to them. The page talks to the server only through fetch. No rule is turned off.
- 2026-12-03 @daguenette [*] rule: Rehearse goes public only when it passes every Ashlar rule with no baseline. The baseline is burned down one rule or folder per pull request, behaviour unchanged.
- 2026-12-03 @daguenette [*] decision: MIT licence, Copyright (c) 2026 Kurvball, for every Kurvball project.
- 2026-12-03 @daguenette [SECURITY.md, CODE_OF_CONDUCT.md] decision: Security and conduct reports go privately to oss@kurvball.ca; security also through GitHub's private vulnerability reporting. Conduct reports never go through the public tracker.
- 2026-12-03 @daguenette [CONTRIBUTING.md] decision: Questions and ideas go to GitHub Discussions, not Discord; issues are for bugs and accepted work. Discussions turn on when Rehearse goes public.
