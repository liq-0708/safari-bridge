// Makes the pictures in docs/ from the real panel and the real page script, in Chromium.
//   node design/screenshots.js
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const file = (name) => "file://" + path.join(root, name);
const icon = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#3558c9"/><path d="M4 11 8 4l4 7z" fill="#fff"/></svg>');
const LANGUAGES = [
  { locale: "zh", demo: "demo.html", ending: "", title: "周末去杭州的三天行程安排 — 旅行笔记" },
  { locale: "en", demo: "demo.en.html", ending: ".en", title: "Three days in Lisbon — Travel Notes" },
];

async function draw(browser, { locale, demo, ending, title }) {
  const messages = JSON.parse(fs.readFileSync(path.join(root, `extension/_locales/${locale}/messages.json`), "utf8"));
  const tab = { id: 1, title, url: "https://notes.example.com/", favIconUrl: icon };
  const open = async (options, status) => {
    const page = await browser.newPage({ deviceScaleFactor: 2, reducedMotion: "reduce", ...options });
    // Stand-in for the parts of the extension API these two files use.
    await page.addInitScript(([status, tab, messages]) => {
      window.chrome = {
        i18n: { getMessage: (key) => messages[key].message },
        runtime: { id: "x", onMessage: { addListener(f) { window.ask = f; } }, sendMessage: async () => status },
        tabs: { query: async () => [tab] }, permissions: { contains: async () => true },
      };
    }, [status, tab, messages]);
    return page;
  };
  const url = (png) => `data:image/png;base64,${png.toString("base64")}`;

  const panel = async (colorScheme, link, shared = []) => {
    const page = await open({ viewport: { width: 320, height: 100 }, colorScheme }, { link, paused: false, allTabs: false, tabs: { shared, opened: [] } });
    await page.goto(file("extension/popup.html"));
    await page.waitForTimeout(700);
    return url(await page.screenshot({ fullPage: true }));
  };
  const page = await open({ viewport: { width: 1040, height: 610 } });
  await page.goto(file(`design/${demo}`));
  await page.addScriptTag({ path: path.join(root, "extension/content.js") });
  await page.evaluate((says) => new Promise((done) => window.ask({ kind: "page", action: "overlay", args: { show: true, says } }, { id: "x" }, done)), messages.doing_read.message);
  await page.waitForTimeout(400);
  const site = url(await page.screenshot());

  const compose = async (name, width, height, html) => {
    const sheet = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
    await sheet.setContent(`<style>
      * { box-sizing: border-box; margin: 0 } img { display: block }
      body { width: ${width}px; height: ${height}px; background: linear-gradient(#0f3533, #1f6f62); font: 13px system-ui, sans-serif }
      .window { position: absolute; border-radius: 12px; overflow: hidden; background: #fff; box-shadow: 0 24px 60px rgb(0 0 0 / .4), 0 0 0 1px rgb(0 0 0 / .2) }
      .bar { display: flex; align-items: center; justify-content: center; height: 46px; background: #f1f3f2; border-bottom: 1px solid #dfe4e2; color: #6d7f78 }
      .bar i { position: absolute; left: 18px; width: 12px; height: 12px; border-radius: 50%; background: #d3dad7; box-shadow: 20px 0 #d3dad7, 40px 0 #d3dad7 }
      .bar span { width: 420px; padding: 5px; border-radius: 8px; background: #e3e8e6; text-align: center }
      .tool { position: absolute; right: 20px; width: 22px }
      .panel { position: absolute; width: 320px; border-radius: 14px; overflow: hidden; box-shadow: 0 18px 50px rgb(0 0 0 / .38), 0 0 0 1px rgb(0 0 0 / .14) }
    </style>${html}`);
    await sheet.screenshot({ path: path.join(root, "docs", `${name}${ending}.png`) });
  };
  const mark = fs.readFileSync(path.join(__dirname, "toolbar.svg"), "utf8").replace("<svg ", '<svg class="tool" ');
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  await compose("hero", 1200, 740, `
    <div class="window" style="left:80px;top:44px;width:1040px"><div class="bar"><i></i><span>notes.example.com</span>${mark}</div><img src="${site}" width="1040"></div>
    <div class="panel" style="right:92px;top:96px"><img src="${await panel("light", "on", [1])}" width="320"></div>`);
  await compose("panel", 1200, 540, `
    <div class="panel" style="left:80px;top:40px"><img src="${await panel("light", "on")}" width="320"></div>
    <div class="panel" style="left:440px;top:40px"><img src="${await panel("light", "off")}" width="320"></div>
    <div class="panel" style="left:800px;top:40px"><img src="${await panel("dark", "on", [1])}" width="320"></div>`);
}

(async () => {
  const browser = await chromium.launch();
  for (const language of LANGUAGES) await draw(browser, language);
  await browser.close();
})();
