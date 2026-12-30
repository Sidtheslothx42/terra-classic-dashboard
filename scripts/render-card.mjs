// Renders the daily Terra Classic snapshot card to data/card-latest.png using headless Chrome.
// Usage: node scripts/render-card.mjs [baseUrl]   (defaults to a local static server on the repo)
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pwPath = path.join(root, "test/tools/node_modules/playwright/index.mjs");
const { chromium } = await import(fs.existsSync(pwPath) ? pwPath : "playwright");

let server = null;
let base = process.argv[2];
if (!base) {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
  server = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    const f = path.join(root, u === "/" ? "index.html" : u);
    fs.readFile(f, (err, buf) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
      res.end(buf);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port + "/";
}
const exe = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find((p) => fs.existsSync(p));
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto(base + "#overview", { waitUntil: "networkidle", timeout: 90000 });
await page.waitForTimeout(6000);
const dataUrl = await page.evaluate(async () => {
  const cv = await window.TC_EXTRA.drawCard();
  return cv.toDataURL("image/png");
});
const buf = Buffer.from(dataUrl.split(",")[1], "base64");
fs.writeFileSync(path.join(root, "data/card-latest.png"), buf);
const day = new Date().toISOString().slice(0, 10);
fs.mkdirSync(path.join(root, "data/cards"), { recursive: true });
fs.writeFileSync(path.join(root, "data/cards/card-" + day + ".png"), buf);
// keep 60 days of cards
const cards = fs.readdirSync(path.join(root, "data/cards")).filter((f) => f.endsWith(".png")).sort();
for (const f of cards.slice(0, Math.max(0, cards.length - 60))) fs.unlinkSync(path.join(root, "data/cards", f));
console.log("card written", buf.length, "bytes");
await browser.close();
if (server) server.close();
