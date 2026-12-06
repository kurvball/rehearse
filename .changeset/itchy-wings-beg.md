---
'@kurvball/rehearse': minor
---

Keys: a service's `keys` names the secrets its `up` gets as it starts, and the manifest's `keys` says where each comes from, a password manager's `op://` reference or this computer's own key store (the keychain, the Secret Service, Credential Manager), never its value. Rehearse looks each up as the service starts, refuses one that looks live or is missing, writes none to disk, and shows each as `{{key:<name>}}` in everything it prints or keeps. `rehearse keys` lists them, `--check` looks each up, and `rehearse keys add <key>` keeps one on this computer. The SDK exports `keysOut`, `keepKey` and `withoutKeys`.

```announce
rehearse: scenarios/help.rehearse.yaml — rehearse --help lists keys, and rehearse keys --help says how to use it.
```
