// Runs inside a page, only in tabs Claude may use, and only once Claude first touches them.
// Everything Claude sees of a page, and does to it, goes through this file.
(() => {
  if (globalThis.__safariBridge) return;
  globalThis.__safariBridge = true;

  const api = globalThis.browser ?? globalThis.chrome;
  const isTop = window === window.top;

  // Refs carry a tag that is new for every document, so a ref from an earlier page can
  // never hit some unrelated element of the page that replaced it.
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const TAG = Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => letters[n % letters.length]).join("");
  const byRef = new Map();
  const refOf = new WeakMap();
  let refCount = 0;

  const refFor = (el) => {
    let ref = refOf.get(el);
    if (!ref) {
      ref = `${TAG}_${++refCount}`;
      refOf.set(el, ref);
      byRef.set(ref, new WeakRef(el));
    }
    return ref;
  };
  const resolve = (ref) => {
    const el = byRef.get(ref)?.deref();
    if (!el || !el.isConnected) throw new Error(`Element ${ref} is no longer on the page. Call read_page or find again.`);
    return el;
  };

  const clean = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  const cut = (text, max) => (text.length > max ? text.slice(0, max) + "…" : text);
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

  // --- Looking at elements ---------------------------------------------------------

  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK"]);
  const CONTROL_ROLES = new Set(["button", "link", "checkbox", "radio", "switch", "tab", "menuitem", "menuitemcheckbox",
    "menuitemradio", "option", "combobox", "textbox", "searchbox", "slider", "spinbutton", "treeitem", "gridcell"]);
  const TEXT_INPUTS = new Set(["text", "search", "url", "tel", "email", "password", "number", ""]);

  function isVisible(el) {
    const style = getComputedStyle(el);
    if (style.visibility !== "visible" || style.display === "none" || Number(style.opacity) === 0) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  }

  // Passwords, card numbers and one-time codes: Claude neither reads nor writes these.
  function isSecret(el) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false;
    if (el.type === "password") return true;
    const hint = (el.getAttribute("autocomplete") ?? "").toLowerCase();
    return /\bcc-|one-time-code|(current|new)-password/.test(hint);
  }

  function roleOf(el) {
    const given = el.getAttribute("role")?.trim().split(/\s+/)[0];
    if (given) return given;
    switch (el.tagName) {
      case "A": return el.hasAttribute("href") ? "link" : "";
      case "BUTTON": case "SUMMARY": return "button";
      case "SELECT": return el.multiple ? "listbox" : "combobox";
      case "TEXTAREA": return "textbox";
      case "INPUT":
        if (["button", "submit", "reset", "image"].includes(el.type)) return "button";
        if (el.type === "checkbox" || el.type === "radio") return el.type;
        if (el.type === "range") return "slider";
        if (el.type === "file") return "file input";
        return TEXT_INPUTS.has(el.type) ? "textbox" : el.type;
      case "H1": case "H2": case "H3": case "H4": case "H5": case "H6": return "heading";
      case "IMG": return "image";
      case "IFRAME": return "iframe";
      case "NAV": return "navigation";
      case "MAIN": return "main";
      case "DIALOG": return "dialog";
      case "TABLE": return "table";
      case "TR": return "row";
      case "LI": return "listitem";
      default: return "";
    }
  }

  function isControl(el) {
    if (el instanceof HTMLInputElement) return el.type !== "hidden";
    if (["BUTTON", "SELECT", "TEXTAREA", "SUMMARY"].includes(el.tagName)) return true;
    if (el.tagName === "A") return el.hasAttribute("href");
    if (CONTROL_ROLES.has(el.getAttribute("role")?.trim() ?? "")) return true;
    if (el.isContentEditable && !el.parentElement?.isContentEditable) return true;
    if (el.hasAttribute("onclick")) return true;
    return el.hasAttribute("tabindex") && el.tabIndex >= 0;
  }

  // Many pages build buttons out of plain <div>s. A pointer cursor that starts at this
  // element, not inherited from the parent, is what gives those away.
  function looksClickable(el) {
    if (getComputedStyle(el).cursor !== "pointer") return false;
    return !el.parentElement || getComputedStyle(el.parentElement).cursor !== "pointer";
  }

  function labelOf(el) {
    const pick = (text) => cut(clean(text), 120);
    const aria = pick(el.getAttribute("aria-label"));
    if (aria) return aria;
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const text = pick(by.split(/\s+/).map((id) => el.getRootNode().getElementById?.(id)?.textContent ?? "").join(" "));
      if (text) return text;
    }
    if (el.labels?.length) {
      const text = pick([...el.labels].map((label) => ownText(label)).join(" "));
      if (text) return text;
    }
    if (el instanceof HTMLInputElement && ["button", "submit", "reset"].includes(el.type)) {
      return pick(el.value) || (el.type === "submit" ? "Submit" : el.type);
    }
    const isField = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
    return pick(el.getAttribute("alt")) || pick(el.getAttribute("placeholder")) || pick(el.getAttribute("data-placeholder"))
      || (isField || el.isContentEditable ? "" : pick(el.innerText ?? el.textContent))
      || pick(el.getAttribute("title")) || pick(el.querySelector?.("img[alt],svg[aria-label]")?.getAttribute("alt"))
      || pick(el.querySelector?.("svg title")?.textContent) || pick(el.getAttribute("name"));
  }

  // A label's text without the text of the field inside it (a <select>'s options, say).
  function ownText(label) {
    let text = "";
    for (const node of label.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) text += node.data;
      else if (node.nodeType === Node.ELEMENT_NODE && !["SELECT", "TEXTAREA", "INPUT", "BUTTON"].includes(node.tagName)) text += ` ${ownText(node)} `;
    }
    return text;
  }

  function stateOf(el) {
    const out = [];
    if (isSecret(el)) out.push(el.value ? "filled in, value hidden" : "empty", "only the user may fill this in");
    else if (el instanceof HTMLSelectElement) {
      out.push(`value="${cut(clean([...el.selectedOptions].map((o) => o.label).join(", ")), 80)}"`);
      const options = [...el.options].map((o) => clean(o.label));
      out.push(`options: ${options.slice(0, 15).map((o) => cut(o, 40)).join(" | ")}${options.length > 15 ? ` | …${options.length - 15} more` : ""}`);
    } else if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) out.push(el.checked ? "checked" : "not checked");
    else if (el instanceof HTMLInputElement && el.type === "file") out.push(el.files.length ? `${el.files.length} file(s)` : "no file");
    else if ((el instanceof HTMLInputElement && !["button", "submit", "reset", "image"].includes(el.type)) || el instanceof HTMLTextAreaElement) {
      if (el.value) out.push(`value="${cut(clean(el.value), 120)}"`);
    } else if (el.isContentEditable) {
      const text = clean(el.innerText);
      if (text) out.push(`value="${cut(text, 120)}"`);
    }
    for (const name of ["checked", "selected", "expanded", "pressed", "current"]) {
      const value = el.getAttribute(`aria-${name}`);
      if (value && !(value === "false" && name === "current")) out.push(value === "true" ? name : value === "false" ? `not ${name}` : `${name}=${value}`);
    }
    if (el.disabled || el.getAttribute("aria-disabled") === "true") out.push("disabled");
    if (el.required) out.push("required");
    if (document.activeElement === el) out.push("focused");
    return out;
  }

  function describe(el) {
    const role = roleOf(el) || (el.isContentEditable ? "textbox" : "clickable");
    const label = labelOf(el);
    let line = role + (label ? ` "${label}"` : "") + ` [${refFor(el)}]`;
    const state = stateOf(el);
    if (state.length) line += ` (${state.join("; ")})`;
    if (el.tagName === "A") {
      const href = el.href;
      if (/^https?:/.test(href)) line += ` → ${cut(href.startsWith(location.origin + "/") ? href.slice(location.origin.length) : href, 150)}`;
    }
    return line;
  }

  const childrenOf = (node) => {
    if (node.shadowRoot) return node.shadowRoot.childNodes;
    if (node.tagName === "SLOT") {
      const assigned = node.assignedNodes({ flatten: true });
      if (assigned.length) return assigned;
    }
    return node.childNodes;
  };

  // --- Reading ---------------------------------------------------------------------

  function outline({ filter = "all", ref, max_chars: max = 30000 }) {
    const lines = [];
    let size = 0;
    let truncated = false;
    const push = (depth, text) => {
      const line = "  ".repeat(Math.min(depth, 8)) + "- " + text;
      if (size + line.length > max) { truncated = true; return; }
      size += line.length + 1;
      lines.push(line);
    };

    // Text next to each other in the same block is one line, not one line per <span>.
    let pending = "";
    const flush = (depth) => {
      const text = clean(pending);
      pending = "";
      if (text && filter === "all") push(depth, `text: ${cut(text, 600)}`);
    };

    const walk = (node, depth, mute = false) => {
      if (truncated) return;
      if (node.nodeType === Node.TEXT_NODE) { if (!mute) pending += node.data; return; }
      if (node.nodeType !== Node.ELEMENT_NODE || SKIP.has(node.tagName) || node === overlayHost) return;
      const style = getComputedStyle(node);
      if (style.display === "none") return;
      const contents = style.display === "contents";
      const shown = contents || style.visibility === "visible";
      const isBlock = !style.display.startsWith("inline") && !contents;
      if (isBlock) flush(depth);

      const control = isControl(node);
      // A checkbox is often invisible under a drawn one; it still is the thing to set.
      const hiddenToggle = node instanceof HTMLInputElement && (node.type === "checkbox" || node.type === "radio" || node.type === "file");
      if ((control && ((shown && isVisible(node)) || hiddenToggle)) || (shown && looksClickable(node) && isVisible(node))) {
        flush(depth);
        push(depth, describe(node));
        if (node.tagName === "SELECT" || node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node.isContentEditable) return;
        // The label already says what is inside, except for further controls and long content.
        const inner = clean(node.innerText ?? "");
        walkChildren(node, depth + 1, mute || inner.length <= 120);
        return;
      }
      const role = roleOf(node);
      if (shown && filter === "all" && !mute && role === "heading") {
        const text = cut(clean(node.innerText), 300);
        if (text) push(depth, `heading ${node.tagName.match(/^H(\d)$/)?.[1] ?? node.getAttribute("aria-level") ?? ""}: ${text}`.replace(" :", ":"));
        walkChildren(node, depth + 1, true);
        return;
      }
      if (shown && filter === "all" && role === "image") {
        const alt = clean(node.getAttribute("alt"));
        if (alt && !mute && isVisible(node)) { flush(depth); push(depth, `image: ${cut(alt, 150)}`); }
        return;
      }
      if (role === "iframe") {
        if (isVisible(node)) { flush(depth); push(depth, `iframe ${cut(node.title || node.name || node.src || "", 120)}`.trim() + " (its content is listed separately, if readable)"); }
        return;
      }
      let inner = depth;
      if (shown && filter === "all" && ["navigation", "main", "dialog", "alertdialog", "table", "row", "listitem", "menu", "listbox", "tablist", "alert"].includes(role)) {
        flush(depth);
        push(depth, role + (role === "dialog" || role === "navigation" ? (clean(node.getAttribute("aria-label")) && ` "${cut(clean(node.getAttribute("aria-label")), 80)}"`) : ""));
        inner = depth + 1;
      }
      walkChildren(node, inner, mute);
      if (isBlock || inner !== depth) flush(inner);
      else if (node.tagName === "BR") pending += " ";
    };
    const walkChildren = (node, depth, mute) => {
      for (const child of childrenOf(node)) walk(child, depth, mute);
    };

    const root = ref ? resolve(ref) : document.body;
    if (root) { walk(root, 0); flush(0); }
    return {
      title: document.title, url: location.href, lines: lines.join("\n"), truncated,
      view: { width: innerWidth, height: innerHeight, y: Math.round(scrollY), total: Math.round(document.documentElement.scrollHeight) },
    };
  }

  function pageText() {
    const main = [...document.querySelectorAll("article, main, [role=main]")]
      .filter(isVisible).sort((a, b) => b.innerText.length - a.innerText.length)[0];
    const body = document.body?.innerText ?? "";
    // Trust <main>/<article> only when it holds a fair share of the page.
    const text = main && main.innerText.length > 200 && main.innerText.length > body.length * 0.25 ? main.innerText : body;
    return { title: document.title, url: location.href, text: text.replace(/[ \t ]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() };
  }

  function* allElements(root = document.body) {
    if (!root) return;
    for (const el of root.querySelectorAll("*")) {
      if (SKIP.has(el.tagName) || el === overlayHost) continue;
      yield el;
      if (el.shadowRoot) yield* allElements(el.shadowRoot);
    }
  }

  function find({ query }) {
    const words = clean(query).toLowerCase().split(" ").filter(Boolean);
    if (!words.length) throw new Error("The query is empty.");
    const whole = words.join(" ");
    const hits = [];
    for (const el of allElements()) {
      const control = isControl(el) || looksClickable(el);
      const own = clean([...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.data).join(" "));
      if (!control && !own) continue;
      const label = control ? `${labelOf(el)} ${roleOf(el)} ${isSecret(el) ? "" : el.getAttribute("name") ?? ""}` : own;
      const text = label.toLowerCase();
      const matched = words.filter((word) => text.includes(word)).length;
      if (!matched || !isVisible(el)) continue;
      const score = matched / words.length + (text.includes(whole) ? 1 : 0) + (control ? 0.5 : 0) + (clean(text) === whole ? 1 : 0) - Math.min(text.length, 400) / 1000;
      hits.push({ el, score, matched, control, own });
    }
    hits.sort((a, b) => b.score - a.score);
    const best = hits[0]?.matched ?? 0;
    return hits.filter((hit) => hit.matched >= Math.min(best, words.length)).slice(0, 20)
      .map(({ el, score, control, own }) => ({ score, line: control ? describe(el) : `text "${cut(own, 200)}" [${refFor(el)}]` }));
  }

  // --- Acting ----------------------------------------------------------------------

  function deepElementAt(x, y) {
    let el = document.elementFromPoint(x, y);
    while (el?.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  const parentAcross = (node) => node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.assignedSlot ?? node.parentNode;
  function containsAcross(outer, node) {
    for (let at = node; at; at = parentAcross(at)) if (at === outer) return true;
    return false;
  }

  async function bringIntoView(el) {
    const box = el.getBoundingClientRect();
    if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) {
      el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      await sleep(60);
    }
  }

  function centreOf(el) {
    // A link that wraps over two lines has a bounding box whose middle may be outside it.
    const box = [...el.getClientRects()].find((r) => r.width > 1 && r.height > 1) ?? el.getBoundingClientRect();
    return { x: Math.min(Math.max(box.left + box.width / 2, 0), innerWidth - 1), y: Math.min(Math.max(box.top + box.height / 2, 0), innerHeight - 1) };
  }

  const FOCUSABLE = "a[href],button,input,select,textarea,summary,[tabindex],[contenteditable=''],[contenteditable=true]";
  const focusTarget = (el) => {
    for (let at = el; at; at = parentAcross(at)) {
      if (at instanceof Element && at.matches(FOCUSABLE)) return at;
      if (at instanceof HTMLLabelElement && at.control) return at.control;
    }
    return null;
  };

  async function click({ ref, x, y, button = "left", double = false }) {
    let el;
    let note = "";
    if (ref) {
      el = resolve(ref);
      if (el.disabled) throw new Error(`${describe(el)} is disabled, so clicking it does nothing.`);
      await bringIntoView(el);
      ({ x, y } = centreOf(el));
      const hit = deepElementAt(x, y);
      if (hit && !containsAcross(el, hit) && !containsAcross(hit, el) && !(el.labels && [...el.labels].some((l) => containsAcross(l, hit)))) {
        note = ` Another element covers it: ${cut(describeShort(hit), 120)}. If nothing happened, deal with that first (a dialog or cookie banner, say).`;
      } else if (hit && containsAcross(el, hit)) el = hit;   // a real click lands on the innermost element
    } else {
      el = deepElementAt(x, y);
      if (!el) throw new Error("There is nothing at that point.");
      if (el.tagName === "IFRAME") throw new Error("That point is inside an iframe. Use read_page or find and click by ref.");
    }
    if (el instanceof HTMLSelectElement || el instanceof HTMLOptionElement) throw new Error("A dropdown list can't be opened by clicking. Use fill with the option's text.");
    if (el instanceof HTMLInputElement && el.type === "file") throw new Error("Safari only opens the file chooser for a real click. Ask the user to choose the file.");

    ripple(x, y);
    const what = describeShort(el);
    const code = button === "right" ? 2 : 0;
    const base = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, screenX: x + screenX, screenY: y + screenY, button: code };
    const fire = (Type, name, extra) => el.dispatchEvent(new Type(name, { ...base, ...extra }));
    const pointer = { pointerId: 1, pointerType: "mouse", isPrimary: true };
    const down = { buttons: code === 2 ? 2 : 1 };

    fire(PointerEvent, "pointerover", { ...pointer, button: -1 });
    fire(MouseEvent, "mouseover", {});
    fire(PointerEvent, "pointermove", { ...pointer, button: -1 });
    fire(MouseEvent, "mousemove", {});

    let newTab = null;
    for (let round = 1; round <= (double ? 2 : 1); round++) {
      fire(PointerEvent, "pointerdown", { ...pointer, ...down });
      const goOn = fire(MouseEvent, "mousedown", { ...down, detail: round });
      if (goOn) {
        const target = focusTarget(el);
        if (target) target.focus({ preventScroll: true });
        else document.activeElement?.blur?.();
      }
      fire(PointerEvent, "pointerup", pointer);
      fire(MouseEvent, "mouseup", { detail: round });
      if (code === 2) fire(MouseEvent, "contextmenu", { buttons: 0 });
      else newTab = clickOnce(el, { ...base, detail: round }) ?? newTab;
    }
    if (double && code === 0) fire(MouseEvent, "dblclick", { detail: 2 });
    await sleep(0);
    return { what, note, newTab };
  }

  function hasFrameNamed(name) {
    for (let i = 0; i < window.length; i++) try { if (window[i].name === name) return true; } catch { /* another site's frame */ }
    return false;
  }

  // Safari's popup blocker eats new tabs opened by a scripted click. If the page leaves a
  // target=_blank link to the browser, stop it there and let the extension open the tab.
  function clickOnce(el, init) {
    let link = null;
    for (let at = el; at; at = parentAcross(at)) if (at instanceof HTMLAnchorElement && at.href) { link = at; break; }
    const opensTab = link && /^https?:/.test(link.href) && !link.hasAttribute("download")
      && link.target && !["_self", "_top", "_parent"].includes(link.target.toLowerCase()) && !hasFrameNamed(link.target);
    let newTab = null;
    const last = (event) => {
      if (!event.defaultPrevented) { event.preventDefault(); newTab = link.href; }
    };
    if (opensTab) window.addEventListener("click", last);
    try { el.dispatchEvent(new MouseEvent("click", init)); } finally { window.removeEventListener("click", last); }
    return newTab;
  }

  function describeShort(el) {
    const control = focusTarget(el) ?? el;
    const label = labelOf(control) || clean(el.textContent);
    return `${roleOf(control) || control.tagName.toLowerCase()}${label ? ` "${cut(label, 80)}"` : ""}`;
  }

  const deepActive = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  };

  const isTextField = (el) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_INPUTS.has(el.type));
  const refuseSecret = (el) => {
    if (isSecret(el)) throw new Error("This field is for a password, card number or one-time code. Ask the user to fill it in themselves in Safari.");
  };

  function editable(ref) {
    let el = ref ? resolve(ref) : deepActive();
    if (el instanceof HTMLLabelElement && el.control) el = el.control;
    if (el && !isTextField(el) && !el.isContentEditable) {
      el = el.querySelector?.("input:not([type=hidden]),textarea,[contenteditable=''],[contenteditable=true]") ?? el;
    }
    if (!el || (!isTextField(el) && !el.isContentEditable)) {
      throw new Error(ref ? `${describe(el)} is not a text field.` : "No text field has the focus. Pass a ref.");
    }
    refuseSecret(el);
    if (el.disabled || el.readOnly) throw new Error(`${describe(el)} can't be edited.`);
    return el;
  }

  // React and friends replace `value` on the element itself; the prototype's setter gets past that.
  function setNative(el, prop, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, prop).set.call(el, value);
  }
  const announce = (el, type = "insertReplacementText", data = null) => {
    el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: type, data }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  function insertText(el, text, clear) {
    el.focus({ preventScroll: true });
    if (isTextField(el)) {
      const wanted = clear ? text : el.value + text;
      // insertText goes through the browser's own editing, so the page sees genuine input events.
      try {
        if (clear) el.select();
        else if (el.selectionStart !== null) el.setSelectionRange(el.value.length, el.value.length);
        if (text) document.execCommand("insertText", false, text);
        else if (el.value) document.execCommand("delete");
      } catch { /* number and email fields have no selection */ }
      if (el.value !== wanted) {
        setNative(el, "value", wanted);
        announce(el, "insertText", text);
      }
      return el.value;
    }
    const selection = getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    if (!clear) range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
    const before = el.innerText;
    if (text) document.execCommand("insertText", false, text);
    else document.execCommand("delete");
    if (text && el.innerText === before && !clear) {
      throw new Error("The editor did not accept the text. Click into it first, or take a screenshot to see what is in the way.");
    }
    return el.innerText;
  }

  async function typeText({ ref, text, clear = false, submit = false }) {
    const el = editable(ref);
    await bringIntoView(el);
    const value = insertText(el, text, clear);
    // Editors redraw after the event, and pages may reformat what was typed: read it back.
    await sleep(30);
    const now = isTextField(el) ? el.value : el.innerText;
    const what = describeShort(el);
    if (submit) pressKey({ key: "Enter" }, el);
    return { what, value: cut(clean(now ?? value), 300) };
  }

  async function fill({ fields }) {
    const done = [];
    for (const { ref, value } of fields) {
      let el = resolve(ref);
      if (el instanceof HTMLLabelElement && el.control) el = el.control;
      if (el.disabled) throw new Error(`${describe(el)} is disabled.${done.length ? ` Already set: ${done.join(", ")}.` : ""}`);
      refuseSecret(el);
      await bringIntoView(el);
      if (el instanceof HTMLSelectElement) {
        const want = clean(String(value));
        const options = [...el.options];
        const option = options.find((o) => o.value === want) ?? options.find((o) => clean(o.label) === want)
          ?? options.find((o) => clean(o.label).toLowerCase() === want.toLowerCase()) ?? options.find((o) => clean(o.label).toLowerCase().includes(want.toLowerCase()));
        if (!option || !want) throw new Error(`No option "${want}" in ${describe(el)}`);
        el.focus({ preventScroll: true });
        if (el.multiple) option.selected = true; else setNative(el, "value", option.value);
        if (!option.selected) option.selected = true;
        announce(el);
        done.push(`${describeShort(el)} = ${clean(option.label)}`);
      } else if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
        const want = value === true || /^(true|on|yes|1|checked)$/i.test(String(value));
        if (el.checked !== want) {
          if (el.type === "radio" && !want) throw new Error("A radio button can't be unticked. Tick another one in its group.");
          el.click();
        }
        done.push(`${describeShort(el)} = ${el.checked ? "checked" : "not checked"}`);
      } else if (isTextField(el) || el.isContentEditable) {
        insertText(editable(ref), String(value), true);
        await sleep(20);
        done.push(`${describeShort(el)} = "${cut(clean(isTextField(el) ? el.value : el.innerText), 100)}"`);
      } else if (el instanceof HTMLInputElement && !["button", "submit", "reset", "image", "file", "hidden"].includes(el.type)) {
        el.focus({ preventScroll: true });
        setNative(el, "value", String(value));       // date, time, color, range…
        if (value !== "" && !el.value) throw new Error(`"${value}" is not a valid ${el.type}. Dates are YYYY-MM-DD, times HH:MM.`);
        announce(el);
        done.push(`${describeShort(el)} = ${el.value}`);
      } else throw new Error(`${describe(el)} is not a form field.`);
    }
    return { done };
  }

  const KEY_CODES = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, PageUp: 33, PageDown: 34, End: 35, Home: 36, " ": 32 };
  const KEY_ALIASES = { return: "Enter", esc: "Escape", space: " ", spacebar: " ", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", del: "Delete", pgup: "PageUp", pgdn: "PageDown" };

  // A scripted key event does nothing by itself, so the usual effect is carried out here,
  // unless the page handled the key.
  function pressKey({ key, ref, modifiers = [] }, given) {
    const el = given ?? (ref ? resolve(ref) : deepActive()) ?? document.body;
    if (ref) el.focus?.({ preventScroll: true });
    key = KEY_ALIASES[key.toLowerCase()] ?? (Object.keys(KEY_CODES).find((k) => k.toLowerCase() === key.toLowerCase()) ?? key);
    const upper = key.length === 1 ? key.toUpperCase() : key;
    const keyCode = KEY_CODES[key] ?? (key.length === 1 ? upper.charCodeAt(0) : 0);
    const init = {
      key, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true, view: window,
      code: key === " " ? "Space" : /^[a-z]$/i.test(key) ? `Key${upper}` : /^\d$/.test(key) ? `Digit${key}` : key,
      metaKey: modifiers.includes("cmd"), ctrlKey: modifiers.includes("ctrl"), altKey: modifiers.includes("alt"), shiftKey: modifiers.includes("shift"),
    };
    let goOn = el.dispatchEvent(new KeyboardEvent("keydown", init));
    const command = init.metaKey || init.ctrlKey || init.altKey;
    if (goOn && !command && (key.length === 1 || key === "Enter")) goOn = el.dispatchEvent(new KeyboardEvent("keypress", { ...init, charCode: keyCode }));
    if (goOn) keyEffect(el, key, init, command);
    el.dispatchEvent(new KeyboardEvent("keyup", init));
    return { what: `${[...modifiers, key === " " ? "Space" : key].join("+")} on ${describeShort(el)}`, handled: !goOn };
  }

  function keyEffect(el, key, { shiftKey, metaKey }, command) {
    const editing = isTextField(el) || el.isContentEditable;
    if (command) {
      if (metaKey && key.toLowerCase() === "a") editing && isTextField(el) ? el.select() : document.execCommand("selectAll");
      return;
    }
    if (editing && (key.length === 1 || key === "Backspace" || key === "Delete")) refuseSecret(el);
    if (key === "Enter") {
      if (el instanceof HTMLTextAreaElement) document.execCommand("insertText", false, "\n");
      else if (el.isContentEditable) document.execCommand(shiftKey ? "insertLineBreak" : "insertParagraph");
      else if (el instanceof HTMLInputElement && el.form) submitForm(el);
      else if (el !== document.body) el.click?.();
    } else if (key === "Tab") {
      const all = [...allElements()].filter((item) => item.matches(FOCUSABLE) && item.tabIndex >= 0 && !item.disabled && isVisible(item));
      const at = all.indexOf(el);
      all[(at + (shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
    } else if (editing && key === "Backspace") document.execCommand("delete");
    else if (editing && key === "Delete") document.execCommand("forwardDelete");
    else if (editing && key.length === 1) document.execCommand("insertText", false, key);
    else if (key === " " && (el instanceof HTMLButtonElement || el instanceof HTMLInputElement || el.tagName === "SUMMARY")) el.click();
    else if (!editing) {
      const step = innerHeight * 0.85;
      const by = { PageDown: step, " ": shiftKey ? -step : step, PageUp: -step, ArrowDown: 60, ArrowUp: -60 }[key];
      if (by) scrollerAt(el).scrollBy({ top: by, behavior: "instant" });
      else if (key === "Home" || key === "End") scrollerAt(el).scrollTo({ top: key === "Home" ? 0 : 1e9, behavior: "instant" });
    }
  }

  // What a browser does for Enter in a form field: press the submit button if there is one.
  function submitForm(field) {
    const { form } = field;
    const button = [...form.elements].find((item) => (item instanceof HTMLButtonElement || item instanceof HTMLInputElement) && ["submit", "image"].includes(item.type));
    if (button) { if (!button.disabled) button.click(); }
    else if ([...form.elements].filter(isTextField).length === 1) form.requestSubmit();
  }

  const root = () => document.scrollingElement ?? document.documentElement;
  function scrollerAt(el, axis = "y") {
    for (let at = el; at instanceof Element; at = parentAcross(at)) {
      if (at === document.body || at === document.documentElement) break;
      const style = getComputedStyle(at);
      const [room, mode] = axis === "y" ? [at.scrollHeight - at.clientHeight, style.overflowY] : [at.scrollWidth - at.clientWidth, style.overflowX];
      if (room > 4 && /auto|scroll|overlay/.test(mode)) return at;
    }
    return root();
  }

  async function scroll({ ref, direction, pages = 0.8 }) {
    const el = ref ? resolve(ref) : null;
    if (el && !direction) {
      el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      return { where: `${describeShort(el)} is in view` };
    }
    if (!direction) direction = "down";
    const axis = direction === "left" || direction === "right" ? "x" : "y";
    let area = el ? scrollerAt(el, axis) : root();
    // Many apps never scroll the page itself, only a pane in the middle of it.
    if (!el && (axis === "y" ? area.scrollHeight - innerHeight : area.scrollWidth - innerWidth) < 4) {
      area = scrollerAt(deepElementAt(innerWidth / 2, innerHeight / 2), axis);
    }
    const page = area === root() ? { x: innerWidth, y: innerHeight } : { x: area.clientWidth, y: area.clientHeight };
    if (direction === "top") area.scrollTo({ top: 0, behavior: "instant" });
    else if (direction === "bottom") area.scrollTo({ top: area.scrollHeight, behavior: "instant" });
    else {
      const sign = direction === "down" || direction === "right" ? 1 : -1;
      area.scrollBy({ [axis === "y" ? "top" : "left"]: sign * pages * page[axis], behavior: "instant" });
    }
    await sleep(150);        // lazy content starts loading now
    const at = axis === "y" ? [area.scrollTop, area.scrollHeight - page.y] : [area.scrollLeft, area.scrollWidth - page.x];
    const end = at[1] - at[0] < 2 ? " (at the end)" : at[0] < 1 ? " (at the start)" : "";
    return { where: `scrolled to ${Math.round(at[0])} of ${Math.max(0, Math.round(at[1]))} px${end}` };
  }

  // --- What the user sees while Claude works: a frame, a label and a Stop button --------

  const OVERLAY_CSS = `
    :host { all: initial }
    .frame { position: fixed; inset: 0; pointer-events: none; animation: breathe 3s ease-in-out infinite;
      box-shadow: inset 0 0 0 2.5px #2aa88a, inset 0 0 26px 3px rgb(42 168 138 / .38) }
    .bar { position: fixed; left: 50%; bottom: 20px; translate: -50% 0; pointer-events: auto; display: flex; align-items: center; gap: 10px;
      height: 42px; box-sizing: border-box; padding: 0 6px 0 13px; border-radius: 21px; white-space: nowrap; user-select: none; -webkit-user-select: none;
      background: #11211dee; color: #eef6f2; border: 1px solid rgb(255 255 255 / .14); box-shadow: 0 6px 24px rgb(0 0 0 / .32), 0 1px 3px rgb(0 0 0 / .3);
      -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
      font: 550 13px/1 -apple-system, system-ui, sans-serif; cursor: default; animation: rise .32s cubic-bezier(.2, .9, .3, 1) }
    svg { flex: none; width: 30px; height: 24px; overflow: visible }
    .stone { fill: #eef6f2 } .moon { fill: #ffe9b4; animation: glow 2.2s ease-in-out infinite } .wave { stroke: #ffe9b4; stroke-width: 1.7; stroke-linecap: round; opacity: .75 }
    button { all: unset; box-sizing: border-box; height: 30px; margin-left: 4px; padding: 0 15px; border-radius: 15px; background: #ffe9b4; color: #1b1a10; font: 650 13px/30px -apple-system, system-ui, sans-serif }
    button:hover { background: #fff3d3 } button:active { scale: .97 } button:focus-visible { outline: 2px solid #fff; outline-offset: 2px }
    .ripple { position: fixed; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; pointer-events: none;
      background: rgb(42 168 138 / .3); box-shadow: 0 0 0 2px #2aa88a, 0 0 0 3.5px rgb(255 255 255 / .75); animation: ripple .65s ease-out forwards }
    .leaving { opacity: 0; transition: opacity .25s }
    @keyframes breathe { 50% { opacity: .6 } }
    @keyframes glow { 50% { opacity: .6 } }
    @keyframes rise { from { opacity: 0; transform: translateY(14px) } }
    @keyframes ripple { from { transform: scale(.25); opacity: 1 } to { transform: scale(1.15); opacity: 0 } }
    @media (prefers-reduced-motion: reduce) { .frame, .bar, .moon { animation: none } .ripple { animation-timing-function: steps(1, jump-none) } }
    @media print { .frame, .bar, .ripple { display: none } }`;

  let overlayHost = null;
  let overlay = null;
  let overlayTimer = 0;

  function buildOverlay() {
    overlayHost = document.createElement("div");
    overlayHost.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none";
    const shadow = overlayHost.attachShadow({ mode: "closed" });
    const make = (tag, props = {}, ...children) => {
      const el = document.createElement(tag);
      Object.assign(el, props);
      el.append(...children);
      return el;
    };
    // A sheet made by script is exempt from the page's own rules about inline styles.
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(OVERLAY_CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch { shadow.append(make("style", { textContent: OVERLAY_CSS })); }

    const drawing = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    drawing.setAttribute("viewBox", "1 5 30 24");
    drawing.setAttribute("aria-hidden", "true");
    for (const [kind, d] of [["moon", "M9.300 19A6.700 6.700 0 0 1 22.700 19Z"],
      ["stone", "M1 19C7.500 19 9 7.500 16 7.500S24.500 19 31 19H23.300A7.300 7.300 0 0 0 8.700 19Z"], ["wave", "M9.800 22.800H22.200M12.600 26.400H19.400"]]) {
      const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
      shape.setAttribute("class", kind);
      shape.setAttribute("d", d);
      drawing.append(shape);
    }
    const text = make("span");
    const stop = make("button", { type: "button", textContent: "停止" });
    // isTrusted: only the user's own click counts, so the page can't press it, nor can Claude.
    stop.addEventListener("click", (event) => {
      if (!event.isTrusted) return;
      api.runtime.sendMessage({ kind: "stop" });
      hideOverlay();
    });
    const layer = make("div", {}, make("div", { className: "frame" }), make("div", { className: "bar" }, drawing, text, stop));
    shadow.append(layer);
    document.documentElement.append(overlayHost);
    overlay = { layer, text };
  }

  function showOverlay(doing) {
    if (!isTop || !document.documentElement) return;
    if (!overlayHost?.isConnected) buildOverlay();
    overlay.layer.classList.remove("leaving");
    overlay.text.textContent = `Claude ${doing || "正在使用这一页"}`;
    clearTimeout(overlayTimer);
    overlayTimer = setTimeout(() => {
      overlay.layer.classList.add("leaving");
      overlayTimer = setTimeout(hideOverlay, 260);
    }, 6000);
  }
  function hideOverlay() {
    clearTimeout(overlayTimer);
    overlayHost?.remove();
    overlayHost = overlay = null;
  }
  /** Shows the user where Claude just clicked. */
  function ripple(x, y) {
    if (!overlayHost?.isConnected) return;
    const mark = document.createElement("div");
    mark.className = "ripple";
    mark.style.left = `${x}px`;
    mark.style.top = `${y}px`;
    overlay.layer.append(mark);
    setTimeout(() => mark.remove(), 700);
  }

  // --- Requests from the background script -------------------------------------------

  const actions = {
    hello: () => ({ tag: TAG, area: innerWidth * innerHeight, url: location.href }),
    outline, find, click, fill, scroll,
    text: pageText,
    type: typeText,
    key: (args) => pressKey(args),
    focus: () => {
      const el = deepActive();
      return { iframe: el?.tagName === "IFRAME", here: document.hasFocus() || (!!el && el !== document.body && el.tagName !== "IFRAME") };
    },
    has: ({ text }) => ({ has: clean(document.body?.innerText).toLowerCase().includes(clean(text).toLowerCase()) }),
    overlay: ({ show, doing }) => { show ? showOverlay(doing) : hideOverlay(); return {}; },
    history: ({ by }) => { setTimeout(() => history.go(by)); return {}; },
    view: () => ({ width: innerWidth, height: innerHeight }),
  };

  api.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== api.runtime.id || message?.kind !== "page" || !Object.hasOwn(actions, message.action)) return;
    Promise.resolve().then(() => actions[message.action](message.args ?? {}))
      .then((data) => reply({ ok: true, data }), (error) => reply({ ok: false, error: error?.message ?? String(error) }));
    return true;
  });
})();
