"use strict";
const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const EVERYWHERE = { origins: ["<all_urls>"] };
let tab = null;

const STATES = {
  on: ["on", "已连接到 Claude", "可以在 Claude 里让它操作 Safari 了。"],
  off: ["off", "没有连上 Claude", "请打开 Claude 桌面版或 Claude Code。刚打开的话，等几秒就好。"],
  standby: ["standby", "另一个个人资料正在使用", "Claude 现在连着你的另一个 Safari 个人资料。"],
  refused: ["warn", "配对不匹配", "请重新运行 install.sh，然后重启 Claude 和 Safari。"],
  unpaired: ["warn", "还没有配对", "这个副本不是 install.sh 装的。请运行 install.sh。"],
  paused: ["paused", "已暂停", "Claude 现在不能操作 Safari。"],
};

async function refresh(change = {}) {
  const status = await api.runtime.sendMessage({ kind: "panel", change }).catch(() => null);
  if (!status) return;
  const [state, title, hint] = STATES[status.paused ? "paused" : status.link] ?? STATES.off;
  document.body.dataset.state = state;
  $("state").textContent = title;
  $("hint").textContent = hint;

  $("pause").textContent = status.paused ? "继续，让 Claude 接着用" : "暂停";
  $("pause").onclick = () => refresh({ paused: !status.paused });
  $("claim").hidden = status.link !== "standby";
  // One filled button at a time: whatever helps most right now.
  $("pause").classList.toggle("primary", status.paused);
  $("claim").classList.toggle("primary", !status.paused && state === "standby");
  const sharing = !status.paused && state !== "standby";
  $("all").checked = status.allTabs;

  if (tab) {
    const given = status.tabs.shared.includes(tab.id) || status.tabs.opened.includes(tab.id);
    const isWeb = !tab.url || /^https?:/.test(tab.url);
    $("title").textContent = tab.title || "（没有标题）";
    $("host").textContent = isWeb && tab.url ? new URL(tab.url).host : "";
    $("given").hidden = !isWeb || !(given || status.allTabs);
    $("share").textContent = !isWeb ? "这一页不是网页，扩展用不了" : status.allTabs ? "Claude 可以使用这一页" : given ? "收回这个标签页" : "把当前标签页交给 Claude";
    $("share").disabled = !isWeb || status.allTabs;
    $("share").classList.toggle("primary", sharing && !given && !status.allTabs && isWeb);
    $("share").onclick = () => refresh(given ? { unshare: tab.id } : { share: tab.id });
  } else $("tab").hidden = true;
  $("access").hidden = await api.permissions.contains(EVERYWHERE).catch(() => true);
}

$("all").onchange = (event) => refresh({ allTabs: event.target.checked });
$("claim").onclick = () => refresh({ claim: true });
$("access").onclick = async () => { await api.permissions.request(EVERYWHERE).catch(() => false); refresh(); };

(async () => {
  [tab] = await api.tabs.query({ active: true, currentWindow: true });
  // Not every Safari version tells extensions the icon; without one the title stands alone.
  if (/^(https?|data):/.test(tab?.favIconUrl ?? "")) {
    $("favicon").onload = () => { $("favicon").hidden = false; };
    $("favicon").src = tab.favIconUrl;
  }
  await refresh();
  setInterval(refresh, 1500);
})();
