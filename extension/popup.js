"use strict";
const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const EVERYWHERE = { origins: ["<all_urls>"] };
let tab = null;

// Texts are in _locales. Every state has a title and a hint there: "on" and "on_hint", and so on.
const say = (key) => api.i18n.getMessage(key);
document.documentElement.lang = say("lang");
for (const element of document.querySelectorAll("[data-text]")) element.textContent = say(element.dataset.text);

// What the drawing and the colours show for each state.
const LOOKS = { on: "on", off: "off", standby: "standby", refused: "warn", unpaired: "warn", paused: "paused" };

async function refresh(change = {}) {
  const status = await api.runtime.sendMessage({ kind: "panel", change }).catch(() => null);
  if (!status) return;
  const state = status.paused ? "paused" : status.link in LOOKS ? status.link : "off";
  document.body.dataset.state = LOOKS[state];
  $("state").textContent = say(state);
  $("hint").textContent = say(`${state}_hint`);

  $("pause").textContent = say(status.paused ? "resume" : "pause");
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
    $("title").textContent = tab.title || say("no_title");
    $("host").textContent = isWeb && tab.url ? new URL(tab.url).host : "";
    $("given").hidden = !isWeb || !(given || status.allTabs);
    $("share").textContent = say(!isWeb ? "not_a_website" : status.allTabs ? "shared_by_all" : given ? "unshare" : "share");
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
