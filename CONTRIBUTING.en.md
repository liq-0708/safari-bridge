# Contributing

[简体中文](CONTRIBUTING.md) · English

Issues and pull requests are welcome in English or Chinese.

## Where things are

| Place | What it is |
| --- | --- |
| `extension/` | The Safari extension: `background.js` carries out commands, `content.js` reads and changes pages, `popup.*` is the toolbar panel |
| `server/server.py` | The local helper: it speaks MCP to Claude and serves the extension on 127.0.0.1. Python 3.9 standard library only |
| `macos/` | The app that carries the extension, and small tools used while installing |
| `design/` | The SVG originals of the icon and drawings, and the scripts that turn them into pictures |
| `tests/` | The tests |

## After a change

```bash
npm install --no-save playwright && npx playwright install chromium
bash tests/run.sh          # the whole chain, in Chromium
```

- On a Mac: install with `bash install.sh`, then check the result with `bash tests/mac.sh`.
- In real Safari (18.4 or later): run `sudo safaridriver --enable` once, then `node tests/safari.js`. It opens a Safari window of its own and leaves your tabs alone.
- On Linux: with `webkit2gtk-driver` and `xvfb` installed, `xvfb-run -a node tests/webkit.js` runs the page script in the WebKit engine.
- After changing a drawing in `design/`: `node design/render.js`. After changing how the panel or the label on the page looks: `node design/screenshots.js`, which updates the README pictures.

In a pull request, please say which versions of macOS and Safari you tried it with.

## Translations

The texts are in these places. To add a language, copy an existing one:

- The extension: `extension/_locales/<language>/messages.json`
- The app window: `macos/<language>.lproj/Localizable.strings`
- The install and uninstall scripts: the texts are in the scripts, and `macos/language.sh` picks the language

`node tests/texts.js` finds missing texts. When you change a text in the interface, please change both the Chinese and the English one. The documents also come in two versions, `*.md` and `*.en.md`.

## Ground rules

- No third-party dependencies, and no downloads while installing.
- Anything that gives Claude more access has to be visible to the user, easy to switch off, and off by default.
- Reading and filling always skip fields for passwords, card numbers and verification codes.
- Safari doesn't read background scripts as UTF-8. You can still write any character in the source: `macos/finish_extension.py` turns them into `\u` escapes while installing.
