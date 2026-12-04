---
'@kurvball/rehearse': patch
---

A step in a flow or in `drive` that names an element now waits up to 5 seconds for it to appear, so a page that shows it only once its data loads no longer fails now and then with `not_found`. A service whose `up` hands over to a daemon a moment after the app is ready now counts as one, so flows through its own driver still bring it up afresh. The flow runner is now `flow/6`, so flow observations cached by an earlier Rehearse are taken again once.
