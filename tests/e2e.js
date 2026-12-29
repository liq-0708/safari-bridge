// End-to-end test: a real MCP conversation with server/server.py, the real extension in
// Chromium (Playwright can't load extensions into Safari), and the pages in tests/pages.
//   node tests/e2e.js          needs `playwright`; PYTHON=... picks the interpreter
const { chromium } = require("playwright");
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

class Client {
  static wake = "/bin/true";      // stands in for `open -a Safari`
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

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-"));
  const port = await freePort();
  const token = crypto.randomBytes(32).toString("hex");
  const config = path.join(work, "config.json");
  fs.writeFileSync(config, JSON.stringify({ port, token }));
  const extension = path.join(work, "extension");
  fs.cpSync(path.join(ROOT, "extension"), extension, { recursive: true });
  execFileSync(PYTHON, [path.join(ROOT, "macos/finish_extension.py"), extension, config]);      // as install.sh does
  const manifest = JSON.parse(fs.readFileSync(path.join(extension, "manifest.json")));
  manifest.background = { service_worker: "background.js" };       // Chromium's spelling
  fs.writeFileSync(path.join(extension, "manifest.json"), JSON.stringify(manifest));

  const site = http.createServer((req, res) => {
    const file = path.join(__dirname, "pages", path.basename(new URL(req.url, "http://x").pathname));
    fs.readFile(file, (error, data) => { res.writeHead(error ? 404 : 200, { "Content-Type": "text/html; charset=utf-8" }); res.end(data); });
  }).listen(0);
  await new Promise((done) => site.once("listening", done));
  const home = `http://localhost:${site.address().port}`;

