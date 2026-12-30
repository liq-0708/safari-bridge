# Security

English · [简体中文](SECURITY.zh.md)

## Reporting a problem

Please don't open a public issue. [Report it privately here](https://github.com/liq-0708/safari-bridge/security/advisories/new) (that is **Report a vulnerability** on this repository's Security page), with the steps to reproduce it and your versions of macOS and Safari.

Only the latest version gets fixes.

## What it protects against, and what it doesn't

- **Web pages, and other devices on your network**: the local helper only listens on 127.0.0.1, and every message has to be signed with a key made on this Mac during installation. Only your user account can read the key file.
- **Instructions hidden in web pages**: Claude is told to treat page content as information, not as commands, but that can't be guaranteed. This is why it can only use the tabs you share and the ones it opened, unless you allow more.
- **Malware running under your account**: no protection. It can already read your files, including the key.

All of these count as vulnerabilities: a web page posing as Claude or as the extension; Claude using a tab that wasn't shared with it; a script on a page pressing the extension's buttons for the user; the reading tools returning the content of a field labelled as a password, card number or verification code.
