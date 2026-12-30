
import { chromium } from "./tools/node_modules/playwright/index.mjs";
const base = "http://127.0.0.1:8823/";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
for (const width of [390]) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto(base + "?embed=0#overview", { waitUntil: "networkidle" });
  await p.waitForTimeout(3000);
  const framed = await p.evaluate(() => document.documentElement.classList.contains("embed"));
  // framed auto detection
  const host = await ctx.newPage();
  await host.setContent('<body style="margin:0"><iframe id="f" src="' + base + '#burns" style="border:0;width:390px;height:844px"></iframe></body>');
  await host.waitForTimeout(6000);
  const f = host.frames().find((fr) => fr !== host.mainFrame());
  const info = await f.evaluate(() => ({ embed: document.documentElement.classList.contains("embed"), topbar: getComputedStyle(document.querySelector(".topbar")).display, open: [...document.querySelectorAll(".embed-open")].map((a) => a.textContent + " " + a.target), w: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth }));
  console.log(JSON.stringify({ embed0: framed, framedAuto: info }));
  await host.screenshot({ path: "shots/embed-auto-390.png" });
  // zoom test
  await p.goto(base + "#price", { waitUntil: "networkidle" });
  await p.waitForTimeout(3000);
  const cv = await p.$("#priceCanvas");
  const box = await cv.boundingBox();
  const before = await p.evaluate(() => document.querySelector("#priceCanvas").toDataURL().length);
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.wheel(0, -400);
  await p.waitForTimeout(500);
  await p.screenshot({ path: "shots/price-zoom-390.png" });
  await ctx.close();
}
await browser.close();
