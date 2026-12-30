
import { chromium } from "./tools/node_modules/playwright/index.mjs";
import fs from "fs";
const base = process.argv[2] || "http://127.0.0.1:8823/";
const tag = process.argv[3] || "";
const out = new URL("./shots/", import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const report = [];
async function open(width, url) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 1000 }, deviceScaleFactor: 1, isMobile: width < 600, hasTouch: width < 600 });
  const p = await ctx.newPage();
  const errors = [];
  p.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text().slice(0, 200)); });
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  p.on("requestfailed", (r) => errors.push("requestfailed: " + r.url().slice(0, 120) + " " + (r.failure() && r.failure().errorText)));
  await p.goto(url, { waitUntil: "networkidle", timeout: 90000 });
  await p.waitForTimeout(3500);
  return { ctx, p, errors };
}
const tabs = ["overview", "price", "tax", "burns", "supply", "validators", "staking", "treasury", "defi", "activity", "chain", "alerts"];
for (const width of [1440, 390]) {
  for (const t of tabs) {
    const { ctx, p, errors } = await open(width, base + "#" + t);
    const ov = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    const file = tag + t + "-" + width + ".png";
    await p.screenshot({ path: out + file, fullPage: true });
    report.push({ file, errors, overflow: ov.sw > ov.cw + 1 ? ov : null });
    await ctx.close();
  }
  for (const t of tabs) {
    const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 1000 }, isMobile: width < 600 });
    const p = await ctx.newPage();
    const errors = [];
    p.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text().slice(0, 200)); });
    p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
    await p.setContent('<body style="margin:0;background:#050505"><iframe src="' + base + "?embed=1#" + t + '" style="border:0;width:100vw;height:100vh;display:block"></iframe></body>');
    await p.waitForTimeout(7000);
    const f = p.frames().find((fr) => fr.url().includes("embed=1"));
    const info = f ? await f.evaluate(() => ({ embed: document.documentElement.classList.contains("embed"), topbar: getComputedStyle(document.querySelector(".topbar") || document.body).display, open: !!document.querySelector(".embed-open"), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, ext: [...document.querySelectorAll("a[href^='http']")].every((a) => a.target === "_blank") })) : null;
    const file = tag + "embed-" + t + "-" + width + ".png";
    await p.screenshot({ path: out + file });
    report.push({ file, errors, info, overflow: info && info.sw > info.cw + 1 ? info : null });
    await ctx.close();
  }
}
await browser.close();
for (const r of report) console.log(JSON.stringify(r));
const bad = report.filter((r) => r.errors.length || r.overflow);
console.log(bad.length ? "ISSUES " + bad.length : "ALL OK");
