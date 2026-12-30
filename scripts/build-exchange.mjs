// Exchange flows: LUNC and USTC transfers into and out of publicly confirmed Binance wallets.
// Incremental: data/exchange-events.json keeps scanned transfers; data/exchange-flows.json is the published summary.
import fs from "fs";
const DATA = new URL("../data/", import.meta.url);
const RPCS = ["https://terra-classic-rpc.publicnode.com", "https://terra-classic-rpc.hexxagon.io"];
const LCDS = ["https://terra-classic-lcd.publicnode.com", "https://lcd.terra-classic.hexxagon.io"];
const EXCHANGES = [
  { addr: "terra1lsmt5a8vqqus5fwslx8pyyemgjtg4y6uvj5ry9", name: "Binance", role: "cold wallet", source: "Terra Classic governance proposal #12239 (Software Upgrade v4.2.0), which adds this address as the new Binance cold wallet", sourceUrl: "https://finder.terraclassic.community/columbus-5/gov/12239" },
  { addr: "terra1tf9mt0tt84mn26zccazpeduf7axvw6a7yy9u7x", name: "Binance", role: "hot wallet", source: "Terra Classic governance proposal #12239 (Software Upgrade v4.2.0), which adds this address as the new Binance hot wallet", sourceUrl: "https://finder.terraclassic.community/columbus-5/gov/12239" },
  { addr: "terra18vnrzlzm2c4xfsx382pj2xndqtt00rvhu24sqe", name: "Binance", role: "burn wallet (older)", source: "lunc.asia, Binance LUNC Burn: names this wallet as the Binance burn wallet", sourceUrl: "https://lunc.asia/binance-lunc-burn" },
];
const SET = new Set(EXCHANGES.map((e) => e.addr));
const BURN = "terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu";
const LOOKBACK_DAYS = 31;
const log = (...a) => console.log(new Date().toISOString(), ...a);
const read = (n, fb) => { try { return JSON.parse(fs.readFileSync(new URL(n, DATA), "utf8")); } catch (e) { return fb; } };
const write = (n, v) => fs.writeFileSync(new URL(n, DATA), JSON.stringify(v));
const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error(url + " " + r.status);
  return r.json();
}
async function rpc(path) {
  let err;
  for (const b of RPCS) for (let a = 0; a < 3; a++) {
    try { const j = await getJson(b + path); if (j.error) throw new Error(JSON.stringify(j.error)); return j.result; } catch (e) { err = e; await sleep(800 * (a + 1)); }
  }
  throw err;
}
async function lcd(path) {
  let err;
  for (const b of LCDS) { try { return await getJson(b + path); } catch (e) { err = e; } }
  throw err;
}
function attrs(e) {
  const o = {};
  for (const a of e.attributes || []) {
    const k = /^[a-z_]+$/.test(a.key) ? a.key : Buffer.from(a.key, "base64").toString();
    const v = /^[a-z_]+$/.test(a.key) ? a.value : Buffer.from(a.value || "", "base64").toString();
    if (o[k] == null) o[k] = v;
  }
  return o;
}
function coins(s, denom) {
  let t = 0;
  for (const part of String(s || "").split(",")) { const m = part.match(/^([0-9.]+)([a-z/]+)$/); if (m && m[2] === denom) t += Number(m[1]); }
  return t / 1e6;
}
async function latestHeight() { return Number((await rpc("/status")).sync_info.latest_block_height); }
async function heightAtTime(target, hi) {
  let lo = hi - 1200000;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const b = await lcd("/cosmos/base/tendermint/v1beta1/blocks/" + mid);
    const t = Date.parse(b.block.header.time);
    if (t < target) lo = mid + 1; else hi = mid;
  }
  return lo;
}
async function blockTime(h) {
  const b = await lcd("/cosmos/base/tendermint/v1beta1/blocks/" + h);
  return Date.parse(b.block.header.time);
}
async function main() {
  const db = read("exchange-events.json", { lastHeight: 0, events: [], times: {} });
  const latest = await latestHeight();
  if (!db.lastHeight) db.lastHeight = (await heightAtTime(Date.now() - LOOKBACK_DAYS * 86400e3, latest)) - 1;
  const seen = new Set(db.events.map((e) => e.k));
  let maxH = db.lastHeight;
  for (const ex of EXCHANGES) {
    for (const key of ["transfer.recipient", "transfer.sender"]) {
      let page = 1, stop = false;
      while (!stop) {
        const q = encodeURIComponent(JSON.stringify(key + "='" + ex.addr + "'"));
        const res = await rpc("/tx_search?query=" + q + "&per_page=100&page=" + page + "&order_by=%22desc%22");
        const txs = res.txs || [];
        if (!txs.length) break;
        for (const t of txs) {
          const h = Number(t.height);
          if (h <= db.lastHeight) { stop = true; continue; }
          if (h > maxH) maxH = h;
          if (t.tx_result.code !== 0) continue;
          let i = 0;
          for (const e of t.tx_result.events || []) {
            if (e.type !== "transfer") continue;
            const a = attrs(e);
            const idx = i++;
            const from = a.sender, to = a.recipient;
            const inSet = SET.has(to), outSet = SET.has(from);
            if (!inSet && !outSet) continue;
            if (inSet && outSet) continue; // internal move between exchange wallets
            const lunc = coins(a.amount, "uluna"), ustc = coins(a.amount, "uusd");
            if (!lunc && !ustc) continue;
            const k = t.hash.slice(0, 10) + ":" + idx + ":" + (inSet ? "i" : "o");
            if (seen.has(k)) continue;
            seen.add(k);
            db.events.push({ k, h, hash: t.hash, ex: inSet ? to : from, dir: inSet ? "in" : "out", cp: inSet ? from : to, lunc, ustc, burn: (inSet ? from : to) === BURN });
          }
        }
        if (page * 100 >= Number(res.total_count)) break;
        page++;
      }
    }
  }
  db.lastHeight = maxH;
  // block times, cached
  const hs = [...new Set(db.events.map((e) => e.h))].filter((h) => !db.times[h]);
  for (let i = 0; i < hs.length; i += 8) {
    await Promise.all(hs.slice(i, i + 8).map(async (h) => { try { db.times[h] = await blockTime(h); } catch (e) {} }));
  }
  const cutoff = Date.now() - (LOOKBACK_DAYS + 1) * 86400e3;
  db.events = db.events.filter((e) => db.times[e.h] && db.times[e.h] >= cutoff);
  for (const h of Object.keys(db.times)) if (Number(h) < Math.min(...db.events.map((e) => e.h), Infinity)) delete db.times[h];
  write("exchange-events.json", db);

  const now = Date.now();
  const evs = db.events.map((e) => ({ ...e, t: db.times[e.h] }));
  const win = (hours) => {
    const xs = evs.filter((e) => e.t >= now - hours * 3600e3);
    const sum = (dir, k) => xs.filter((e) => e.dir === dir).reduce((s, e) => s + e[k], 0);
    const perWallet = EXCHANGES.map((x) => {
      const ys = xs.filter((e) => e.ex === x.addr);
      const s = (dir, k) => ys.filter((e) => e.dir === dir).reduce((t, e) => t + e[k], 0);
      return { addr: x.addr, luncIn: s("in", "lunc"), luncOut: s("out", "lunc"), ustcIn: s("in", "ustc"), ustcOut: s("out", "ustc"), n: ys.length };
    });
    return { luncIn: sum("in", "lunc"), luncOut: sum("out", "lunc"), luncNet: sum("in", "lunc") - sum("out", "lunc"), ustcIn: sum("in", "ustc"), ustcOut: sum("out", "ustc"), ustcNet: sum("in", "ustc") - sum("out", "ustc"), transfers: xs.length, perWallet };
  };
  const daily = {};
  for (const e of evs) {
    const d = new Date(e.t).toISOString().slice(0, 10);
    daily[d] = daily[d] || { d, luncIn: 0, luncOut: 0, ustcIn: 0, ustcOut: 0 };
    daily[d][e.dir === "in" ? "luncIn" : "luncOut"] += e.lunc;
    daily[d][e.dir === "in" ? "ustcIn" : "ustcOut"] += e.ustc;
  }
  const balances = [];
  for (const x of EXCHANGES) {
    try {
      const b = await lcd("/cosmos/bank/v1beta1/balances/" + x.addr);
      const g = (dn) => Number(((b.balances || []).find((c) => c.denom === dn) || {}).amount || 0) / 1e6;
      balances.push({ addr: x.addr, lunc: g("uluna"), ustc: g("uusd") });
    } catch (e) {}
  }
  const large = evs.filter((e) => e.lunc >= 50e6 || e.ustc >= 100e3).sort((a, b) => b.t - a.t).slice(0, 60)
    .map((e) => ({ t: new Date(e.t).toISOString(), hash: e.hash, ex: e.ex, dir: e.dir, cp: e.cp, lunc: e.lunc, ustc: e.ustc, burn: e.burn }));
  const recent = evs.slice().sort((a, b) => b.t - a.t).slice(0, 40).map((e) => ({ t: new Date(e.t).toISOString(), hash: e.hash, ex: e.ex, dir: e.dir, cp: e.cp, lunc: e.lunc, ustc: e.ustc, burn: e.burn }));
  write("exchange-flows.json", {
    generatedAt: new Date().toISOString(),
    lastHeight: db.lastHeight,
    exchanges: EXCHANGES,
    balances,
    windows: { h24: win(24), d7: win(24 * 7), d30: win(24 * 30) },
    daily: Object.values(daily).sort((a, b) => a.d.localeCompare(b.d)),
    large,
    recent,
    note: "Transfers into (inflow) and out of (outflow) Binance wallets confirmed by public sources. Moves between the listed Binance wallets are excluded. Net = inflow − outflow; positive means LUNC moved onto the exchange.",
  });
  log("exchange events", db.events.length, "last", db.lastHeight);
}
main().catch((e) => { console.error(e); process.exit(1); });
