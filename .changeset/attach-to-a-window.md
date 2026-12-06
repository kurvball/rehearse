---
'@kurvball/rehearse': minor
---

A service with `attach: cdp` in `rehearse.yaml`, such as an Electron app started with `--remote-debugging-port={{port}}`, is driven in its own window: flows, `rehearse compare` and `rehearse drive` attach to its first window over the DevTools protocol at its url, instead of opening the url in Chromium, and leave the app running. Rehearse signs the person in there (headers, cookies, storage, then a reload and their sign-in steps), fixes the clock and colour scheme, and reads a flow's `start` from the window's own address. A window that isn't shown gives no screenshot: the flow keeps none and says so. `rehearse services --json` gains `attach` (`cdp` or `null`). A service can't have both `drive` and `attach`; `rehearse try` and `rehearse record` refuse an attached service for now.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse drive --help says a service with attach: cdp is driven in its own window.
```
