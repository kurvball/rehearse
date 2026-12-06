---
added: unreleased
json: try
words:
  scenario:
    added: unreleased
    says: The scenario the answer is about, by its id.
flags:
  works:
    added: unreleased
    says: The answer is Works.
  doesnt:
    added: unreleased
    says: The answer is Doesn't.
  by:
    added: unreleased
    says: Who answered, as `<kind:name>`, the kind `person`, `agent`, `teammate` or `system`.
  for:
    added: unreleased
    default: nobody
    says: The person an agent or a teammate answers for.
  note:
    added: unreleased
    default: none
    says: What they saw, up to 4,000 characters.
  mode:
    added: unreleased
    default: head
    says: What they looked at.
  world:
    added: unreleased
    default: none
    says: The world they tried it in.
  as:
    added: unreleased
    default: none
    says: The person they tried it as.
  base:
    added: unreleased
    default: '`base` in the manifest'
    says: The base whose comparison gives the verdict.
  on:
    added: unreleased
    default: the checkout
    says: The checkout the answer is about.
---

`answer` keeps a Works or Doesn't for a scenario without the stage: it adds one line to `.rehearse/tries.jsonl`, the
line the stage's Works and Doesn't add (schema [`try`](/reference/json/#try)), with the verdict and base commit of the
latest comparison of this base and head, and the head's commit. It is how a program, or an agent through the MCP
tool `answer`, gives an answer, and the library's `recordAnswer` does the same. The verdict and base are kept only
when that comparison ran on the head's commit; after a new commit they are `null` until you compare again. A
comparison of another folder (`rehearse compare --head ./folder`) gives its verdict to an answer `--on ./folder`.

`--by` says who answered, in the speaker shape Acta's records use: `--by person:Robin` for a person, `--by agent:Lead
--for Robin` for an agent answering for one. An agent says it is one, never a person: a person's try is their
evidence. Each name keeps to one line and 200 characters. A token a person's `token: { env }` holds is scrubbed from
the note and the names, as `{{<person>}}`; never write one there.

It exits 0 when it kept the answer, 1 for a scenario that is in neither the head nor the latest comparison (code
`no_scenario`), and 2 for a usage mistake (code `usage`): no `--works` or `--doesnt`, or both, `--by` that isn't
`<kind:name>`, a name past 200 characters, or a `--mode` that isn't `base`, `head` or `diff`.

```text title="Terminal"
$ rehearse answer flows/basket.flow.yaml --doesnt --by agent:Lead --for Robin --note "The basket says 1."
Kept: ✗ Doesn’t for flows/basket.flow.yaml (head), by Lead (agent) for Robin; it was unsaid.
```
