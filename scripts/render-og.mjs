// Renders the home page's share image (1200x630) for every locale from the same copy the page
// uses, so a link preview never drifts from the headline. Run after changing `home_heading` or
// `home_lead`: `pnpm og:render`. Writes src/lib/assets/og-home-<locale>.png.
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const { locales } = JSON.parse(readFileSync(join(root, "project.inlang/settings.json"), "utf8"));
const font = pathToFileURL(
  join(root, "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2")
).href;
const logo = readFileSync(join(root, "src/lib/assets/logo.svg"), "utf8")
  .replace(/width="1362"/, 'width="56"')
  .replace(/height="1500"/, 'height="62"');
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The image is drawn in the dark theme's colours, which read well on every share surface.
const page = (heading, lead) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Geist;src:url(${font}) format("woff2");font-weight:100 900}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;background:#0b0f14;color:#e8ecf1;font-family:Geist;position:relative;overflow:hidden}
.glow{position:absolute;inset:0;background:radial-gradient(ellipse 70% 60% at 85% 110%,rgba(79,124,255,.28),transparent 70%)}
.grid{position:absolute;inset:0;background-image:linear-gradient(to right,rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(to bottom,rgba(255,255,255,.05) 1px,transparent 1px);background-size:56px 56px;mask-image:linear-gradient(to bottom,black,transparent 85%)}
.wrap{position:absolute;inset:72px 80px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:16px;font-size:34px;font-weight:600;letter-spacing:-.02em}
h1{margin-top:auto;font-size:68px;line-height:1.04;font-weight:500;letter-spacing:-.035em;max-width:900px}
p{margin-top:26px;font-size:26px;color:#9aa4b2;max-width:820px;line-height:1.35}
</style></head><body><div class="grid"></div><div class="glow"></div><div class="wrap">
<div class="brand">${logo}<span>Calyphant</span></div>
<h1>${escape(heading)}</h1><p>${escape(lead)}</p></div></body></html>`;

const browser = await chromium.launch({
  executablePath: process.env.PW_CHROMIUM_PATH || undefined,
});
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const dir = mkdtempSync(join(tmpdir(), "og-"));
for (const locale of locales) {
  const messages = JSON.parse(readFileSync(join(root, `messages/${locale}.json`), "utf8"));
  const file = join(dir, `${locale}.html`);
  writeFileSync(file, page(messages.home_heading, messages.home_lead));
  // A file page, not setContent: about:blank may not load the font from disk.
  await tab.goto(pathToFileURL(file).href, { waitUntil: "networkidle" });
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: join(root, `src/lib/assets/og-home-${locale}.png`) });
  console.log(`og-home-${locale}.png`);
}
await browser.close();
