// The end-to-end test in real Safari. Needs a Mac with Safari 18.4 or later:
//   sudo safaridriver --enable       once, allows automation
//   node tests/safari.js
// safaridriver opens a window of its own and loads the extension into it. Your own tabs stay out of it.
const { spawn } = require("child_process");
const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const { sleep, Client, pair, serve, runner, textsIn, freePort, refIn, stopButtonSpot } = require("./common.js");

const IDLE_SECONDS = Number(process.env.IDLE_SECONDS ?? 100);

(async () => {
  const { work, port, config, extension } = await pair();
  const { site, home } = await serve();
  const driverPort = await freePort();
  const driver = spawn("/usr/bin/safaridriver", ["--port", String(driverPort)], { stdio: ["ignore", "inherit", "inherit"] });
  const call = async (method, where, body) => {
    const response = await fetch(`http://localhost:${driverPort}${where}`, {
      method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(40000),
    });
    const { value } = await response.json();
    if (value?.error) throw new Error(`${method} ${where.replace(/[0-9A-F-]{36}/i, "…")}: ${value.error}: ${value.message}`);
    return value;
  };

  let session, claude;
  const { test, report } = runner();
  try {
    for (let i = 0; i < 50; i++) { try { await call("GET", "/status"); break; } catch { await sleep(200); } }
    const { sessionId, capabilities } = await call("POST", "/session", { capabilities: { alwaysMatch: { browserName: "safari" } } });
    session = `/session/${sessionId}`;
    console.log(`Safari ${capabilities.browserVersion} on ${capabilities.platformName} ${capabilities["safari:platformVersion"] ?? ""}`);
    const js = (script, ...args) => call("POST", `${session}/execute/sync`, { script: typeof script === "function" ? `return (${script}).apply(null, arguments)` : script, args });
    /** Points safaridriver at the tab whose address contains `part`. */
    const look = async (part) => {
      for (const handle of await call("GET", `${session}/window/handles`)) {
        await call("POST", `${session}/window`, { handle });
        if ((await call("GET", `${session}/url`)).includes(part)) return handle;
      }
      return null;
    };
    const mouse = (x, y) => call("POST", `${session}/actions`, { actions: [{ type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions: [
      { type: "pointerMove", duration: 0, x: Math.round(x), y: Math.round(y) }, { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }] }] });

    claude = new Client(config);
    await claude.start();
    let id;
    const outline = (args = {}) => claude.ok("read_page", { tab_id: id, ...args });
    const logOf = () => js("return document.getElementById('log').textContent");

    await test("Safari loads the extension, and it connects", async () => {
      console.log("      extension id:", await call("POST", `${session}/webextension`, { type: "path", path: extension }));
      const text = await claude.ok("tabs_list");
      assert.match(text, /You have no tabs yet/);
      assert.match(text, /1 more tab/);
      const language = ["en", "zh"].find((each) => text.includes(`“${textsIn(each)("share")}”`));
      console.log("      its language:", language);
      assert(language, `no name for the button in: ${text}`);
    });

    await test("tab_open waits for the page and returns an id", async () => {
      const text = await claude.ok("tab_open", { url: `${home}/main.html` });
      assert.match(text, /测试商店/);
      id = Number(text.match(/Tab (\d+)/)[1]);
      assert(await look("main.html"), "safaridriver can't see the new tab");
    });

    await test("read_page: outline, refs, no secrets, nothing hidden, no duplicates", async () => {
      const text = await outline();
      for (const p of [/heading 1: 欢迎来到 测试商店/, /text: 这是一段普通文字。/, /button "加入购物车" \[/, /button "不能点" \[.*disabled/, /clickable "假按钮"/, /textbox "姓名"/,
        /textbox "邮箱".*old@example\.com/, /combobox "城市".*options: 请选择 \| 上海 \| 北京/, /button "影子按钮"/, /Inside an iframe: .*frame\.html\n/, /Inside an iframe: .*127\.0\.0\.1.*cross/]) assert.match(text, p);
      assert(!/hunter2|4111|隐藏的秘密文字/.test(text), "leaked something");
      assert.equal(text.split("加入购物车").length, 2);
      assert.match(await claude.ok("get_page_text", { tab_id: id }), /这是一段普通文字/);
    });

    await test("click by ref, on fake buttons, in shadow DOM and in both kinds of iframe", async () => {
      const text = await outline();
      for (const p of [/加入购物车/, /假按钮/, /影子按钮/]) await claude.ok("click", { tab_id: id, ref: refIn(text, p) });
      assert.match(await logOf(), /clicked false\nfake\nshadow/);
      for (const part of ["Inside an iframe: http://localhost", "Inside an iframe: http://127"]) await claude.ok("click", { tab_id: id, ref: refIn(text.slice(text.indexOf(part)), /框架按钮/) });
      assert.equal((await claude.ok("get_page_text", { tab_id: id })).includes("加入购物车"), true);
      assert.equal((await outline()).split("框架已点").length, 3);
      await claude.fails("click", { tab_id: id, ref: refIn(text, /不能点/) }, /disabled/);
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
      const got = await js("return Object.fromEntries(new FormData(f))");
      assert.deepEqual({ ...got, note: got.note.replace(/\r/g, "") }, { name: "小明同学", mail: "new@example.com", pw: "hunter2", card: "4111", city: "bj", agree: "on", size: "l", day: "2026-12-29", n: "3", note: "第一行\n第二行" });
      await claude.ok("type_text", { tab_id: id, ref: ref(/写点什么/), text: "你好" });
      await claude.ok("type_text", { tab_id: id, ref: ref(/写点什么/), text: "，世界" });
      assert.equal(await js("return ed.innerText"), "你好，世界");
    });

    await test("passwords and card numbers are off limits", async () => {
      const text = await outline();
      for (const p of [/"密码"/, /"卡号"/]) {
        await claude.fails("type_text", { tab_id: id, ref: refIn(text, p), text: "x" }, /Ask the user/);
        await claude.fails("fill", { tab_id: id, fields: [{ ref: refIn(text, p), value: "x" }] }, /Ask the user/);
      }
      assert.equal(await js("return f.pw.value"), "hunter2");
    });

    await test("keys: Enter submits through the button, cmd+a and Backspace edit", async () => {
      const text = await outline();
      await claude.ok("type_text", { tab_id: id, ref: refIn(text, /"姓名"/), text: "回车", clear: true, submit: true });
      assert.match(await logOf(), /submit name=/);
      await claude.ok("press_key", { tab_id: id, key: "a", modifiers: ["cmd"], ref: refIn(text, /"姓名"/) });
      await claude.ok("press_key", { tab_id: id, key: "Backspace" });
      assert.equal(await js("return f.name.value ?? f.elements.name.value"), "");
    });

    await test("find, scroll", async () => {
      assert.match(await claude.ok("find", { tab_id: id, query: "提交" }), /^- button "提交订单"/m);
      assert.match(await claude.ok("scroll", { tab_id: id, direction: "bottom" }), /at the end/);
      assert(await js("return scrollY") > 1000);
      await claude.ok("scroll", { tab_id: id, direction: "top" });
      assert.equal(await js("return scrollY"), 0);
    });

    await test("screenshot has page-sized pixels and click by position hits", async () => {
      const shot = await claude.raw("screenshot", { tab_id: id });
      assert(!shot.isError, shot.content[0].text);
      const [, width, height] = shot.content[1].text.match(/^(\d+)×(\d+)\./).map(Number);
      const view = await js("return [innerWidth, innerHeight]");
      const shrink = Math.min(1, 1400 / Math.max(...view));
      assert.deepEqual([width, height], view.map((side) => Math.round(side * shrink)));
      const jpeg = Buffer.from(shot.content[0].data, "base64");
      console.log(`      ${width}×${height}, ${jpeg.length} bytes`);
      if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, jpeg);
      assert(jpeg.length > 8000, "the picture looks empty");
      const [x, y] = await js("const b = document.getElementById('b1').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]");
      const before = (await logOf()).split("clicked").length;
      await claude.ok("click", { tab_id: id, x: x * shrink, y: y * shrink });
      assert.equal((await logOf()).split("clicked").length, before + 1);
    });

    await test("a covered element is reported; wait_for", async () => {
      const text = await outline();
      await claude.ok("click", { tab_id: id, ref: refIn(text, /打开遮罩/) });
      assert.match(await claude.ok("click", { tab_id: id, ref: refIn(text, /加入购物车/) }), /Another element covers it.*遮罩层/);
      await js("document.querySelector('.cover').style.display = 'none'");
      await claude.ok("click", { tab_id: id, ref: refIn(await outline(), /稍后出现/) });
      assert.match(await claude.ok("wait_for", { tab_id: id, text: "迟到的文字" }), /is there/);
    });

    await test("target=_blank opens a tab Claude owns", async () => {
      const said = await claude.ok("click", { tab_id: id, ref: refIn(await outline(), /新标签页打开/) });
      const fresh = Number(said.match(/new tab\. Tab (\d+)/)[1]);
      assert.match(await claude.ok("read_page", { tab_id: fresh }), /第二页/);
      await claude.ok("tab_close", { tab_id: fresh });
      assert(await look("main.html"));
    });

    await test("run_javascript: values, promises, errors", async () => {
      assert.match(await claude.ok("run_javascript", { tab_id: id, code: "return document.title" }), /测试商店$/);
      assert.match(await claude.ok("run_javascript", { tab_id: id, code: "await new Promise(r=>setTimeout(r,400)); return {a:[1,2]}" }), /"a"/);
      await claude.fails("run_javascript", { tab_id: id, code: "throw new TypeError('坏')" }, /TypeError: 坏/);
    });

    await test("a strict site: no extra scripts, but reading and the Stop button work", async () => {
      const strict = Number((await claude.ok("tab_open", { url: `${home}/csp.html` })).match(/Tab (\d+)/)[1]);
      assert(await look("csp.html"));
      await claude.fails("run_javascript", { tab_id: strict, code: "return 1" }, /security policy/);
      assert.match(await claude.ok("read_page", { tab_id: strict }), /严格页面/);
      assert(await js(stopButtonSpot), "no Stop button");
      await claude.ok("tab_close", { tab_id: strict });
      assert(await look("main.html"));
    });

    await test("navigation: link, back, stale refs, reload", async () => {
      const text = await outline();
      assert.match(await claude.ok("click", { tab_id: id, ref: refIn(text, /"第二页"/) }), /The page changed\. .*第二页/);
      await claude.fails("click", { tab_id: id, ref: refIn(text, /加入购物车/) }, /earlier version/);
      assert.match(await claude.ok("navigate", { tab_id: id, to: "back" }), /测试商店/);
      assert.match(await claude.ok("navigate", { tab_id: id, to: "reload" }), /测试商店/);
    });

    await test(`still there after ${IDLE_SECONDS} idle seconds`, async () => {
      await sleep(IDLE_SECONDS * 1000);
      const start = Date.now();
      assert.match(await claude.ok("tabs_list"), /测试商店/);
      console.log(`      answered after ${Date.now() - start} ms`);
    });

    await test("a sleeping extension is woken, and the page that did it closes", async () => {
      claude.child.kill();
      await sleep(30000);                 // long enough for the extension to give up
      const asked = path.join(work, "asked");
      Client.wake = path.join(work, "wake.sh");
      fs.writeFileSync(Client.wake, `#!/bin/sh\necho "$1" > "${asked}"\n`, { mode: 0o755 });
      claude = new Client(config); await claude.start();
      const start = Date.now();
      const answer = claude.ok("tabs_list");
      for (let i = 0; i < 60 && !fs.existsSync(asked); i++) await sleep(100);
      if (!fs.existsSync(asked)) console.log("      it came back by itself");
      else {
        assert.equal(fs.readFileSync(asked, "utf8").trim(), `http://127.0.0.1:${port}/wake`);
        const { handle } = await call("POST", `${session}/window/new`, { type: "tab" });
        await call("POST", `${session}/window`, { handle });
        await call("POST", `${session}/url`, { url: `http://127.0.0.1:${port}/wake` }).catch(() => {});
      }
      assert.match(await answer, /测试商店/);
      console.log(`      answered after ${Date.now() - start} ms`);
      let left = true;
      for (let i = 0; i < 30 && left; i++) { await sleep(200); left = await look("/wake"); }
      assert(!left, "the wake page stayed open");
      assert(await look("main.html"));
    });

    await test("the Stop button on the page works for the user", async () => {
      await outline();
      await sleep(400);
      const spot = await js(stopButtonSpot);
      assert(spot, "no Stop button on the page");
      await mouse(spot.x, spot.y);
      await sleep(400);
      await claude.fails("read_page", { tab_id: id }, /pressed Stop/);
    });
  } finally {
    if (claude?.stderr) console.log("server said:", claude.stderr);
    if (session) await call("DELETE", session).catch((error) => console.log(String(error)));
    driver.kill(); site.close(); claude?.child.kill();
    fs.rmSync(work, { recursive: true, force: true });
    report();
    process.exit(process.exitCode ?? 0);
  }
})().catch((error) => { console.error(error); process.exit(1); });
