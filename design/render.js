// Turns the SVGs in this folder into the PNGs that ship.   node design/render.js
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const extension = path.join(__dirname, "../extension/images");
const app = path.join(__dirname, "../macos/images");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const draw = async (name, target, width, height = width, change = (svg) => svg) => {
    const svg = change(fs.readFileSync(path.join(__dirname, `${name}.svg`), "utf8"));
    await page.setViewportSize({ width, height });
    await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
    await page.screenshot({ path: target, omitBackground: true });
  };
  for (const size of [128, 256, 512]) await draw("icon", path.join(extension, `icon-${size}.png`), size);
  await draw("icon", path.join(app, "icon-1024.png"), 1024);
  // Small sizes lose the empty margin a macOS icon needs, so the drawing stays readable.
  const tight = (svg) => svg.replace(/viewBox="[^"]+"/, 'viewBox="84 84 856 856"');
  for (const size of [48, 96]) await draw("icon", path.join(extension, `icon-${size}.png`), size, size, tight);
  for (const size of [16, 32]) await draw("icon", path.join(app, `icon-${size}.png`), size, size, tight);
  for (const size of [16, 19, 32, 38]) await draw("toolbar", path.join(extension, `toolbar-${size}.png`), size);
  // The window header, at twice its size in points (440 x 176).
  await draw("banner", path.join(app, "banner-on.png"), 880, 352);
  await draw("banner", path.join(app, "banner-off.png"), 880, 352, (svg) => svg.replace("<svg ", '<svg class="off" '));
  await browser.close();
})();
