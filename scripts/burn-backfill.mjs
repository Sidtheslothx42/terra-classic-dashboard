// Backfill of burns sent to the Terra Classic burn module
// (terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu) from the public tx index, which starts
// at block 30,522,054 (23 Sep 2026 UTC). Writes data/burns-daily.json.
// Run: node scripts/burn-backfill.mjs
import fs from "fs";

const RPCS = ["https://terra-classic-rpc.publicnode.com", "https://rpc.terra-classic.hexxagon.io"];
const BURN = "terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu";
const FEE_COLLECTOR = "terra17xpfvakm2amg962yls6f84z3kell8c5lkaeqfa";
const OUT = new URL("../data/burns-daily.json", import.meta.url);

async function getJson(url, timeoutMs = 60000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}

async function rpc(path) {
  let err;
  for (const base of RPCS) {
    try { const j = await getJson(base + path); if (j.error) throw new Error(JSON.stringify(j.error)); return j.result; }
    catch (e) { err = e; }
  }
  throw err;
}

async function searchPage(page) {
  const q = encodeURIComponent(JSON.stringify("transfer.recipient='" + BURN + "'"));
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await rpc("/tx_search?query=" + q + "&per_page=100&page=" + page + "&order_by=%22asc%22");
    } catch (e) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      if (attempt === 4) throw e;
    }
  }
}

function coins(amount) {
  const out = {};
  for (const part of String(amount || "").split(",")) {
    const m = part.match(/^([0-9.]+)([a-zA-Z0-9/]+)$/);
    if (!m) continue;
    const v = m[1].split(".")[0];
    out[m[2]] = (out[m[2]] || 0n) + BigInt(v);
  }
  return out;
}

const byHeight = new Map();
function add(height, kind, c) {
  let h = byHeight.get(height);
  if (!h) { h = { tax: {}, direct: {}, n: 0 }; byHeight.set(height, h); }
  const dst = h[kind];
  for (const [d, v] of Object.entries(c)) dst[d] = (dst[d] || 0n) + v;
  h.n++;
}

const first = await searchPage(1);
const total = Number(first.total_count);
const pages = Math.ceil(total / 100);
console.log("burn txs", total, "pages", pages);

function ingest(res) {
  for (const t of res.txs || []) {
    if (t.tx_result.code !== 0) continue;
    const height = Number(t.height);
    for (const e of t.tx_result.events || []) {
      if (e.type !== "transfer") continue;
      const a = {};
      for (const x of e.attributes) a[x.key] = x.value;
      if (a.recipient !== BURN) continue;
      add(height, a.sender === FEE_COLLECTOR ? "tax" : "direct", coins(a.amount));
    }
  }
}
ingest(first);
let done = 1;
const queue = [];
for (let p = 2; p <= pages; p++) queue.push(p);
async function worker() {
  while (queue.length) {
    const p = queue.shift();
    ingest(await searchPage(p));
    done++;
    if (done % 100 === 0) console.log("pages", done, "/", pages);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

const heights = [...byHeight.keys()].sort((a, b) => a - b);
const status = await rpc("/status");
const latest = Number(status.sync_info.latest_block_height);
const earliest = Number(status.sync_info.earliest_block_height);
const samples = [];
const sampleHeights = [];
for (let h = earliest; h <= latest; h += 2000) sampleHeights.push(h);
sampleHeights.push(latest);
async function blockTime(h) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try { const r = await rpc("/block?height=" + h); return r.block.header.time; }
    catch (e) { await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); }
  }
  throw new Error("block " + h);
}
{
  const q = sampleHeights.slice();
  async function w() { while (q.length) { const h = q.shift(); samples.push([h, Date.parse(await blockTime(h))]); } }
  await Promise.all(Array.from({ length: 6 }, w));
}
samples.sort((a, b) => a[0] - b[0]);
function timeOf(h) {
  let lo = 0, hi = samples.length - 1;
  if (h <= samples[0][0]) return samples[0][1];
  if (h >= samples[hi][0]) return samples[hi][1];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (samples[mid][0] <= h) lo = mid; else hi = mid; }
  const [h0, t0] = samples[lo], [h1, t1] = samples[hi];
  return t0 + ((h - h0) / (h1 - h0)) * (t1 - t0);
}

const days = new Map();
const toLunc = (v) => Number(v) / 1e6;
for (const h of heights) {
  const day = new Date(timeOf(h)).toISOString().slice(0, 10);
  let d = days.get(day);
  if (!d) { d = { d: day, taxLunc: 0n, taxUstc: 0n, directLunc: 0n, directUstc: 0n, other: {}, n: 0, fromHeight: h, toHeight: h }; days.set(day, d); }
  const x = byHeight.get(h);
  d.taxLunc += x.tax.uluna || 0n; d.taxUstc += x.tax.uusd || 0n;
  d.directLunc += x.direct.uluna || 0n; d.directUstc += x.direct.uusd || 0n;
  for (const k of ["tax", "direct"]) for (const [den, v] of Object.entries(x[k])) if (den !== "uluna" && den !== "uusd") d.other[den] = (d.other[den] || 0n) + v;
  d.n += x.n;
  d.toHeight = h;
}
const rows = [...days.values()].sort((a, b) => a.d.localeCompare(b.d)).map((d) => ({
  d: d.d,
  taxLunc: toLunc(d.taxLunc), taxUstc: toLunc(d.taxUstc),
  directLunc: toLunc(d.directLunc), directUstc: toLunc(d.directUstc),
  n: d.n, fromHeight: d.fromHeight, toHeight: d.toHeight,
  other: Object.fromEntries(Object.entries(d.other).map(([k, v]) => [k, Number(v) / 1e6])),
}));
const firstBlockTime = await blockTime(earliest);
const out = {
  source: "columbus-5 tx index (transfer.recipient = burn module), public RPC",
  burnModule: BURN,
  indexStart: { height: earliest, time: firstBlockTime },
  lastHeight: heights[heights.length - 1],
  lastHeightTime: new Date(timeOf(heights[heights.length - 1])).toISOString(),
  txCount: total,
  generatedAt: new Date().toISOString(),
  note: "Day assignment uses block heights interpolated between sampled block times (every 2,000 blocks); boundary transactions can fall on the neighbouring UTC day.",
  days: rows,
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.log("days", rows.length, "first", JSON.stringify(rows[0]), "last", JSON.stringify(rows[rows.length - 1]));
