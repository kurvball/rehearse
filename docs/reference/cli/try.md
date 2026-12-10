---
added: 1.18.0
json: try-event
steps:
  start:
    added: 1.20.0
    says: Opens the try in the background, as `try` without a step does, and answers once both sides are up, with every event so far, `ready` first.
  events:
    added: 1.20.0
    says: Answers with the events from `--since` on, waiting up to `--wait` seconds for one when there is none yet.
  point:
    added: 1.20.0
    says: Quotes the next element the person clicks on that side, `base` or `head`, as a `pointed` event.
  stop:
    added: 1.20.0
    says: Ends the try, brings down what it brought up, and answers with the events that came meanwhile, `ended` last.
words:
  scenario:
    added: 1.18.0
    says: The flow the person follows, by its id. Its steps tick on each side as the person takes them. Without one, the person tries the service freely.
flags:
  service:
    added: 1.18.0
    default: "the flow's service, else `scenarios.flows.service`, else the default service"
    says: The service each side opens.
  base:
    added: 1.18.0
    default: '`base` in the manifest'
    says: The ref, or `./folder`, the base runs from.
  on:
    added: 1.18.0
    default: the checkout
    says: The checkout the head runs from.
  world:
    added: 1.18.0
    default: "the flow's world, else `defaults.world`"
    says: The world to build when it brings each side's services up.
  as:
    added: 1.18.0
    default: "the flow's person, else `defaults.person`"
    says: The person to sign in as on both sides.
  since:
    added: 1.20.0
    default: '0'
    says: '`events` answers with the events from this one on, counted from 0: pass the `next` the last answer gave.'
  wait:
    added: 1.20.0
    default: '0'
    says: How many seconds `events` waits for an event when there is none yet, 600 at most. It answers as soon as one comes, or when the try ends.
---

`try` opens the base and the head side by side, each in its own Chromium window, for a person to try a change with
their own hands. It brings each side's services up, as [`drive start`](#drive) does, in a fresh base checkout and in
the head, and signs the person in on both. Both sides are up at once whatever `budget.services` says, so each service a
side opens must have `port: auto`; one with a fixed port is refused (code `service`). A flow whose service has its own
`drive` is refused too.

With a flow, Rehearse reads what the person does on each page, as [`record`](#record) does, and ticks the flow's steps
in order: a click or a fill by its accessible name (and role, when the step gives one), a key, typing for a `type`
step, and a `snapshot` step once its element shows. What a person does can tick a step up to three steps ahead, by its
name, and the steps it skips stay unticked; typing ticks a `type` step only when it is next. A `snapshot` step the
person moved past ticks later if its element shows. What they do that the flow doesn't have next is reported as off
the flow, without what they typed; Tab between fields isn't. A value a secret field holds is hidden in the names it
reports, as `record` hides it.

To quote an element into a note, type `point base` or `point head`, then click it on that side, or Alt-click it on
either. The click doesn't reach the page, and it quotes a disabled control or an element inside a frame too. Rehearse
reads the element's role and accessible name from the browser's accessibility tree, over the DevTools protocol, and
quotes it as `button "Save"`; plain text is quoted as `text`. A field is quoted by its label, never by what it
holds.

When the manifest has an [`inbox`](/reference/manifest/#inbox), each message a side's inbox keeps is reported as it
lands. Close either window, type `stop`, or press Ctrl-C to end: Rehearse brings down what it brought up, and exits 0.

With `--json`, `try` prints one [`try-event`](/reference/json/#try-event) per line as it happens, instead of one object
at the end: `ready` first, then `step`, `off`, `pointed` and `mail` events, and `ended` last. The library's
`startLiveTry` yields the same events.

**In the background, for a program.** A program that can't hold `try` open, such as an agent through the [MCP tool
`try`](#mcp), takes the same try one step at a time. `try start` opens it in the background and answers once both sides
are up. Each step answers with one [`try-events`](/reference/json/#try-events) object: the events it has to tell,
`next`, the count to pass as `--since` to read on, and whether the try has `ended`. `try events --since <next> --wait
60` waits for what the person does next. `try point head` quotes the next element they click on the head. `try stop`, or
the person closing a window, ends it and brings down what it brought up; the events stay readable until the next `try
start`. One try runs at a time in a repository: a second `try start` is refused with code `usage`, and `events`, `point`
or `stop` with none started is refused with code `no_try`, as is `point` once it has ended. While it is still opening,
`point` is refused with code `usage`, and `stop`, or interrupting `try start` as cancelling the MCP call does, ends it
as soon as it has opened.

When `$REHEARSE_TRY_CDP_PORTS` names two ports, such as `9301,9302`, both sides run headless and listen for the
Chrome DevTools Protocol on those ports of 127.0.0.1, the base's then the head's, so a program acts as the person, as
Rehearse's own tests do. Anything on the machine can then drive both browsers, signed in as the person, until the try
ends. `$REHEARSE_TRY_SCALE`, from 1 to 3, sets how many pixels those headless sides draw each point with, so a program
that shows them on a sharper screen, such as one at 2, gets frames as sharp as the screen.

The following tries the shop's basket flow, where the head renamed a button.

```text title="Terminal"
$ rehearse try flows/basket.flow.yaml
Type point base or point head to quote what you click next there, or stop to end.
The base (main) is at http://127.0.0.1:41871/; the head is at http://127.0.0.1:41873/.
flows/basket.flow.yaml has 4 steps:
  1. fill “Search” with “pens”
  2. click “Add to basket” (button)
  3. click “Add to basket”
  4. look at “Basket” (status)
The base did step 1: fill “Search” with “pens”.
The base did step 2: click “Add to basket” (button).
The base did step 3: click “Add to basket”.
The base did step 4: look at “Basket” (status).
The head did step 1: fill “Search” with “pens”.
The head: click “Add to cart” (button), which isn't a step the flow has next.
point head
Pointed at on the head: button "Add to cart"
stop
The try was stopped.
```

The same try in the background:

```text title="Terminal"
$ rehearse try start flows/basket.flow.yaml
The base (main) is at http://127.0.0.1:41871/; the head is at http://127.0.0.1:41873/.
flows/basket.flow.yaml has 4 steps:
  1. fill “Search” with “pens”
  2. click “Add to basket” (button)
  3. click “Add to basket”
  4. look at “Basket” (status)
Read on with `rehearse try events --since 1`.
$ rehearse try events --since 1 --wait 60
The head did step 1: fill “Search” with “pens”.
Read on with `rehearse try events --since 2`.
$ rehearse try stop
The try was stopped.
```
