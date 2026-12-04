---
'@kurvball/rehearse': patch
---

The accessibility trees Rehearse keeps no longer show what is in a secret field. Before 1.12.1, the value of a password field (and of a field whose `autocomplete` is a password, a one-time code or a card's number, expiry or code, or that a text-security style masks) showed in `rehearse drive snapshot`, in a flow's or a piece's observed trees, and so in comparison output and the stage; from 1.9.0 also in the stage's static copy, which the GitHub Action uploads as an artifact. Such a value now reads `‹secret›`. Flow and piece observations are taken again rather than read from the cache, since their trees change. Trees from a service's own driver are as that driver makes them.
