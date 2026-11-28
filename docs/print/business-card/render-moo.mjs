// Render card.html to a print PDF (two pages, 3.75 x 2.25 in incl. bleed) and 300-dpi PNG previews.
//   node docs/print/business-card/render.mjs
import { createRequire } from "node:module"; import path from "node:path"; import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const { chromium } = createRequire(import.meta.url)(path.join(REPO, "terrasana/pw/node_modules/playwright"));
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 352, height: 208 }, deviceScaleFactor: 3.125 });   // 3.75in*96 = 360 css px; x3.125 = 300 dpi
await page.goto("file://" + path.join(HERE, "card-moo.html"), { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(500);
await page.locator("#front").screenshot({ path: path.join(HERE, "moo-front-300dpi.png") });
await page.locator("#back").screenshot({ path: path.join(HERE, "moo-back-300dpi.png") });
await page.pdf({ path: path.join(HERE, "420blazin-business-card-moo.pdf"), width: "3.66in", height: "2.16in", printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
await browser.close();
console.log("rendered");
