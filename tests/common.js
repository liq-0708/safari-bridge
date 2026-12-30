// What the end-to-end tests share: a Claude to talk through, a paired copy of the extension, and the test site.
const { spawn, execFileSync } = require("child_process");
const assert = require("assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PYTHON = process.env.PYTHON || "python3";
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Plays Claude: starts server/server.py and speaks MCP with it. */
class Client {
  static wake = "/usr/bin/true";      // stands in for `open -a Safari`
  constructor(config) {
    this.child = spawn(PYTHON, [path.join(ROOT, "server/server.py")], { env: { ...process.env, SAFARI_BRIDGE_CONFIG: config, SAFARI_BRIDGE_WAKE: Client.wake } });
    this.next = 1; this.pending = new Map(); this.stderr = "";
    let rest = "";
    this.child.stdout.setEncoding("utf8").on("data", (chunk) => {
      const lines = (rest + chunk).split("\n"); rest = lines.pop();
      for (const line of lines) { const m = JSON.parse(line); this.pending.get(m.id)?.(m); this.pending.delete(m.id); }
    });
    this.child.stderr.setEncoding("utf8").on("data", (chunk) => { this.stderr += chunk; });
  }
  send(method, params) { const id = this.next++; this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); return new Promise((done) => this.pending.set(id, done)); }
  async start() {
    const { result } = await this.send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } });
    this.child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    return result;
  }
  async raw(name, args = {}) { const m = await this.send("tools/call", { name, arguments: args }); assert(m.result, JSON.stringify(m)); return m.result; }
  async ok(name, args) { const r = await this.raw(name, args); assert(!r.isError, `${name}: ${r.content[0].text}`); return r.content.at(-1).text; }
  async fails(name, args, pattern) { const r = await this.raw(name, args); assert(r.isError, `${name} should have failed, said: ${r.content[0]?.text}`); assert.match(r.content[0].text, pattern); return r.content[0].text; }
}

const freePort = () => new Promise((done) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });

/** A copy of the extension with its own port and token, finished the way install.sh does it. */
async function pair() {
  const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "bridge-")));
  const port = await freePort();
  const token = crypto.randomBytes(32).toString("hex");
  const config = path.join(work, "config.json");
  fs.writeFileSync(config, JSON.stringify({ port, token }));
  const extension = path.join(work, "extension");
  fs.cpSync(path.join(ROOT, "extension"), extension, { recursive: true });
  execFileSync(PYTHON, [path.join(ROOT, "macos/finish_extension.py"), extension, config]);
  return { work, port, token, config, extension };
}

/** Serves tests/pages on localhost. */
async function serve() {
  const site = http.createServer((req, res) => {
    const file = path.join(__dirname, "pages", path.basename(new URL(req.url, "http://x").pathname));
    fs.readFile(file, (error, data) => { res.writeHead(error ? 404 : 200, { "Content-Type": "text/html; charset=utf-8" }); res.end(data); });
  }).listen(0);
  await new Promise((done) => site.once("listening", done));
  return { site, home: `http://localhost:${site.address().port}` };
}

/** Counts and prints tests. ONLY=part,part picks some by name. */
function runner() {
  const only = process.env.ONLY?.split(",");
  const tally = { count: 0, failed: 0 };
  tally.test = async (name, body) => {
    if (only && !only.some((part) => name.includes(part))) return;
    tally.count++;
    const start = Date.now();
    try { await body(); console.log("ok   ", name, process.env.TIMES ? `(${Date.now() - start} ms)` : ""); } catch (error) {
      tally.failed++; process.exitCode = 1;
      console.log("FAIL ", name, "\n      ", (error.stack || String(error)).split("\n").slice(0, 9).join("\n       "));
    }
  };
  tally.report = () => console.log(`${tally.count - tally.failed}/${tally.count} passed`);
  return tally;
}

/** The extension's own texts in one language, to compare with what it shows. */
const textsIn = (language) => {
  const messages = JSON.parse(fs.readFileSync(path.join(ROOT, `extension/_locales/${language}/messages.json`), "utf8"));
  return (key) => { assert(messages[key], `no text called ${key}`); return messages[key].message; };
};
const refIn = (text, pattern) => { const line = text.split("\n").find((l) => pattern.test(l)); assert(line, `${pattern} not in:\n${text}`); return line.match(/\[([a-z]{4}_\d+)\]/)[1]; };

// Runs in the page. The label sits in a closed shadow root, so walk right from the middle: its last pixels are the button.
function stopButtonSpot() {
  for (let y = innerHeight - 5; y > innerHeight - 90; y -= 5) {
    let x = innerWidth / 2;
    const host = document.elementFromPoint(x, y);
    if (host?.parentElement !== document.documentElement || host === document.body) continue;
    while (document.elementFromPoint(x + 1, y) === host) x++;
    return { x: x - 30, y: y - 12 };
  }
  return null;
}

module.exports = { ROOT, sleep, freePort, Client, pair, serve, runner, textsIn, refIn, stopButtonSpot };
