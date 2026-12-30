// Checks the translations: every language has the same texts, and the code uses exactly those.
//   node tests/texts.js
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const problems = [];

/** Compares {language: {key: text}} with the keys the code asks for. */
function compare(where, languages, used) {
  const keys = new Set(Object.values(languages).flatMap(Object.keys));
  for (const [language, texts] of Object.entries(languages)) {
    for (const key of keys) if (!texts[key]?.trim()) problems.push(`${where}: ${language} has no text for "${key}"`);
  }
  for (const key of used) if (!keys.has(key)) problems.push(`${where}: the code uses "${key}", which no language has`);
  for (const key of keys) if (!used.has(key)) problems.push(`${where}: nothing uses "${key}"`);
  console.log(`${where}: ${keys.size} texts in ${Object.keys(languages).join(", ")}`);
}

// The extension.
const locales = Object.fromEntries(fs.readdirSync(path.join(root, "extension/_locales")).map((language) => {
  const messages = JSON.parse(read(`extension/_locales/${language}/messages.json`));
  return [language, Object.fromEntries(Object.entries(messages).map(([key, { message }]) => [key, message]))];
}));
const code = ["background.js", "content.js", "popup.js", "popup.html", "manifest.json"].map((file) => read(`extension/${file}`)).join("\n");
const used = new Set([...code.matchAll(/(?:\bsay|getMessage)\("(\w+)"\)|data-text="(\w+)"|__MSG_(\w+)__|"(doing\w*)"/g)].map((match) => match.slice(1).find(Boolean)));
// Panel states come with a hint; the button's text is picked by a condition.
for (const [, state] of read("extension/popup.js").match(/const LOOKS = \{(.*)\}/)[1].matchAll(/(\w+):/g)) used.add(state).add(`${state}_hint`);
for (const [, picks] of read("extension/popup.js").matchAll(/say\(([^)]*\?[^)]*)\)/g)) for (const [, key] of picks.matchAll(/"(\w+)"/g)) used.add(key);
compare("extension", locales, used);

// The app window.
const folders = fs.readdirSync(path.join(root, "macos")).filter((name) => name.endsWith(".lproj"));
const strings = Object.fromEntries(folders.map((folder) => [folder, Object.fromEntries([...read(`macos/${folder}/Localizable.strings`).matchAll(/^"([^"]+)" = "(.*)";$/gm)].map((match) => match.slice(1)))]));
const app = read("macos/App.swift");
const wanted = new Set([...app.matchAll(/say\("([\w.]+)"\)/g)].map((match) => match[1]));
for (const [, step] of app.matchAll(/StepView\(\d, "(\w+)"\)/g)) wanted.add(step).add(`${step}.hint`);
for (const [, key] of app.match(/let state = (.*)/)[1].matchAll(/"(\w+)"/g)) wanted.add(key).add(`${key}.hint`);
if (!wanted.has("done")) for (const key of ["done", "step"]) wanted.add(key);
compare("app", strings, wanted);

for (const problem of problems) console.log("FAIL ", problem);
process.exit(problems.length ? 1 : 0);
