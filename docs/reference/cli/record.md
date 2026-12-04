---
added: 1.13.0
json: record
words:
  file:
    added: 1.13.0
    says: The flow file to write, relative to the current folder, ending in `.flow.yaml` (or `.yaml`, `.yml`). Its folders are made when they aren't there.
flags:
  from-drive:
    added: 1.13.0
    default: off
    says: Writes the steps the current or latest [`drive`](#drive) took, instead of opening a browser.
  service:
    added: 1.13.0
    default: '`scenarios.flows.service`, else the default service'
    says: The service to open and record, brought up as `drive start` brings it up.
  world:
    added: 1.13.0
    default: '`defaults.world`'
    says: The world to build when it brings the service up.
  as:
    added: 1.13.0
    default: '`defaults.person`'
    says: The person to sign in as.
  start:
    added: 1.13.0
    default: '`/`'
    says: The path it opens.
  name:
    added: 1.13.0
    default: the file's name in words
    says: "The flow's `name`, up to 120 characters: what it tries, in plain words."
  force:
    added: 1.13.0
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
- **Typing** in a plain field becomes one `fill` step with what the field holds when you leave it, however many keys
  you pressed. Characters typed anywhere else are never kept: see below. A character made with Alt, AltGr or Option
  is typing, not a shortcut.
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

Rehearse keeps typed text only for plain fields it can see. A plain field is a native `<input>` of type text, email,
search, url, tel or number, or a `<textarea>`, in the page itself, an open shadow root or a same-origin frame, and
not secret. Rehearse checks every field you typed in again whenever the page changes (a class, a style, a stylesheet,
a label), and when it writes the step, so a field masked after you typed in it is caught too. A field is secret when
any of these holds:

- it is, or ever was, of type password, or another field with its name, id or accessible name was;
- its `autocomplete` is `current-password`, `new-password`, `one-time-code`, `cc-number`, `cc-csc`, `cc-exp`,
  `cc-exp-month` or `cc-exp-year`;
- CSS masks it, with `-webkit-text-security` or a `text-security` font;
- its accessible name, `aria-labelledby`, placeholder, title, name, id or label says pass, pwd, secret or token; has
  the word otp, totp, pin, pincode, nip, key, apikey, cvv, cvv2, cvc, ssn, iban or securitycode; or says security
  code, verification code, authentication code, recovery code or card number.

Any other text gets a placeholder, and a warning at its line, so you fill it in:

- `<password>` for a secret field, and for the option chosen in a secret select, such as one whose `autocomplete` is
  `cc-exp`, even when it becomes secret after you chose;
- `<not recorded>` for everything else: a custom element, an element with `role="textbox"` that isn't an input,
  `contenteditable`, a closed shadow root, keys typed with nothing focused, text longer than 100,000 characters, and
  text holding a token the flow can't fill in.

A flow file gets committed, so Rehearse keeps secret values out of names too. When the name of an element you used holds
the value of a secret field, such as a button named "Copy hunter2" beside a password field holding `hunter2`, Rehearse
writes `‹secret›` in its place (`click: Copy ‹secret›`) and says so at its line and as it records. That step won't match
until you edit its name, which is the safe way for it to fail. It remembers what you typed into a secret field after the
page moves on, so a name on the next page that holds it is hidden too. It looks for whole values, so a name that holds
only a piece of one, as "Run tests" holds the start of a password `testpass9`, stays as it is. When Rehearse can't read
the page's secret values, it keeps the name as it is and warns you to check it before you commit the flow.

A warning never quotes what was typed: for a field with no name, it says how many characters. Named keys, such as
Enter, Escape, Tab, the arrows and shortcuts with Control or Meta, are kept as `key` steps wherever they are pressed.
In a field, any other key is left out.

Recorded text replays as it was typed: when it holds `{{`, the step gets `literal: true`, so `run` types it as
written. When you type the signed-in person's own token into a field, the flow writes `{{token}}`, which `run` fills
in. A token written any other way, in another case, URL-encoded, in base64 or in part, and another person's token,
are never written. Neither is a token in `--start`: the flow's `start` leaves out the query and fragment that held
it, with a warning.

It records the top page only, and up to 60 steps. A service with its own [`drive:`](/reference/manifest/#services) has
no browser to record: drive it step by step, then use `--from-drive`. Ctrl-C ends the recording, and Rehearse ignores
any more Ctrl-C until it has written the file and stopped what it brought up.

The steps a drive takes are kept in `.rehearse/drive-steps.jsonl`, which only you can read, from one `drive start` to
the next, so `--from-drive` writes the latest drive after it stopped too. The same rule holds there. A `fill` keeps its
text only when the field it named is plain and is the one that took the text; a `type` only when focus was on a plain
field before and after it. The text waits in the drive's memory, and the log holds a placeholder, until Rehearse looks
at the field again: before the next step, at `stop`, or when `record --from-drive` asks a running drive. It takes the
text back out of the log when the field has since become secret, in the page or in a same-origin frame. A drive that
dies before it looks again leaves `<not recorded>`, with a warning. A step that failed keeps no text, and neither does a `type` through a
service's own driver, which Rehearse can't see: it is written as `<not recorded>`, with a warning. A token in the start
path is left out with the path's query and fragment. `drive record <file.webm>` is something else: a step that records video
through a service's own driver.

What it doesn't catch:

- **A piece of a token under 12 characters.** Rehearse looks for a person's token in any case, URL-encoded, in base64
  and by any part of 12 characters or more; a shorter part goes through.
- **Labels in other languages.** The words that mark a field secret are English; a field labelled only in another
  language is secret only by its type, `autocomplete` or mask.
- **The value, not the keys.** A `fill` holds what the field held when you left it, which may include text you didn't
  type, such as a value the page put there.
- **A password field in an open shadow root, before it is used.** Rehearse watches a shadow root once something in it
  is clicked, focused or typed in, so a field there that stopped being a password before then isn't known to have
  been one.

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
