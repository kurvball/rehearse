---
added: 0.3.0
json: drive
steps:
  start:
    added: 0.3.0
    says: Brings the service up, opens it signed in as the person, and keeps it open until `stop`.
  click:
    added: 0.3.0
    says: Clicks the one element with that accessible name.
  type:
    added: 0.3.0
    says: Types the text into whatever has focus.
  key:
    added: 0.3.0
    says: 'Presses one key, named as Playwright names it: `Enter`, `Escape`, `Meta+k`, `ControlOrMeta+j`.'
  fill:
    added: 0.3.0
    says: "Fills a field by its name; in a select, chooses the option with that label. Rehearse's browser only: a service's own driver refuses it."
  snapshot:
    added: 0.3.0
    says: 'Prints the accessibility tree: of the whole page, or of the one element named.'
  screenshot:
    added: 0.3.0
    says: Saves a PNG, relative to the folder you ran the command in.
  record:
    added: 0.3.0
    takes: '`<file.webm>`'
    says: "Passed to a service's own driver. Rehearse's browser refuses it: it doesn't record video yet."
  stop:
    added: 0.3.0
    says: Closes the browser and stops what `start` brought up.
flags:
  service:
    added: 0.3.0
    default: '`scenarios.flows.service`, else the default service'
    says: The service to drive.
  piece:
    added: 0.3.0
    says: Drives that piece's canvas, in Rehearse's browser, instead of a service.
  world:
    added: 0.3.0
    default: '`defaults.world`'
    says: The world to build when `start` brings the service up.
  as:
    added: 0.3.0
    default: '`defaults.person`'
    says: The person to sign in as.
  on:
    added: 0.3.0
    default: the checkout
    says: The folder to drive.
  start:
    added: 0.3.0
    default: '`/`'
    says: The path `start` opens.
  scheme:
    added: 0.5.0
    default: '`$DRIVE_SCHEME`, else light'
    says: Drives Rehearse's browser in the light or dark colour scheme. A service's own driver may read `DRIVE_SCHEME` too.
  name:
    added: 0.3.0
    says: The element's accessible name.
  role:
    added: 0.3.0
    says: Narrows `--name` to an ARIA role, such as `button`, `link` or `textbox`, so it needs `--name`.
  with:
    added: 0.3.0
    says: The text `fill` puts in the field.
---

A name matches when it is the same once spaces are tidied; case counts. When nothing matches, the answer lists up to
five names close to it. When more than one element matches, give `--role`.

`start` drives one of these:

- With `--piece <id>`: that piece's canvas, in Rehearse's browser.
- Otherwise the service named by `--service`, else `scenarios.flows.service`, else the default service. When that
  service has a [`drive`](/reference/manifest/#services) command, each step goes through it: Rehearse runs
  `<drive> <step> … --json` in the service's folder and reads the last line it prints. Such a driver can't sign in as
  a person: the answer says so in `said`.
- When that service has [`attach: cdp`](/reference/manifest/#attach), such as an Electron app: its own window,
  reached over the DevTools protocol at its url. Rehearse signs the person in there and reloads the window once, then
  takes the steps in it; `--start` is read from the window's own address, and `--scheme` applies. A window that isn't
  shown gives no `screenshot`. <Since v="unreleased" />
- Otherwise Rehearse's browser: a headless Chromium kept open by a small daemon on 127.0.0.1. `start` brings the
  service up when it isn't up in that checkout (running the world's `before`, then its `add`), signs in as `--as`
  with the person's [`browser`](/reference/manifest/#people) entry, fixes the clock at 2026-01-15T12:00:00Z, and opens
  `--start`. It waits up to 120 seconds; its log is `.rehearse/logs/drive.log`.

One drive runs at a time per manifest. Each step it takes is kept in `.rehearse/drive-steps.jsonl` until the next
`start`, so [`record --from-drive`](#record) can write the walk as a flow. Rehearse keeps typed text only for plain
fields it can see: a step's text is kept out when its field isn't plain, may hold a secret or later becomes one, when
focus moved while it typed, when it went through a service's own driver, and when it failed. Text is written to the
log only once Rehearse has looked at its field again, before the next step or at `stop`.

Every step answers in the [`drive`](/reference/json/#drive) shape, even a usage error: `{ok, command, ms, file, tree}`
or `{ok: false, command, ms, failure, says}`, plus `v` and `driver`. A refusal outside the steps, such as a manifest
Rehearse can't read or a service that doesn't come up for its own driver, prints the
[`error`](/reference/json/#error) shape. A step that names an element waits up to 5 seconds for it to appear before it
answers `not_found`. It exits 0 when the step is done; 1 when it failed (`not_found`, `ambiguous`,
`not_running`, `timed_out`, `crashed`); and 2 for usage.

The shop's API has no web page, so the following opens one of its JSON answers.

```text title="Terminal"
$ rehearse drive start --service api --start /about
$ rehearse drive snapshot
- text: "{\"name\":\"The Shop\",\"payments\":\"fake\"}"
$ rehearse drive click --name Save
Nothing on screen is named “Save”.
```

A secret field's value reads `‹secret›` in a snapshot: a password field, a password or one-time-code `autocomplete`, a
card's number, expiry or code, and a field a text-security style masks.

`start` prints nothing in words when it succeeds, and `click` exits 1. The same steps, and more, print the following
with `--json`.

```text title="Terminal"
$ rehearse drive snapshot --json
{"v":1,"ok":true,"command":"snapshot","ms":150,"file":null,"tree":"- text: \"{\\\"name\\\":\\\"The Shop\\\",\\\"payments\\\":\\\"fake\\\"}\"","driver":"browser"}
$ rehearse drive click --name Save --json
{"v":1,"ok":false,"command":"click","ms":7,"failure":"not_found","says":"Nothing on screen is named “Save”.","driver":"browser"}
$ rehearse drive screenshot ../about.png --json
{"v":1,"ok":true,"command":"screenshot","ms":23,"file":"/work/about.png","tree":null,"driver":"browser"}
$ rehearse drive key Ctrl+k --json
{"v":1,"ok":false,"command":"key","ms":0,"failure":"usage","says":"Drive can't press Ctrl+k: name it as Playwright does, such as Enter or Meta+k.","driver":null}
$ rehearse drive start --json
{"v":1,"ok":false,"command":"start","ms":63,"failure":"usage","says":"Rehearse is already driving api in /work/shop: `rehearse drive stop` first.","driver":"browser"}
$ rehearse drive stop --json
{"v":1,"ok":true,"command":"stop","ms":0,"file":null,"tree":null,"driver":"browser"}
$ rehearse drive snapshot --json
{"v":1,"ok":false,"command":"snapshot","ms":72,"failure":"not_running","says":"Nothing is being driven: start with `rehearse drive start`.","driver":null}
$ rehearse drive stop --json
{"v":1,"ok":true,"command":"stop","ms":61,"file":null,"tree":null,"driver":null,"said":null}
```

A usage error names its step in `command` when the first word is one (`key` above), else `null`. `stop` with nothing
driven is done, with `driver: null`, so an agent can stop first to start clean.
