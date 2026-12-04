---
added: unreleased
json: record
words:
  file:
    added: unreleased
    says: The flow file to write, relative to the current folder, ending in `.flow.yaml` (or `.yaml`, `.yml`). Its folders are made when they aren't there.
flags:
  from-drive:
    added: unreleased
    default: off
    says: Writes the steps the current or latest [`drive`](#drive) took, instead of opening a browser.
  service:
    added: unreleased
    default: '`scenarios.flows.service`, else the default service'
    says: The service to open and record, brought up as `drive start` brings it up.
  world:
    added: unreleased
    default: '`defaults.world`'
    says: The world to build when it brings the service up.
  as:
    added: unreleased
    default: '`defaults.person`'
    says: The person to sign in as.
  start:
    added: unreleased
    default: '`/`'
    says: The path it opens.
  name:
    added: unreleased
    default: the file's name in words
    says: "The flow's `name`, up to 120 characters: what it tries, in plain words."
  force:
    added: unreleased
    default: off
    says: Replaces a file that is already there.
---

`record` writes a flow you can run with [`run`](#run), every step by accessible name, from one of two walks:

- **A drive.** `--from-drive` takes the steps the current or latest `rehearse drive` took, in order: each click, fill,
  type and key that worked, and each snapshot of a named element, as a `snapshot` step that checks it is there. It
  leaves out the steps that failed, and looks: a snapshot of the whole page, a screenshot. The flow starts as the drive
  did: its service or piece, world, person and start path.
- **A person.** Without `--from-drive`, it brings the service up as `drive start` does, signs in as the person, and
  opens a Chromium window on it. Each click, field you fill, option you choose and key you press there becomes a step,
  until you close the window or press Ctrl-C. Then it closes the browser and stops what it brought up.

Either way it writes the file, prints it, and lists what to check in it, each with its line. It adds no check you didn't
make: when the flow runs, Rehearse observes the page after every step, and a comparison names each step whose tree
changed.

The person's browser names what you do as a screen reader would, from Chromium's own accessibility tree, never by a
selector:

- **A click** is a `click` step with the role and name of what you clicked, or of the button, link or other control
  around it. `role:` is written only when the name alone doesn't pick one element. A click on a field is left out:
  filling it says enough. So is a click on a plain table cell, one that can't take focus and doesn't look clickable.
- **Typing** in a field becomes one `fill` step with what the field holds when you leave it, however many keys you
  pressed, whatever its length. Keys pressed outside a field become one `type` step. A character made with Alt, AltGr
  or Option is typing, not a shortcut.
- **Choosing an option** in a select is a `fill` step with the option's label. When two options share that label, or
  more than one option was chosen, a warning says which one the flow chooses.
- **A key** that does something, such as Enter, Escape, Tab or a shortcut like `Meta+k`, is a `key` step. A key that
  edits a field's text, such as Backspace or Control+v, is left out.
- **Two elements with the same role and name** keep the step, and a warning points to its line: the flow stops there
  until one of them is renamed. Two fields with one name stay two steps. Rehearse checks the name on the page before
  the step and after it, as `run` will, even when the step leaves the page.
- **Something with no role or name** is left out, and a warning says after which step: a click, or text typed into a
  field with no name, which the warning quotes unless it may be a secret.
- **A frame** is out of sight: what you do in one is left out, and a warning names the frame.

Text Rehearse can't tell is safe is never recorded. It writes a placeholder instead, and a warning at its line, so you
fill it in:

- `<password>` for a field that may hold a secret: one that is, or ever was, of type password (a "show password"
  button doesn't change that), one whose `autocomplete` is `current-password`, `new-password` or `one-time-code`,
  and one whose name, id or label says pass, secret, token, otp or pin.
- `<not recorded>` for text typed where Rehearse can't see the field, such as inside a closed shadow root; for text
  longer than 100,000 characters; and for text holding a token it can't fill in.

Recorded text replays as it was typed: when it holds `{{`, the step gets `literal: true`, so `run` types it as
written. When you type the signed-in person's own token into a field, the flow writes `{{token}}`, which `run` fills
in. Another person's token is never written.

It records the top page only, and up to 60 steps. A service with its own [`drive:`](/reference/manifest/#services) has
no browser to record: drive it step by step, then use `--from-drive`. Ctrl-C ends the recording, and Rehearse ignores
any more Ctrl-C until it has written the file and stopped what it brought up.

The steps a drive takes are kept in `.rehearse/drive-steps.jsonl`, which only you can read, from one `drive start` to
the next, so `--from-drive` writes the latest drive after it stopped too. The same rule holds there: a step whose text
may be a secret, or was typed where Rehearse can't see the field, is kept without its text, and so is a step that
failed. A service's own driver types where Rehearse can't see, so the text of each `type` through it is kept out and
written as `<not recorded>`, with a warning. `drive record <file.webm>` is something else: a step that records video
through a service's own driver.

When `$REHEARSE_RECORD_CDP_PORT` names a port, the browser runs headless and listens for the Chrome DevTools Protocol
on that port of 127.0.0.1, so a program acts as the person, as Rehearse's own tests do. Anything on the machine can
then drive that browser, signed in as the person, until it closes.

It exits 0 when it wrote the file. It exits 1 when the file is already there and `--force` isn't given (code
`exists`), when there is nothing to write (code `no_steps`: no drive ran, or no step was kept), and when the service
or the browser can't be had (`no_service`, `no_browser`). It exits 2 for usage, such as `--from-drive` with
`--service`, or a file that isn't YAML.

The following drives the web fixture from Rehearse's repository (`test/fixtures/web`, shown as `/work/web`), then
writes what it did.

```text title="Terminal"
$ rehearse drive start --start /account
$ rehearse drive fill --name Email --with ada@example.test
$ rehearse drive fill --name Password --with 'correct horse'
$ rehearse drive fill --name Plan --with Team
$ rehearse drive click --name Save
$ rehearse drive click --name Remove
More than one button is named “Remove”, so drive can’t tell them apart:
  button “Remove” in list “Addresses”
  button “Remove” in list “Addresses”
$ rehearse drive snapshot --name Account --role status
- status "Account": Saved ada@example.test on the Team plan, with a password
$ rehearse drive stop
$ rehearse record flows/save-account.flow.yaml --from-drive
Wrote flows/save-account.flow.yaml:

name: Save account
service: web
start: /account
world: quiet
person: owner
steps:
  - fill: Email
    with: ada@example.test
  - fill: Password
    with: <password>
  - fill: Plan
    with: Team
  - click: Save
  - snapshot: Account
    role: status

Left out 1 failed step.
flows/save-account.flow.yaml:9: Rehearse never records what is typed in a password field, or in one that may hold a secret: write what this flow types there in place of <password>.
Run it: rehearse run flows/save-account.flow.yaml

$ rehearse record flows/save-account.flow.yaml --from-drive
flows/save-account.flow.yaml is already there. Give --force to replace it.
```

With `--json`, the same `record` prints the [`record`](/reference/json/#record) object, with `"from": "drive"`.

A person records from a window. The following clicks the first “Remove” in it, then closes it. Progress goes to
stderr, and the flow to stdout.

```text title="Terminal"
$ rehearse record flows/remove-home.flow.yaml --start /account
Bringing web up in /work/web: node server.mjs --port 37577
web is ready at http://127.0.0.1:37577 (265 ms).
Recording web at http://127.0.0.1:37577/account in a Chromium window. Close it, or press Ctrl-C, to write the flow.
  click “Remove” (button)
web is down (/work/web).
Wrote flows/remove-home.flow.yaml:

name: Remove home
service: web
start: /account
world: quiet
person: owner
steps:
  - click: Remove
    role: button

flows/remove-home.flow.yaml:7: More than one button is named “Remove”, so the flow can’t tell them apart and stops here: give each its own name, then run it.
Run it: rehearse run flows/remove-home.flow.yaml
```
