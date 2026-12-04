# Security

## Reporting a problem

Please don't open a public issue, pull request or discussion for a security problem. Report it privately, through
GitHub's [private vulnerability reporting](https://github.com/kurvball/rehearse/security/advisories/new) for this
repository, or by email to **oss@kurvball.ca**. Say what you found, how to reproduce it, and what it could let someone
do.

- **You'll get an acknowledgement within 3 business days.**
- **If 6 business days pass with no reply,** email **oss@kurvball.ca** again, saying it is an escalation.
- **Reproduce it yourself before reporting it.** An AI-generated report nobody verified is closed, as
  [AI_POLICY.md](AI_POLICY.md) says.

The fix is made in the advisory's private fork and released as a patch. The advisory is then published with credit to
you, and a CVE when the problem warrants one.

## What Rehearse does that matters for security

- **It runs your repository's commands.** `rehearse.yaml` names commands to bring services up, sign in and seed.
  Rehearse runs them as you, in your checkout. Only use a manifest you trust, as you would a `package.json` script.
- **It handles local tokens.** Sign-in commands give tokens for local people. Rehearse scrubs them from what it keeps
  and prints, and prints them only with `rehearse people --json`. A person is never an authentication bypass in product
  code: it is a sign-in your local services already trust.
- **It listens only on 127.0.0.1.** The stage and the drive daemon never listen on other interfaces.
- **It keeps its state in `.rehearse/`,** beside the manifest. Add it to `.gitignore`.

## Out of scope

| Report                                                                                              | Why it is out of scope                                                                                                       |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| A command in your own `rehearse.yaml` or scenario files does something harmful                      | Rehearse runs the commands its manifest names, as you, by design. Use only a manifest you trust.                             |
| A token for a local person is visible to someone who can already read your checkout or `.rehearse/` | Local people are sign-ins your local services trust; Rehearse scrubs them from what it prints and keeps, not from your disk. |
| The stage or the drive daemon can be reached from another program on your own machine               | Both listen on 127.0.0.1 only, and the stage answers only its own page; a local program running as you is outside the model. |
| A vulnerability in a dependency with no path to exploit it through Rehearse                         | Report it to the dependency. Dependabot alerts cover Rehearse's own dependencies.                                            |
| A missing hardening header or a theoretical issue with no proof of impact                           | Send a reproduction that shows the impact, and it is in scope.                                                               |

## Supported versions

The latest minor release of the latest major version gets security fixes: today, the newest 1.x release. An older
release gets a fix only by upgrading to that one.