  const claude = new Client(config);
  const browser = await chromium.launchPersistentContext(path.join(work, "profile"), {
    channel: "chromium", viewport: { width: 1100, height: 800 }, deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  let count = 0, failed = 0;
  const only = process.env.ONLY?.split(",");
  const test = async (name, body) => {
    if (only && !only.some((part) => name.includes(part))) return;
    count++;
    try { await body(); console.log("ok   ", name); } catch (error) { failed++; process.exitCode = 1; console.log("FAIL ", name, "\n      ", (error.stack || String(error)).split("\n").slice(0, 9).join("\n       ")); }
  };
  // The label sits in a closed shadow root. Walk right from the middle: its last pixels are the button.
  const stopButton = (target) => target.evaluate(() => {
    for (let y = innerHeight - 5; y > innerHeight - 90; y -= 5) {
      let x = innerWidth / 2;
      const host = document.elementFromPoint(x, y);
      if (host?.parentElement !== document.documentElement || host === document.body) continue;
      while (document.elementFromPoint(x + 1, y) === host) x++;
      return { x: x - 30, y: y - 12 };
    }
    return null;
  });
  const refIn = (text, pattern) => { const line = text.split("\n").find((l) => pattern.test(l)); assert(line, `${pattern} not in:\n${text}`); return line.match(/\[([a-z]{4}_\d+)\]/)[1]; };

  try {
    const hello = await claude.start();
    let id, page;
    const outline = (args = {}) => claude.ok("read_page", { tab_id: id, ...args });
    const logOf = () => page.locator("#log").textContent();
    const pageAt = (part) => browser.pages().find((p) => p.url().includes(part));

    await test("handshake and tool list", async () => {
      assert.equal(hello.protocolVersion, "2025-06-18");
      const { result } = await claude.send("tools/list");
      assert.equal(result.tools.length, 15);
      for (const t of result.tools) assert.equal(t.inputSchema.type, "object");
      assert.equal((await claude.send("nope")).error.code, -32601);
    });

    await test("tab_open waits for the page and returns an id", async () => {
      const text = await claude.ok("tab_open", { url: `${home}/main.html` });
      assert.match(text, /测试商店/);
      id = Number(text.match(/Tab (\d+)/)[1]);
      page = pageAt("main.html");
    });
    if (!page) { const t = await claude.ok("tab_open", { url: `${home}/main.html` }); id = Number(t.match(/Tab (\d+)/)[1]); page = pageAt("main.html"); }

    await test("read_page: outline, refs, no secrets, nothing hidden, no duplicates", async () => {
      const text = await outline();
      assert.match(text, /heading 1: 欢迎来到 测试商店/);
      assert.match(text, /text: 这是一段普通文字。/);
      assert.match(text, /button "加入购物车" \[/);
      assert.match(text, /button "不能点" \[.*disabled/);
      assert.match(text, /clickable "假按钮"/);
      assert.match(text, /textbox "姓名"/);
      assert.match(text, /textbox "邮箱".*old@example\.com/);
      assert.match(text, /combobox "城市".*options: 请选择 \| 上海 \| 北京/);
      assert.match(text, /button "影子按钮"/);
      assert.match(text, /Inside an iframe: .*frame\.html\n/);
      assert.match(text, /Inside an iframe: .*127\.0\.0\.1.*cross/);
      assert(!/hunter2|4111/.test(text), "leaked a secret value");
      assert(!text.includes("隐藏的秘密文字"));
      assert.equal(text.split("加入购物车").length, 2);
      assert(!text.includes("正在操作"), "our own overlay showed up");
      const controls = await outline({ filter: "interactive" });
      assert(!controls.includes("普通") && controls.includes("加入购物车"));
      const short = await outline({ max_chars: 1000 });
      assert.match(short, /Cut off here/);
    });

    await test("click by ref, on fake buttons, in shadow DOM and in both kinds of iframe", async () => {
      const text = await outline();
      await claude.ok("click", { tab_id: id, ref: refIn(text, /加入购物车/) });
      await claude.ok("click", { tab_id: id, ref: refIn(text, /假按钮/) });
      await claude.ok("click", { tab_id: id, ref: refIn(text, /影子按钮/) });
      assert.match(await logOf(), /clicked false\nfake\nshadow/);
      for (const part of ["Inside an iframe: http://localhost", "Inside an iframe: http://127"]) {
        await claude.ok("click", { tab_id: id, ref: refIn(text.slice(text.indexOf(part)), /框架按钮/) });
      }
      for (const frame of page.frames().slice(1)) assert.equal(await frame.locator("#o").textContent(), "框架已点");
      await claude.fails("click", { tab_id: id, ref: refIn(text, /不能点/) }, /disabled/);
      await claude.fails("click", { tab_id: id, ref: "zzzz_1" }, /earlier version/);
      await claude.fails("click", { tab_id: id, ref: refIn(text, /combobox "城市"/) }, /Use fill/);
    });

    await test("type and fill: inputs, controlled inputs, selects, toggles, dates, rich text", async () => {
      const text = await outline();
      const ref = (p) => refIn(text, p);
      assert.match(await claude.ok("type_text", { tab_id: id, ref: ref(/"姓名"/), text: "小明" }), /reads: "小明"/);
      assert.match(await claude.ok("type_text", { tab_id: id, ref: ref(/"姓名"/), text: "同学" }), /reads: "小明同学"/);
      await claude.ok("type_text", { tab_id: id, ref: ref(/受控输入/), text: "abc" });
      assert.match(await logOf(), /react abc/);
      await claude.ok("fill", { tab_id: id, fields: [
        { ref: ref(/"邮箱"/), value: "new@example.com" }, { ref: ref(/"城市"/), value: "北京" }, { ref: ref(/同意条款/), value: true },
        { ref: ref(/radio "大"/), value: true }, { ref: ref(/"日期"/), value: "2026-12-29" }, { ref: ref(/"数量"/), value: 3 }, { ref: ref(/"备注"/), value: "第一行\n第二行" }] });
      const got = await page.evaluate(() => Object.fromEntries(new FormData(f)));
      assert.deepEqual({ ...got, note: got.note.replace(/\r/g, "") }, { name: "小明同学", mail: "new@example.com", pw: "hunter2", card: "4111", city: "bj", agree: "on", size: "l", day: "2026-12-29", n: "3", note: "第一行\n第二行" });
      await claude.ok("type_text", { tab_id: id, ref: ref(/写点什么/), text: "你好" });
      await claude.ok("type_text", { tab_id: id, ref: ref(/写点什么/), text: "，世界" });
      assert.equal(await page.locator("#ed").innerText(), "你好，世界");
      await claude.ok("type_text", { tab_id: id, ref: ref(/写点什么/), text: "重写", clear: true });
      assert.equal(await page.locator("#ed").innerText(), "重写");
      await claude.fails("fill", { tab_id: id, fields: [{ ref: ref(/"城市"/), value: "火星" }] }, /No option/);
      await claude.fails("fill", { tab_id: id, fields: [{ ref: ref(/"日期"/), value: "明天" }] }, /not a valid date/);
    });

    await test("passwords and card numbers are off limits", async () => {
      const text = await outline();
      for (const pattern of [/"密码"/, /"卡号"/]) {
        await claude.fails("type_text", { tab_id: id, ref: refIn(text, pattern), text: "x" }, /Ask the user/);
        await claude.fails("fill", { tab_id: id, fields: [{ ref: refIn(text, pattern), value: "x" }] }, /Ask the user/);
      }
      await page.locator("[name=pw]").focus();
      await claude.fails("press_key", { tab_id: id, key: "a" }, /Ask the user/);
      await claude.fails("type_text", { tab_id: id, text: "a" }, /Ask the user/);
      assert.equal(await page.locator("[name=pw]").inputValue(), "hunter2");
    });

    await test("keys: Enter submits through the button, Tab moves, cmd+a and Backspace edit", async () => {
      const text = await outline();
      await claude.ok("type_text", { tab_id: id, ref: refIn(text, /"姓名"/), text: "回车", clear: true, submit: true });
      assert.match(await logOf(), /submit name=/);
      await claude.ok("press_key", { tab_id: id, key: "Tab" });
      assert.equal(await page.evaluate(() => document.activeElement.id), "mail");
      await claude.ok("press_key", { tab_id: id, key: "a", modifiers: ["cmd"], ref: refIn(text, /"姓名"/) });
      await claude.ok("press_key", { tab_id: id, key: "Backspace" });
      assert.equal(await page.locator("[name=name]").inputValue(), "");
    });

    await test("find", async () => {
      const text = await claude.ok("find", { tab_id: id, query: "提交" });
      assert.match(text, /^- button "提交订单"/m);
      assert.match(await claude.ok("find", { tab_id: id, query: "绝对没有" }), /Nothing on the page/);
      assert(!(await claude.ok("find", { tab_id: id, query: "密码" })).includes("hunter2"));
    });

    await test("scroll the page and a pane", async () => {
      assert.match(await claude.ok("scroll", { tab_id: id, direction: "bottom" }), /at the end/);
      assert(await page.evaluate(() => scrollY) > 1000);
      await claude.ok("scroll", { tab_id: id, direction: "top" });
      assert.equal(await page.evaluate(() => scrollY), 0);
      const ref = refIn(await claude.ok("find", { tab_id: id, query: "面板内容" }), /面板内容/);
      await claude.ok("scroll", { tab_id: id, direction: "down", ref });
      assert(await page.evaluate(() => pane.scrollTop) > 50);
    });

    await test("screenshot has page-sized pixels and click by position hits", async () => {
      await claude.ok("scroll", { tab_id: id, direction: "top" });
      const shot = await claude.raw("screenshot", { tab_id: id });
      assert(!shot.isError, shot.content[0].text);
      const jpeg = Buffer.from(shot.content[0].data, "base64");
      if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, jpeg);
      assert.match(shot.content[1].text, /^1100×800\./);
      const box = await page.locator("#b1").boundingBox();
      const before = (await logOf()).split("clicked").length;
      await claude.ok("click", { tab_id: id, x: box.x + box.width / 2, y: box.y + box.height / 2 });
      assert.equal((await logOf()).split("clicked").length, before + 1);
    });

    await test("screenshot of a background tab puts the user's tab back", async () => {
      const mine = await browser.newPage(); await mine.goto(`${home}/second.html?mine`); await mine.bringToFront();
      const shot = await claude.raw("screenshot", { tab_id: id });
      assert(!shot.isError, shot.content[0].text);
      assert.match(await claude.ok("tabs_list"), /1 more tab|2 more tab/);
      assert(!(await claude.ok("tabs_list")).includes("mine"), "listed an unshared tab");
      await mine.close();
    });

    await test("a covered element is reported", async () => {
      const text = await outline();
      await claude.ok("click", { tab_id: id, ref: refIn(text, /打开遮罩/) });
      assert.match(await claude.ok("click", { tab_id: id, ref: refIn(text, /加入购物车/) }), /Another element covers it.*遮罩层/);
      await page.evaluate(() => { document.querySelector(".cover").style.display = "none"; });
    });

    await test("wait_for", async () => {
      await claude.ok("click", { tab_id: id, ref: refIn(await outline(), /稍后出现/) });
      assert.match(await claude.ok("wait_for", { tab_id: id, text: "迟到的文字" }), /is there/);
      assert.match(await claude.ok("wait_for", { tab_id: id, text: "不会来", seconds: 1 }), /Gave up/);
    });

    await test("target=_blank opens a tab Claude owns; page-handled links don't", async () => {
      const text = await outline();
      const said = await claude.ok("click", { tab_id: id, ref: refIn(text, /新标签页打开/) });
      const fresh = Number(said.match(/new tab\. Tab (\d+)/)[1]);
      assert.match(await claude.ok("read_page", { tab_id: fresh }), /第二页/);
      await claude.ok("tab_close", { tab_id: fresh });
      await page.bringToFront();
      const tabs = browser.pages().length;
      await claude.ok("click", { tab_id: id, ref: refIn(text, /脚本链接/) });
      assert.equal(browser.pages().length, tabs);
      const popup = browser.waitForEvent("page", { timeout: 3000 }).catch(() => null);
      await claude.ok("click", { tab_id: id, ref: refIn(text, /脚本开窗/) });
      const opened = await popup;
      if (opened) { assert(!(await claude.ok("tabs_list")).includes("?popup")); await opened.close(); }
    });

    await test("run_javascript: values, promises, errors, strict sites", async () => {
      assert.match(await claude.ok("run_javascript", { tab_id: id, code: "return document.title" }), /测试商店$/);
      assert.match(await claude.ok("run_javascript", { tab_id: id, code: "await new Promise(r=>setTimeout(r,400)); return {a:[1,2]}" }), /"a"/);
      await claude.fails("run_javascript", { tab_id: id, code: "throw new TypeError('坏')" }, /TypeError: 坏/);
      await claude.fails("run_javascript", { tab_id: id, code: "return (" }, /SyntaxError/);
      const said = await claude.ok("tab_open", { url: `${home}/csp.html` });
      const strict = Number(said.match(/Tab (\d+)/)[1]);
      await claude.fails("run_javascript", { tab_id: strict, code: "return 1" }, /security policy/);
      assert.match(await claude.ok("read_page", { tab_id: strict }), /严格页面/);
      assert(await stopButton(pageAt("csp.html")), "the page's style policy broke the Stop button");
      await claude.ok("tab_close", { tab_id: strict });
    });

    await test("navigation: link, back, stale refs, bad addresses", async () => {
      const text = await outline();
      const said = await claude.ok("click", { tab_id: id, ref: refIn(text, /"第二页"/) });
      assert.match(said, /The page changed\. .*第二页/);
      await claude.fails("click", { tab_id: id, ref: refIn(text, /加入购物车/) }, /earlier version/);
      assert.match(await claude.ok("navigate", { tab_id: id, to: "back" }), /测试商店/);
      assert.match(await claude.ok("navigate", { tab_id: id, to: "reload" }), /测试商店/);
      for (const to of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x"]) await claude.fails("navigate", { tab_id: id, to }, /Only http/);
    });

    await test("a page dialog gives a clear error instead of hanging for ever", async () => {
      let dialog; page.once("dialog", (d) => { dialog = d; });
      await claude.raw("click", { tab_id: id, ref: refIn(await outline(), /弹对话框/) });
      await sleep(200);
      assert(dialog, "no dialog");
      await claude.fails("read_page", { tab_id: id }, /dialog|did not respond/);
      await dialog.dismiss();
      await outline();
    });

    await test("the user's tabs need sharing; the panel shares, stops and resumes", async () => {
      const mine = await browser.newPage(); await mine.goto(`${home}/second.html?mine`);
      const worker = browser.serviceWorkers()[0];
      const mineId = await worker.evaluate(async () => (await chrome.tabs.query({})).find((t) => t.url.includes("?mine")).id);
      await claude.fails("read_page", { tab_id: mineId }, /not shared.*“把当前标签页交给 Claude”/);
      const panel = await browser.newPage(); await panel.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
      await panel.waitForFunction(() => document.getElementById("state").textContent === "已连接到 Claude");
      const change = (c) => panel.evaluate((c) => chrome.runtime.sendMessage({ kind: "panel", change: c }), c);
      await change({ share: mineId });
      assert.match(await claude.ok("read_page", { tab_id: mineId }), /第二页/);
      await claude.fails("tab_close", { tab_id: mineId }, /user's own tab/);
      await change({ unshare: mineId });
      await claude.fails("read_page", { tab_id: mineId }, /not shared/);
      await panel.click("#pause");
      await claude.fails("read_page", { tab_id: id }, /pressed Stop/);
      await panel.click("#pause");
      await outline();
      await change({ allTabs: true });
      assert.match(await claude.ok("tabs_list"), /mine/);
      await change({ allTabs: false });
      await panel.close(); await mine.close(); await page.bringToFront();
    });

    await test("the Stop button on the page works for the user, not for scripts", async () => {
      await outline();
      await page.waitForTimeout(100);
      const spot = await stopButton(page);
      assert(spot, "no Stop button on the page");
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
      await page.mouse.click(spot.x, spot.y);
      await sleep(200);
      await claude.fails("read_page", { tab_id: id }, /pressed Stop/);
      const worker = browser.serviceWorkers()[0];
      await worker.evaluate(() => setPaused(false));
      await outline();
    });

    await test("a second Claude shares the bridge and takes over when the first quits", async () => {
      const second = new Client(config); await second.start();
      assert.match(await second.ok("tabs_list"), /测试商店/);
      const both = await Promise.all([claude.ok("get_page_text", { tab_id: id }), second.ok("get_page_text", { tab_id: id })]);
      assert.equal(both[0], both[1]);
      claude.child.stdin.end();
      await new Promise((done) => claude.child.once("exit", done));
      assert.match(await second.ok("tabs_list"), /测试商店/);
      assert.equal(second.stderr, "");
      second.child.stdin.end();
      await new Promise((done) => second.child.once("exit", done));
    });

    await test("a sleeping extension is woken, and the page that did it closes", async () => {
      claude.child.kill();
      const asleep = () => browser.serviceWorkers()[0]?.evaluate(() => !polling) ?? true;
      for (let i = 0; i < 100 && !await asleep(); i++) await sleep(250);
      assert(await asleep(), "the extension never gave up polling");
      const asked = path.join(work, "asked");
      Client.wake = path.join(work, "wake.sh");
      fs.writeFileSync(Client.wake, `#!/bin/sh\necho "$1" > "${asked}"\n`, { mode: 0o755 });
      const again = new Client(config); await again.start();
      const answer = again.ok("tabs_list");
      for (let i = 0; i < 60 && !fs.existsSync(asked); i++) await sleep(100);
      const url = fs.readFileSync(asked, "utf8").trim();
      assert.equal(url, `http://127.0.0.1:${port}/wake`);
      const nudge = await browser.newPage(); await nudge.goto(url).catch(() => {});
      assert.match(await answer, /测试商店/);
      for (let i = 0; i < 30 && !nudge.isClosed(); i++) await sleep(100);
      assert(nudge.isClosed(), "the wake page stayed open");
      again.child.stdin.end();
    });

    await test("strangers get nothing from the port", async () => {
      const third = new Client(config); await third.start(); await third.ok("tabs_list");
      const request = (method, url, headers, body) => new Promise((done, fail) => { const r = http.request({ host: "127.0.0.1", port, method, path: url, headers }, (res) => { let t = ""; res.on("data", (c) => { t += c; }).on("end", () => done({ status: res.statusCode, text: t, headers: res.headers })); }); r.on("error", fail); r.end(body); });
      const seal = (key, role, payload) => { const nonce = "n1", body = JSON.stringify(payload); return JSON.stringify({ nonce, body, mac: crypto.createHmac("sha256", key).update(`${role}\n${nonce}\n${body}`).digest("hex") }); };
      const now = Date.now() / 1000;
      const call = { ts: now, tool: "tabs_list", args: {}, timeout: 5 };
      assert.equal((await request("POST", "/call", {}, seal(token, "cli", call))).status, 200);
      assert.equal((await request("POST", "/call", {}, seal("wrong", "cli", call))).status, 403);
      assert.equal((await request("POST", "/call", {}, seal(token, "ext", call))).status, 403);
      assert.equal((await request("POST", "/call", {}, seal(token, "cli", { ...call, ts: now - 600 }))).status, 403);
      assert.equal((await request("POST", "/call", { Origin: "https://evil.example" }, seal(token, "cli", call))).status, 403);
      assert.equal((await request("POST", "/call", { Host: "evil.example" }, seal(token, "cli", call))).status, 403);
      assert.equal((await request("GET", "/wake-status", { Host: `evil.example:${port}` })).status, 403);
      assert.equal((await request("POST", "/call", {}, "garbage")).status, 403);
      const reply = await page.evaluate(async (p) => { try { const r = await fetch(`http://127.0.0.1:${p}/wake-status`); return await r.text(); } catch (e) { return "blocked"; } }, port);
      assert.equal(reply, "blocked");
      third.child.stdin.end();
    });
  } finally {
    await browser.close(); site.close(); claude.child.kill();
    fs.rmSync(work, { recursive: true, force: true });
    console.log(`${count - failed}/${count} passed`);
    process.exit(process.exitCode ?? 0);
  }
})().catch((error) => { console.error(error); process.exit(1); });
