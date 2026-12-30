<div align="center">
  <img src="extension/images/icon-256.png" width="128" alt="">
  <h1>Safari Bridge</h1>
  <p><b>Let Claude work in your own Safari.</b><br>It uses the Claude you are signed in to and the plan you already have. No API key needed.</p>
  <p>
    <a href="https://github.com/liq-0708/safari-bridge/actions/workflows/check.yml"><img src="https://github.com/liq-0708/safari-bridge/actions/workflows/check.yml/badge.svg?event=push" alt="Automatic checks"></a>
    <img src="https://img.shields.io/badge/macOS-13%2B-1b7561" alt="macOS 13 or later">
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b7561" alt="MIT licence"></a>
  </p>
  <p><a href="README.md">简体中文</a> · English</p>
</div>

![Claude is reading a web page, and the toolbar panel shows that this tab is shared](docs/hero.en.png)

- **It only sees what you share**: by default, Claude can use the tabs you share and the ones it opened itself.
- **Stop it at any time**: while Claude works, the page shows what it is doing, with a Stop button next to it.
- **It leaves passwords alone**: the tools for reading and filling skip fields for passwords, card numbers and verification codes.
- **It runs on your Mac**: there is no server in between and no tracking, and installing downloads nothing.

## How it works

```
Claude Desktop / Claude Code  ⇄  local helper (MCP)  ⇄  Safari extension  ⇄  web page
```

The extension and the helper only talk to each other on this Mac. What Claude reads on a page becomes part of your conversation with it, just as if you had pasted it in.

## Install

You need macOS 13 or later and Apple's Command Line Tools. If they are missing, the script opens the installer for you. You don't need the full Xcode.

1. Download Source code (zip) from the [latest release](https://github.com/liq-0708/safari-bridge/releases/latest), or click Code → Download ZIP on this page, and unpack it. Open Terminal, type `bash ` (with a space after it), drag `install.sh` into the window and press Return.
2. Safari → Settings → Advanced: turn on “Show features for web developers”. Then go to Settings → Developer and tick “Allow unsigned extensions”.
3. Safari → Settings → Extensions: tick **Safari Bridge** and allow it on websites.
4. Quit Claude with ⌘Q and open it again. In Claude Code, start a new session.

Then tell Claude: “Open example.com in Safari and tell me what it says.”

The interface comes in English and Chinese and follows your system language. To update, download the new version, run `install.sh` again, then restart Safari and Claude.

### Tick it only once

Without a certificate, Safari forgets “Allow unsigned extensions” every time it quits, and you have to tick it again. A development certificate from a free Apple ID should save you that:

1. Install Xcode from the App Store, open it, go to Settings → Accounts and sign in with your Apple ID.
2. Select the account → Manage Certificates → **+** at the bottom left → **Apple Development**.
3. Run `install.sh` again. It finds the certificate and signs with it. You can delete Xcode afterwards.

This follows from Apple's documentation, which says that Safari ignores extensions that aren't signed with a development certificate. It doesn't mention free accounts specifically.

## Use

Click the Safari Bridge icon in the toolbar. If the moon under the bridge is lit, you are connected:

![The toolbar panel: connected, not connected, and in dark mode](docs/panel.en.png)

- **Share this tab with Claude**: by default, Claude only sees the tabs you share and the ones it opened itself.
- **Allow all tabs**: convenient, but Claude can then see everything you have open.
- **Pause**: Claude stops right away. While it works, there is also a Stop button at the bottom of the page.

What Claude can do: open and close tabs, go to addresses, read the structure and text of a page, search it, take screenshots, click, type, fill in forms, press keys, scroll, wait, and run JavaScript.

## Safety

- The tools for reading and filling skip fields for passwords, card numbers and verification codes. Please fill those in yourself. They are recognised by how the page labels them, so an unlabelled card field goes unnoticed. The tool that runs JavaScript is not bound by this rule.
- Web pages can hide instructions meant for an AI. Claude is told not to follow them, but no protection is perfect. It is best not to share tabs such as your online banking.
- The local helper only listens on 127.0.0.1, and every message is signed with a key made on this Mac, so web pages can't pose as Claude.

## What it can't do

- Clicks come from a script, not from a real mouse. A few sites refuse them. Choosing files and some pop-ups are also up to you.
- To take a screenshot, the tab has to come to the front for a moment, and the window can't be minimised.
- When a page shows an alert, you have to close it.
- Claude on the web and cloud sessions can't reach your Mac. Only Claude Desktop and Claude Code on the Mac can use it.
- It serves one Safari profile at a time. You can switch in the panel.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| Safari Bridge is not in the list of extensions | Tick “Allow unsigned extensions” again. If it still isn't there, open Safari Bridge in Applications once |
| The panel says “Not connected to Claude” | Quit Claude completely, open it again and wait a few seconds |
| The panel says the pairing doesn't match | Run `install.sh` again, then restart Claude and Safari |
| Claude says it isn't allowed on this website | Click the Safari Bridge icon on that page and choose “Always Allow” |
| The port is taken | `PORT=41999 bash install.sh` |

To uninstall, do the same as for installing: type `bash ` in Terminal, drag `uninstall.sh` into the window and press Return.

## Development

Questions and improvements are welcome. Please read [CONTRIBUTING.en.md](CONTRIBUTING.en.md) first, and report security problems privately as described in [SECURITY.en.md](SECURITY.en.md).

Every commit is tested end to end in Chromium, and compiled and installed on macOS 15. There is no automatic test in Safari itself yet. The pictures on this page were also made with Chromium, so Safari may look slightly different.

## Licence

[MIT](LICENSE): use, change and share it freely, as long as you keep the copyright notice.
