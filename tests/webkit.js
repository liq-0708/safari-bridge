// Runs extension/content.js in WebKit, Safari's engine, on Linux (WebKitGTK through WebDriver).
// Only the page half: the extension API around it is replaced by a stand-in.
//   apt install webkit2gtk-driver xvfb && xvfb-run -a node tests/webkit.js
const { spawn } = require("child_process");
const assert = require("assert/strict");
const fs = require("fs");
const http = require("http");
const path = require("path");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const PORT = 4500 + process.pid % 1000;

const call = (method, url, body) => new Promise((done, fail) => {
  const data = body ? JSON.stringify(body) : "";
  const req = http.request({ host: "127.0.0.1", port: PORT, method, path: url, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) }, timeout: 20000 }, (res) => {
    let text = ""; res.on("data", (c) => { text += c; }).on("end", () => { const { value } = JSON.parse(text); value?.error ? fail(new Error(`${value.error}: ${value.message}`)) : done(value); });
  });
  req.on("error", fail).on("timeout", () => req.destroy(new Error(`${url} timed out`))); req.end(data);
});

(async () => {
  const site = http.createServer((req, res) => fs.readFile(path.join(__dirname, "pages", path.basename(new URL(req.url, "http://x").pathname)), (e, d) => { res.writeHead(e ? 404 : 200, { "Content-Type": "text/html; charset=utf-8" }); res.end(d); })).listen(0);
  await new Promise((done) => site.once("listening", done));
  const home = `http://localhost:${site.address().port}`;
  const driver = spawn("WebKitWebDriver", [`--port=${PORT}`], { stdio: "ignore", env: { ...process.env, WEBKIT_DISABLE_COMPOSITING_MODE: "1", LIBGL_ALWAYS_SOFTWARE: "1" } });
  let session, failed = 0, count = 0;
  const messages = fs.readFileSync(path.join(__dirname, "../extension/_locales/zh/messages.json"), "utf8");
  try {
    for (let i = 0; i < 50; i++) { try { await call("GET", "/status"); break; } catch { await sleep(100); } }
    const { sessionId, capabilities } = await call("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: "/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser", args: ["--automation"] } } } });
    session = `/session/${sessionId}`;
    console.log("engine:", capabilities.browserName, capabilities.browserVersion);
    await call("POST", `${session}/timeouts`, { script: 10000 });
    const js = (script, ...args) => call("POST", `${session}/execute/sync`, { script, args });
    const later = async (script, ...args) => { const r = await call("POST", `${session}/execute/async`, { script, args }); return r; };
    const load = async (page) => {
      await call("POST", `${session}/url`, { url: `${home}/${page}` });
      await js(`window.chrome = { i18n: { getMessage: (key) => (${messages})[key]?.message ?? "" }, runtime: { id: "x", onMessage: { addListener(f) { window.__ask = f; } }, sendMessage(m) { window.__sent = m; } } };\n${fs.readFileSync(path.join(__dirname, "../extension/content.js"), "utf8")}`);
    };
    const act = async (action, args = {}) => { const r = await later(`const done = arguments[2]; window.__ask({ kind: "page", action: arguments[0], args: arguments[1] }, { id: "x" }, done);`, action, args); if (!r.ok) throw new Error(r.error); return r.data; };
    const test = async (name, body) => { count++; try { await body(); console.log("ok   ", name); } catch (e) { failed++; console.log("FAIL ", name, "\n      ", (e.stack || String(e)).split("\n").slice(0, 7).join("\n       ")); } };
    const ref = (text, p) => { const line = text.split("\n").find((l) => p.test(l)); assert(line, `${p} not in\n${text}`); return line.match(/\[([a-z]{4}_\d+)\]/)[1]; };
    await load("main.html");
    let text = (await act("outline")).lines;
    const log = () => js("return document.getElementById('log').textContent");

    await test("outline", async () => {
      for (const p of [/heading 1: 欢迎来到 测试商店/, /text: 这是一段普通文字。/, /button "影子按钮"/, /textbox "姓名"/, /combobox "城市".*上海/, /clickable "假按钮"/, /textbox "写点什么"/]) assert.match(text, p);
      assert(!/hunter2|4111|隐藏的秘密文字/.test(text));
    });
    await test("clicks", async () => {
      for (const p of [/加入购物车/, /假按钮/, /影子按钮/]) await act("click", { ref: ref(text, p) });
      assert.match(await log(), /clicked false\nfake\nshadow/);
      assert.match((await act("click", { ref: ref(text, /新标签页打开/) })).newTab, /second\.html\?new$/);
      assert.equal((await act("click", { ref: ref(text, /脚本链接/) })).newTab, null);
      await act("click", { ref: ref(text, /"同意条款"/) });
      assert.equal(await js("return f.agree.checked"), true);
    });
    await test("text fields", async () => {
      assert.equal((await act("type", { ref: ref(text, /"姓名"/), text: "小明" })).value, "小明");
      assert.equal((await act("type", { ref: ref(text, /"姓名"/), text: "同学" })).value, "小明同学");
      assert.equal((await act("type", { ref: ref(text, /"邮箱"/), text: "a@b.c", clear: true })).value, "a@b.c");
      assert.equal((await act("type", { ref: ref(text, /受控输入/), text: "abc" })).value, "abc");
      assert.match(await log(), /react abc/);
      await assert.rejects(act("type", { ref: ref(text, /"密码"/), text: "x" }), /Ask the user/);
    });
    await test("other form controls", async () => {
      await act("fill", { fields: [{ ref: ref(text, /"城市"/), value: "北京" }, { ref: ref(text, /radio "大"/), value: true }, { ref: ref(text, /"日期"/), value: "2026-12-29" }, { ref: ref(text, /"数量"/), value: 3 }, { ref: ref(text, /"备注"/), value: "第一行\n第二行" }] });
      assert.deepEqual(await js("return [f.city.value, f.size.value, f.day.value, f.n.value, f.note.value]"), ["bj", "l", "2026-12-29", "3", "第一行\n第二行"]);
    });
    await test("rich text", async () => {
      const ed = ref(text, /写点什么/);
      await act("type", { ref: ed, text: "你好" }); await act("type", { ref: ed, text: "，世界" });
      assert.equal(await js("return ed.innerText"), "你好，世界");
      await act("type", { ref: ed, text: "一\n二", clear: true });
      assert.equal((await js("return ed.innerText")).replace(/\n+/g, "\n").trim(), "一\n二");
    });
    await test("keys", async () => {
      await act("type", { ref: ref(text, /"姓名"/), text: "回车", clear: true, submit: true });
      assert.match(await log(), /submit name=/);
      await act("key", { key: "Tab" }); assert.equal(await js("return document.activeElement.id"), "mail");
      await act("key", { key: "a", modifiers: ["cmd"], ref: ref(text, /"姓名"/) }); await act("key", { key: "Backspace" });
      assert.equal(await js("return f.name.value ?? f.elements.name.value"), "");
    });
    await test("scroll, find, text, overlay", async () => {
      assert.match((await act("scroll", { direction: "bottom" })).where, /at the end/);
      await act("scroll", { direction: "top" }); assert.equal(await js("return scrollY"), 0);
      assert.match((await act("find", { query: "提交" }))[0].line, /button "提交订单"/);
      assert.match((await act("text")).text, /测试商店/);
      await act("overlay", { show: true });
      if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, Buffer.from(await call("GET", `${session}/screenshot`), "base64"));
      await act("overlay", { show: false });
    });
  } catch (error) { failed++; console.log("FAIL ", error.stack); } finally {
    if (session) await call("DELETE", session).catch(() => {});
    driver.kill(); site.close();
    console.log(`${count - failed}/${count} passed`); process.exit(failed ? 1 : 0);
  }
})();
