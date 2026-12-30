// Ecosystem snapshot for the Terra Classic dashboard: community pool holdings (all denoms, USD),
// treasury history and spends, DefiLlama TVL / DEX volume / protocols, stablecoin (USTC) view,
// oracle pool and oracle-vs-market rates, daily tx counts, IBC flows by counterparty, top tokens by liquidity.
// Read-only. Run: node scripts/build-ecosystem.mjs
import fs from "fs";

const LCDS = ["https://terra-classic-lcd.publicnode.com", "https://lcd.terra-classic.hexxagon.io"];
const RPCS = ["https://terra-classic-rpc.publicnode.com", "https://rpc.terra-classic.hexxagon.io"];
const ORACLE = "terra1jgp27m8fykex4e4jtt0l7ze8q528ux2lh4zh0f";
const DATA = new URL("../data/", import.meta.url);
const readJson = (n, fb) => { try { return JSON.parse(fs.readFileSync(new URL(n, DATA), "utf8")); } catch (e) { return fb; } };
const writeJson = (n, v) => fs.writeFileSync(new URL(n, DATA), JSON.stringify(v));
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function getJson(url, timeoutMs = 30000, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json", ...headers } });
    if (!res.ok) { const e = new Error("HTTP " + res.status + " " + url); e.status = res.status; throw e; }
    return await res.json();
  } finally { clearTimeout(t); }
}
async function lcd(path, height) {
  let err;
  for (const base of LCDS) {
    for (let a = 0; a < 2; a++) {
      try { return await getJson(base + path, 30000, height ? { "x-cosmos-block-height": String(height) } : {}); }
      catch (e) { err = e; if (e.status && e.status < 500 && e.status !== 429) break; }
    }
  }
  throw err;
}
async function rpc(path) {
  let err;
  for (const base of RPCS) {
    for (let a = 0; a < 3; a++) {
      try { const j = await getJson(base + path, 60000); if (j.error) throw new Error(JSON.stringify(j.error)); return j.result; }
      catch (e) { err = e; await new Promise((r) => setTimeout(r, 700 * (a + 1))); }
    }
  }
  throw err;
}
async function pool(items, n, fn) {
  const q = items.slice();
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) { const x = q.shift(); await fn(x); } }));
}
const r6 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 1e6) / 1e6);

// ---------- token metadata ----------
const FIAT = { uaud: "AUD", ucad: "CAD", uchf: "CHF", ucny: "CNY", udkk: "DKK", ueur: "EUR", ugbp: "GBP", uhkd: "HKD", uidr: "IDR", uinr: "INR", ujpy: "JPY", ukrw: "KRW", umnt: "MNT", umyr: "MYR", unok: "NOK", uphp: "PHP", usdr: "SDR", usek: "SEK", usgd: "SGD", uthb: "THB", utwd: "TWD" };
// base denom -> { symbol, decimals, llama: coins.llama.fi key }
const BASE = {
  uluna: { symbol: "LUNC", decimals: 6, llama: "coingecko:terra-luna" },
  uusd: { symbol: "USTC", decimals: 6, llama: "coingecko:terrausd" },
  uosmo: { symbol: "OSMO", decimals: 6, llama: "coingecko:osmosis" },
  uatom: { symbol: "ATOM", decimals: 6, llama: "coingecko:cosmos" },
  uusdc: { symbol: "USDC", decimals: 6, llama: "coingecko:usd-coin" },
  uusdt: { symbol: "USDT", decimals: 6, llama: "coingecko:tether" },
  uscrt: { symbol: "SCRT", decimals: 6, llama: "coingecko:secret" },
  uwhale: { symbol: "WHALE", decimals: 6, llama: "coingecko:whale" },
  ukuji: { symbol: "KUJI", decimals: 6, llama: "coingecko:kujira" },
  ujuno: { symbol: "JUNO", decimals: 6, llama: "coingecko:juno-network" },
  "wbnb-wei": { symbol: "BNB", decimals: 18, llama: "coingecko:binancecoin" },
  uakt: { symbol: "AKT", decimals: 6, llama: "coingecko:akash-network" },
  ustars: { symbol: "STARS", decimals: 6, llama: "coingecko:stargaze" },
  inj: { symbol: "INJ", decimals: 18, llama: "coingecko:injective-protocol" },
  uinj: { symbol: "INJ", decimals: 6, llama: "coingecko:injective-protocol" },
  axlusdc: { symbol: "axlUSDC", decimals: 6, llama: "coingecko:usd-coin" },
  "0x45804880de22913dafe09f4980848ece6ecbaf78": { symbol: "PAXG", decimals: 18, llama: "coingecko:pax-gold" },
  "gravity0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48": { symbol: "USDC (Gravity)", decimals: 6, llama: "coingecko:usd-coin" },
  "gravity0xdAC17F958D2ee523a2206206994597C13D831ec7": { symbol: "USDT (Gravity)", decimals: 6, llama: "coingecko:tether" },
  "gravity0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2": { symbol: "WETH (Gravity)", decimals: 18, llama: "coingecko:ethereum" },
};
const EVM = {
  "0xa00c59ff5a080d2b954d0c75e46e22a0c371235a": { symbol: "POL (Polygon)", decimals: 18, llama: "coingecko:polygon-ecosystem-token" },
  "0x45804880de22913dafe09f4980848ece6ecbaf78": { symbol: "PAXG", decimals: 18, llama: "coingecko:pax-gold" },
};

async function cw20List() {
  try {
    const j = await getJson("https://assets.terra.money/cw20/tokens.json");
    return j.classic || {};
  } catch (e) { return {}; }
}

async function describeDenom(denom, cw20, cache) {
  if (cache[denom]) return cache[denom];
  let info;
  if (denom === "uluna") info = { symbol: "LUNC", decimals: 6, kind: "native", ...BASE.uluna };
  else if (denom === "uusd") info = { symbol: "USTC", decimals: 6, kind: "native", ...BASE.uusd };
  else if (FIAT[denom]) info = { symbol: FIAT[denom], decimals: 6, kind: "native", fiat: FIAT[denom] };
  else if (denom.startsWith("ibc/")) {
    try {
      const t = await lcd("/ibc/apps/transfer/v1/denoms/" + denom.slice(4));
      const base = t.denom.base;
      const path = (t.denom.trace || []).map((x) => x.channel_id).join(" › ");
      let meta = BASE[base];
      if (!meta && /^(erc20:|cw20:)/.test(base)) meta = EVM[base.split(":")[1].toLowerCase()];
      if (!meta && base.startsWith("cw20:")) {
        const c = cw20[base.slice(5)];
        if (c) meta = { symbol: c.symbol, decimals: c.decimals == null ? 6 : c.decimals };
      }
      if (!meta && base.startsWith("factory/")) meta = { symbol: base.split("/").pop().toUpperCase(), decimals: 6 };
      info = { symbol: meta ? meta.symbol : base.length > 22 ? base.slice(0, 10) + "…" + base.slice(-6) : base, decimals: meta ? meta.decimals : 6, llama: meta && meta.llama, kind: "ibc", base, path, known: !!meta };
    } catch (e) {
      info = { symbol: denom.slice(0, 12) + "…", decimals: 6, kind: "ibc", known: false };
    }
  } else if (denom.startsWith("cw20:") || denom.startsWith("terra1")) {
    const addr = denom.replace("cw20:", "");
    const c = cw20[addr];
    info = { symbol: c ? c.symbol : null, decimals: c && c.decimals != null ? c.decimals : 6, kind: "cw20" };
    if (!info.symbol) {
      // Not in the Terra assets list: read symbol and decimals from the token contract itself.
      try {
        const t = await lcd("/cosmwasm/wasm/v1/contract/" + addr + "/smart/" + Buffer.from(JSON.stringify({ token_info: {} })).toString("base64"));
        if (t.data && t.data.symbol) { info.symbol = t.data.symbol; if (t.data.decimals != null) info.decimals = t.data.decimals; info.name = t.data.name; }
      } catch (e) {}
    }
    if (!info.symbol) info.symbol = denom.slice(0, 12) + "…";
  } else info = { symbol: denom, decimals: 6, kind: "other" };
  cache[denom] = info;
  return info;
}

async function llamaPrices(keys) {
  const out = {};
  const ks = [...new Set(keys.filter(Boolean))];
  if (!ks.length) return out;
  try {
    const j = await getJson("https://coins.llama.fi/prices/current/" + ks.join(","));
    for (const [k, v] of Object.entries(j.coins || {})) out[k] = v.price;
  } catch (e) { log("llama prices failed", e.message); }
  return out;
}

async function fxRates() {
  try { const j = await getJson("https://open.er-api.com/v6/latest/USD"); return { rates: j.rates || {}, updated: j.time_last_update_utc }; }
  catch (e) { return { rates: {}, updated: null }; }
}

// ---------- treasury ----------
async function treasury(ctx) {
  const cp = await lcd("/cosmos/distribution/v1beta1/community_pool");
  const rows = [];
  for (const c of cp.pool) {
    const m = await describeDenom(c.denom, ctx.cw20, ctx.denomCache);
    const amount = Number(c.amount) / 10 ** m.decimals;
    let usd = null, priceUsd = null;
    if (m.fiat) { const fx = ctx.fx.rates[m.fiat]; if (fx) { priceUsd = 1 / fx; usd = amount / fx; } }
    else if (m.llama && ctx.prices[m.llama] != null) { priceUsd = ctx.prices[m.llama]; usd = amount * priceUsd; }
    rows.push({ denom: c.denom, symbol: m.symbol, kind: m.kind, base: m.base || null, path: m.path || null, amount: r6(amount), priceUsd: priceUsd == null ? null : Number(priceUsd.toPrecision(6)), usd: usd == null ? null : Math.round(usd * 100) / 100 });
  }
  rows.sort((a, b) => (b.usd || 0) - (a.usd || 0) || b.amount - a.amount);
  const totalUsd = rows.reduce((s, x) => s + (x.usd || 0), 0);
  const priced = rows.filter((x) => x.usd != null).length;

  // spends: passed community pool spend proposals
  const spends = [];
  try {
    const j = await lcd("/cosmos/gov/v1/proposals?pagination.limit=150&pagination.reverse=true");
    for (const p of j.proposals) {
      for (const m of p.messages || []) {
        let sp = null;
        if (m["@type"] === "/cosmos.distribution.v1beta1.MsgCommunityPoolSpend") sp = m;
        else if (m.content && /CommunityPoolSpendProposal/.test(m.content["@type"] || "")) sp = m.content;
        if (!sp) continue;
        const amts = [];
        for (const a of sp.amount || []) {
          const md = await describeDenom(a.denom, ctx.cw20, ctx.denomCache);
          amts.push({ symbol: md.symbol, amount: r6(Number(a.amount) / 10 ** md.decimals) });
        }
        spends.push({ id: Number(p.id), title: p.title || sp.title || "", status: p.status.replace("PROPOSAL_STATUS_", "").toLowerCase(), end: p.voting_end_time, recipient: sp.recipient, amounts: amts });
        break;
      }
    }
  } catch (e) { log("spends failed", e.message); }
  return { holdings: rows, totalUsd: Math.round(totalUsd), priced, denoms: rows.length, spends: spends.slice(0, 20) };
}

// treasury history: value of pool LUNC + USTC at past heights using hourly price history
async function treasuryHistory(ctx) {
  const hist = readJson("treasury-history.json", { points: [] });
  const prices = readJson("prices.json", { points: [] }).points || [];
  const priceAt = (t, idx) => {
    if (!prices.length) return null;
    let best = null;
    for (const p of prices) { if (best == null || Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p; }
    return best ? best[idx] : null;
  };
  const chainHist = readJson("history.json", { points: [] }).points || [];
  const have = new Set(hist.points.map((p) => p.h));
  for (const p of chainHist) {
    if (have.has(p.h)) continue;
    const t = Date.parse(p.t);
    hist.points.push({ t: p.t, h: p.h, lunc: p.community, ustc: p.communityUstc, src: "chain-history" });
    have.add(p.h);
  }
  // older daily samples from the archive node, back to ~120 days or until pruned
  if (!hist.archiveDone) {
    const latest = ctx.latest;
    const step = 14400;
    let fails = 0;
    for (let h = latest.height - step; h > latest.height - step * 120 && fails < 2; h -= step) {
      if (have.has(h)) continue;
      try {
        const [hdr, cp] = await Promise.all([
          lcd("/cosmos/base/tendermint/v1beta1/blocks/" + h),
          lcd("/cosmos/distribution/v1beta1/community_pool", h),
        ]);
        const amt = (d) => { const c = cp.pool.find((x) => x.denom === d); return c ? Number(c.amount) / 1e6 : 0; };
        hist.points.push({ t: hdr.block.header.time, h, lunc: amt("uluna"), ustc: amt("uusd"), src: "archive" });
        have.add(h);
        fails = 0;
      } catch (e) { fails++; }
    }
    hist.archiveDone = fails >= 2 || true;
  }
  hist.points.sort((a, b) => a.h - b.h);
  for (const p of hist.points) {
    const t = Date.parse(p.t);
    const lp = priceAt(t, 1);
    if (lp != null) p.luncUsd = Math.round(p.lunc * lp);
    if (p.usdTotal == null && p.luncUsd != null) p.usdApprox = p.luncUsd; // LUNC share; USTC priced separately below
  }
  // current point carries the full all-denom USD total
  const cur = hist.points.find((p) => p.h === ctx.latest.height);
  if (cur) cur.usdTotal = ctx.treasuryUsd;
  else hist.points.push({ t: ctx.latest.time, h: ctx.latest.height, lunc: ctx.cpLunc, ustc: ctx.cpUstc, usdTotal: ctx.treasuryUsd, src: "snapshot" });
  // keep ~400 days
  const cutoff = Date.now() - 400 * 86400e3;
  hist.points = hist.points.filter((p) => Date.parse(p.t) >= cutoff);
  hist.updatedAt = new Date().toISOString();
  writeJson("treasury-history.json", hist);
  return hist;
}

// ---------- DeFi ----------
async function defi() {
  const out = { source: "DefiLlama" };
  try {
    const [chains, hist, protocols] = await Promise.all([
      getJson("https://api.llama.fi/v2/chains"),
      getJson("https://api.llama.fi/v2/historicalChainTvl/Terra%20Classic"),
      getJson("https://api.llama.fi/protocols"),
    ]);
    const c = chains.find((x) => x.name === "Terra Classic");
    out.tvl = c ? c.tvl : null;
    const cutoff = Date.now() / 1000 - 366 * 86400;
    out.series = hist.filter((x) => x.date >= cutoff).map((x) => [x.date * 1000, Math.round(x.tvl)]);
    const at = (daysAgo) => { const target = Date.now() / 1000 - daysAgo * 86400; let best = null; for (const x of hist) if (best == null || Math.abs(x.date - target) < Math.abs(best.date - target)) best = x; return best ? best.tvl : null; };
    const t7 = at(7), t30 = at(30);
    out.change7d = out.tvl && t7 ? (out.tvl / t7 - 1) * 100 : null;
    out.change30d = out.tvl && t30 ? (out.tvl / t30 - 1) * 100 : null;
    const rows = protocols.filter((p) => p.category !== "CEX" && ((p.chainTvls || {})["Terra Classic"] > 0 || (p.chainTvls || {})["Terra"] > 0))
      .map((p) => ({ name: p.name, category: p.category, tvl: (p.chainTvls || {})["Terra Classic"] || (p.chainTvls || {})["Terra"] || 0, change1d: p.change_1d ?? null, change7d: p.change_7d ?? null, url: p.url || null }))
      .filter((p) => p.tvl > 1).sort((a, b) => b.tvl - a.tvl);
    const sum = rows.reduce((s, p) => s + p.tvl, 0) || 1;
    out.protocols = rows.map((p) => ({ ...p, tvl: Math.round(p.tvl), share: p.tvl / sum }));
  } catch (e) { log("defi failed", e.message); }
  try {
    const d = await getJson("https://api.llama.fi/overview/dexs/Terra%20Classic?excludeTotalDataChartBreakdown=true");
    const cutoff = Date.now() / 1000 - 366 * 86400;
    out.dex = {
      total24h: d.total24h ?? null, total7d: d.total7d ?? null, total30d: d.total30d ?? null, change7d: d.change_7d ?? null,
      series: (d.totalDataChart || []).filter((x) => x[0] >= cutoff).map((x) => [x[0] * 1000, Math.round(x[1])]),
      protocols: (d.protocols || []).map((p) => ({ name: p.name, total24h: p.total24h ?? null, total7d: p.total7d ?? null, total30d: p.total30d ?? null })).sort((a, b) => (b.total30d || 0) - (a.total30d || 0)),
    };
  } catch (e) { log("dex volume failed", e.message); }
  try {
    const f = await getJson("https://api.llama.fi/overview/fees/Terra%20Classic?excludeTotalDataChart=true");
    out.fees = { total24h: f.total24h ?? null, total7d: f.total7d ?? null, total30d: f.total30d ?? null };
  } catch (e) { /* optional */ }
  return out;
}

// ---------- oracle ----------
async function oracle(ctx) {
  const [bal, rates] = await Promise.all([lcd("/cosmos/bank/v1beta1/balances/" + ORACLE), lcd("/terra/oracle/v1beta1/denoms/exchange_rates")]);
  const pool = [];
  for (const c of bal.balances) {
    const m = await describeDenom(c.denom, ctx.cw20, ctx.denomCache);
    const amount = Number(c.amount) / 10 ** m.decimals;
    let usd = null;
    if (m.fiat) { const fx = ctx.fx.rates[m.fiat]; if (fx) usd = amount / fx; }
    else if (m.llama && ctx.prices[m.llama] != null) usd = amount * ctx.prices[m.llama];
    pool.push({ denom: c.denom, symbol: m.symbol, amount: r6(amount), usd: usd == null ? null : Math.round(usd * 100) / 100 });
  }
  pool.sort((a, b) => (b.usd || 0) - (a.usd || 0));
  const list = rates.exchange_rates || [];
  const usdRate = list.find((x) => x.denom === "uusd");
  const luncUsdOracle = usdRate ? Number(usdRate.amount) : null;
  const rows = [];
  for (const x of list) {
    const perLunc = Number(x.amount); // foreign units per 1 LUNC
    let market = null, label = null;
    if (x.denom === "uusd") { market = ctx.luncUsd; label = "USD"; }
    else if (FIAT[x.denom]) {
      const fx = ctx.fx.rates[FIAT[x.denom]];
      if (fx && ctx.luncUsd) market = ctx.luncUsd * fx;
      label = FIAT[x.denom];
    } else if (x.denom === "uluna") { market = 1; label = "LUNC"; }
    rows.push({ denom: x.denom, symbol: label || x.denom, oracle: perLunc, market, diff: market && perLunc ? perLunc / market - 1 : null });
  }
  return {
    pool, poolUsd: Math.round(pool.reduce((s, x) => s + (x.usd || 0), 0)),
    luncUsdOracle, rates: rows, fxUpdated: ctx.fx.updated,
  };
}

// ---------- activity: daily tx counts from block metadata ----------
async function activity(ctx) {
  const db = readJson("activity-daily.json", { days: {}, scannedTo: 0, blocksPerDay: null });
  const latest = ctx.latest.height;
  const status = await rpc("/status");
  const earliest = Number(status.sync_info.earliest_block_height);
  const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
  // estimate blocks per day from latest vs 1 day back
  const back = Math.max(earliest, latest - 14400);
  const hb = await rpc("/block?height=" + back);
  const bpd = Math.round(((latest - back) / ((Date.parse(ctx.latest.time) - Date.parse(hb.block.header.time)) / 86400e3)));
  db.blocksPerDay = bpd;
  const wantFrom = Math.max(earliest, latest - bpd * 31);
  let from = db.scannedTo ? db.scannedTo + 1 : wantFrom;
  if (from < wantFrom) from = wantFrom;
  // re-scan the current partial day fully each run
  const today = dayOf(Date.now());
  if (db.days[today] && db.days[today].from) from = Math.min(from, db.days[today].from);
  if (db.days[today]) { db.days[today].txs = 0; db.days[today].blocks = 0; db.days[today].from = null; }
  const ranges = [];
  for (let h = from; h <= latest; h += 20) ranges.push([h, Math.min(h + 19, latest)]);
  let scanned = 0;
  await pool(ranges, 8, async ([a, b]) => {
    try {
      const r = await rpc("/blockchain?minHeight=" + a + "&maxHeight=" + b);
      for (const m of r.block_metas || []) {
        const h = Number(m.header.height);
        if (h < from || h > latest) continue;
        const d = dayOf(Date.parse(m.header.time));
        const x = db.days[d] || (db.days[d] = { txs: 0, blocks: 0, from: h, to: h });
        x.txs += Number(m.num_txs); x.blocks++;
        if (x.from == null || h < x.from) x.from = h;
        if (h > x.to) x.to = h;
        scanned++;
      }
    } catch (e) { /* leave gap; next run rescans from scannedTo */ }
  });
  db.scannedTo = latest;
  const cutoff = dayOf(Date.now() - 120 * 86400e3);
  for (const k of Object.keys(db.days)) if (k < cutoff) delete db.days[k];
  db.updatedAt = new Date().toISOString();
  db.note = "Transactions per UTC day counted from block metadata (num_txs) on the public RPC.";
  writeJson("activity-daily.json", db);
  log("activity: blocks scanned", scanned, "days", Object.keys(db.days).length);
  return db;
}

// ---------- IBC flows ----------
function attrs(e) { const a = {}; for (const x of e.attributes) a[x.key] = x.value; return a; }
async function channelChains() {
  const cache = readJson("ibc-channels.json", {});
  const all = [];
  let key = null;
  for (let i = 0; i < 10; i++) {
    const j = await lcd("/ibc/core/channel/v1/channels?pagination.limit=500" + (key ? "&pagination.key=" + encodeURIComponent(key) : ""));
    all.push(...j.channels);
    key = j.pagination && j.pagination.next_key;
    if (!key) break;
  }
  const todo = all.filter((c) => !cache[c.port_id + "/" + c.channel_id]);
  await pool(todo, 6, async (c) => {
    try {
      const j = await lcd("/ibc/core/channel/v1/channels/" + c.channel_id + "/ports/" + c.port_id + "/client_state");
      cache[c.port_id + "/" + c.channel_id] = (j.identified_client_state && j.identified_client_state.client_state && j.identified_client_state.client_state.chain_id) || "unknown";
    } catch (e) { /* retry next run */ }
  });
  writeJson("ibc-channels.json", cache);
  return cache;
}

async function fetchNew(query, afterHeight, onTx) {
  let page = 1, reached = false, maxH = afterHeight;
  while (!reached) {
    const res = await rpc("/tx_search?query=" + encodeURIComponent(JSON.stringify(query)) + "&per_page=100&page=" + page + "&order_by=%22desc%22");
    const txs = res.txs || [];
    if (!txs.length) break;
    for (const t of txs) {
      const h = Number(t.height);
      if (h <= afterHeight) { reached = true; continue; }
      if (t.tx_result.code !== 0) continue;
      onTx(t, h);
      if (h > maxH) maxH = h;
    }
    if (page * 100 >= Number(res.total_count)) break;
    page++;
  }
  return maxH;
}

async function ibcFlows(ctx) {
  const db = readJson("ibc-events.json", { out: [], in: [], lastOut: 0, lastIn: 0 });
  const chains = await channelChains();
  const seenOut = new Set(db.out.map((e) => e[5]));
  db.lastOut = await fetchNew("message.action='/ibc.applications.transfer.v1.MsgTransfer'", db.lastOut || 0, (t, h) => {
    for (const e of t.tx_result.events || []) {
      if (e.type !== "send_packet") continue;
      const a = attrs(e);
      let data = {};
      try { data = JSON.parse(Buffer.from(a.packet_data_hex || "", "hex").toString("utf8")); } catch (x) {}
      const k = t.hash.slice(0, 8) + ":" + (a.packet_sequence || "");
      if (seenOut.has(k)) continue;
      seenOut.add(k);
      db.out.push([h, a.packet_src_channel, data.denom || "", Number(data.amount || 0), data.sender || "", k]);
    }
  });
  const seenIn = new Set(db.in.map((e) => e[5]));
  db.lastIn = await fetchNew("recv_packet.packet_dst_channel EXISTS", db.lastIn || 0, (t, h) => {
    const evs = t.tx_result.events || [];
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      if (e.type !== "recv_packet") continue;
      const a = attrs(e);
      if (a.packet_dst_port !== "transfer") continue;
      let data = {};
      try { data = JSON.parse(Buffer.from(a.packet_data_hex || "", "hex").toString("utf8")); } catch (x) {}
      // success flag from the fungible_token_packet that follows
      let ok = true;
      for (let j = i + 1; j < evs.length && j < i + 4; j++) {
        if (evs[j].type === "fungible_token_packet") { const fa = attrs(evs[j]); if (fa.success && fa.success !== "true") ok = false; break; }
        if (evs[j].type === "recv_packet") break;
      }
      if (!ok) continue;
      const k = t.hash.slice(0, 8) + ":" + (a.packet_sequence || "") + ":" + a.packet_dst_channel;
      if (seenIn.has(k)) continue;
      seenIn.add(k);
      db.in.push([h, a.packet_dst_channel, data.denom || "", Number(data.amount || 0), data.receiver || "", k]);
    }
  });
  // block times: exact cache first, otherwise interpolate from sampled anchors (__anchors)
  const times = readJson("block-times.json", {});
  const anchors = times.__anchors || [];
  const interp = (h) => {
    if (!anchors.length) return null;
    if (h <= anchors[0][0]) return anchors[0][1];
    let lo = 0, hi = anchors.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (anchors[mid][0] < h) lo = mid + 1; else hi = mid; }
    if (anchors[lo][0] === h || lo === 0) return anchors[lo][1];
    const [h0, t0] = anchors[lo - 1], [h1, t1] = anchors[lo];
    return h > h1 ? t1 : t0 + ((h - h0) / (h1 - h0)) * (t1 - t0);
  };
  for (const e of [...db.out, ...db.in]) if (times[e[0]] == null) { const t = interp(e[0]); if (t != null) times[e[0]] = Math.round(t); }
  const keepFrom = Date.now() - 95 * 86400e3;
  db.out = db.out.filter((e) => times[e[0]] == null || times[e[0]] >= keepFrom);
  db.in = db.in.filter((e) => times[e[0]] == null || times[e[0]] >= keepFrom);
  writeJson("ibc-events.json", db);

  // resolve denom symbols for valuation
  const EVM_BASE = {
    "erc20:0xa00c59ff5a080d2b954d0c75e46e22a0c371235a": { symbol: "POL (Polygon)", decimals: 18, llama: "coingecko:polygon-ecosystem-token" },
    "erc20:0x45804880de22913dafe09f4980848ece6ecbaf78": { symbol: "PAXG", decimals: 18, llama: "coingecko:pax-gold" },
    "0x45804880de22913dafe09f4980848ece6ecbaf78": { symbol: "PAXG", decimals: 18, llama: "coingecko:pax-gold" },
  };
  const denomInfo = async (d, inbound, channel) => {
    // Packet denom is written from the sender's side. Strip trace prefixes to get the base denom.
    if (!d.includes("/") || d.startsWith("factory/")) {
      if (EVM_BASE[d.toLowerCase()]) return EVM_BASE[d.toLowerCase()];
      return describeDenom(d, ctx.cw20, ctx.denomCache);
    }
    const parts = d.split("/");
    let base = parts[parts.length - 1];
    if (parts.length >= 2 && parts[parts.length - 2] === "erc20") base = "erc20:" + base;
    if (EVM_BASE[base.toLowerCase()]) return EVM_BASE[base.toLowerCase()];
    if (base.startsWith("cw20:")) return describeDenom(base, ctx.cw20, ctx.denomCache);
    if (BASE[base]) return { ...BASE[base] };
    if (FIAT[base]) return { symbol: FIAT[base], decimals: 6, fiat: FIAT[base] };
    return { symbol: base.length > 20 ? base.slice(0, 10) + "…" : base, decimals: 6 };
  };
  const value = (m, raw) => {
    const amt = raw / 10 ** (m.decimals || 6);
    let usd = null;
    if (m.fiat && ctx.fx.rates[m.fiat]) usd = amt / ctx.fx.rates[m.fiat];
    else if (m.llama && ctx.prices[m.llama] != null) usd = amt * ctx.prices[m.llama];
    return { amt, usd, symbol: m.symbol };
  };

  const windows = { d1: 1, d7: 7, d30: 30 };
  const result = {};
  for (const [wk, days] of Object.entries(windows)) {
    const since = Date.now() - days * 86400e3;
    const byChain = new Map();
    const tokens = new Map();
    const add = async (e, dir) => {
      const t = times[e[0]];
      if (t == null || t < since) return;
      const chain = chains["transfer/" + e[1]] || e[1];
      const m = await denomInfo(e[2], dir === "in", e[1]);
      const v = value(m, e[3]);
      const c = byChain.get(chain) || { chain, inUsd: 0, outUsd: 0, inN: 0, outN: 0, unpriced: 0 };
      if (dir === "in") { c.inN++; if (v.usd != null) c.inUsd += v.usd; else c.unpriced++; }
      else { c.outN++; if (v.usd != null) c.outUsd += v.usd; else c.unpriced++; }
      byChain.set(chain, c);
      const tk = v.symbol + "|" + dir;
      const x = tokens.get(tk) || { symbol: v.symbol, dir, amount: 0, usd: 0, n: 0, priced: v.usd != null };
      x.amount += v.amt; x.n++; if (v.usd != null) x.usd += v.usd;
      tokens.set(tk, x);
    };
    for (const e of db.out) await add(e, "out");
    for (const e of db.in) await add(e, "in");
    const rows = [...byChain.values()].map((c) => ({ ...c, inUsd: Math.round(c.inUsd), outUsd: Math.round(c.outUsd), netUsd: Math.round(c.inUsd - c.outUsd) })).sort((a, b) => (b.inUsd + b.outUsd) - (a.inUsd + a.outUsd));
    result[wk] = {
      chains: rows,
      inUsd: rows.reduce((s, c) => s + c.inUsd, 0), outUsd: rows.reduce((s, c) => s + c.outUsd, 0),
      inN: rows.reduce((s, c) => s + c.inN, 0), outN: rows.reduce((s, c) => s + c.outN, 0),
      tokens: [...tokens.values()].map((x) => ({ ...x, amount: r6(x.amount), usd: Math.round(x.usd) })).sort((a, b) => b.usd - a.usd).slice(0, 16),
    };
  }
  // daily series (USD in/out)
  const daily = new Map();
  const addDay = async (e, dir) => {
    const t = times[e[0]];
    if (t == null) return;
    const d = new Date(t).toISOString().slice(0, 10);
    const m = await denomInfo(e[2], dir === "in", e[1]);
    const v = value(m, e[3]);
    const x = daily.get(d) || { d, inUsd: 0, outUsd: 0, inN: 0, outN: 0 };
    if (dir === "in") { x.inN++; x.inUsd += v.usd || 0; } else { x.outN++; x.outUsd += v.usd || 0; }
    daily.set(d, x);
  };
  for (const e of db.out) await addDay(e, "out");
  for (const e of db.in) await addDay(e, "in");
  const series = [...daily.values()].sort((a, b) => a.d.localeCompare(b.d)).map((x) => ({ ...x, inUsd: Math.round(x.inUsd), outUsd: Math.round(x.outUsd) }));
  log("ibc: out", db.out.length, "in", db.in.length);
  return { windows: result, daily: series, valuation: "USD at current prices; tokens without a price feed are counted but not valued." };
}

// ---------- top tokens by liquidity (Terraswap pools) ----------
async function terraswapLiquidity(ctx) {
  // DEX factories on Terra Classic:
  // - Terraswap: factory terra1ulgw0td86nvs4wtpsc80thv6xelk76ut7a7apj (Terraswap docs / existing integration).
  // - Terraport: factory terra1n75fgfc8clsssrm2k0fswgtzsvstdaah7la6sfu96szdu22xta0q57rqqr, from Terraport docs
  //   https://terraport.gitbook.io/terraport-docs/resources/contracts (checked on chain: answers {"pairs":{}}).
  // - Garuda DeFi (GDEX): pair factory terra1ypwj6sw25g0qcykv7mzmcvsndvx56r3yrgkaw3fds7yzwl7fwwcsnxkeh7, the creator of the
  //   GDEX pool terra13nk3z... listed by Garuda on GeckoTerminal; on-chain label "Create Pair Factory", code 11411
  //   (Garuda governance proposal #14 migrated the pair factory to code 11411). Pair format: asset1/asset2/contract.
  const FACTORIES = [
    { dex: "Terraswap", addr: "terra1ulgw0td86nvs4wtpsc80thv6xelk76ut7a7apj", kind: "terraswap" },
    { dex: "Terraport", addr: "terra1n75fgfc8clsssrm2k0fswgtzsvstdaah7la6sfu96szdu22xta0q57rqqr", kind: "terraswap" },
    { dex: "Garuda", addr: "terra1ypwj6sw25g0qcykv7mzmcvsndvx56r3yrgkaw3fds7yzwl7fwwcsnxkeh7", kind: "garuda" },
  ];
  // Community tokens the card always lists, verified on chain with token_info:
  // JURIS = terra1vhgq25vwuhdhn9xjll0rhl2s67jzw78a4g2t78y5kz89q9lsdskq2pxcj2 (Juris Protocol docs https://docs.jurisprotocol.com/participation/addresses/, token_info symbol JURIS)
  // DO = terra15p8su45k45axng8ue59rl6zph4at27s49u3agr6uqrx3dhcxpg3qt0ekdt (listed as DO Coin on luncscan.com/tokens, token_info name "Lunc Cookie Do Coin", symbol DO)
  const FEATURED = [
    { addr: "terra1vhgq25vwuhdhn9xjll0rhl2s67jzw78a4g2t78y5kz89q9lsdskq2pxcj2", symbol: "JURIS" },
    { addr: "terra15p8su45k45axng8ue59rl6zph4at27s49u3agr6uqrx3dhcxpg3qt0ekdt", symbol: "DO" },
  ];
  const assetDenom = (a) => {
    if (typeof a === "string") return a;
    if (a.native) return a.native;
    if (a.cw20) return "cw20:" + a.cw20;
    if (a.native_token) return a.native_token.denom;
    if (a.token) return "cw20:" + a.token.contract_addr;
    return null;
  };
  try {
    const pairs = [];
    const perDex = {};
    for (const f of FACTORIES) {
      let startAfter = null, n = 0;
      try {
        for (let i = 0; i < 60; i++) {
          const q = { pairs: { limit: 30 } };
          if (startAfter) q.pairs.start_after = startAfter;
          const j = await lcd("/cosmwasm/wasm/v1/contract/" + f.addr + "/smart/" + Buffer.from(JSON.stringify(q)).toString("base64"));
          const ps = (j.data && j.data.pairs) || [];
          for (const p of ps) {
            if (f.kind === "garuda") pairs.push({ dex: f.dex, contract: p.contract, denoms: [assetDenom(p.asset1), assetDenom(p.asset2)] });
            else pairs.push({ dex: f.dex, contract: p.contract_addr, denoms: (p.asset_infos || []).map(assetDenom) });
          }
          n += ps.length;
          if (ps.length < 30) break;
          const last = ps[ps.length - 1];
          startAfter = f.kind === "garuda" ? [last.asset1, last.asset2] : last.asset_infos;
        }
      } catch (e) { log(f.dex, "pairs failed", e.message); }
      perDex[f.dex] = n;
    }
    const liq = new Map();
    const poolData = [];
    await pool(pairs, 6, async (p) => {
      try {
        const j = await lcd("/cosmwasm/wasm/v1/contract/" + p.contract + "/smart/" + Buffer.from(JSON.stringify({ pool: {} })).toString("base64"));
        const d = j.data || {};
        let assets = d.assets;
        if (!assets && d.asset1) assets = [{ info: d.asset1, amount: d.reserve1 }, { info: d.asset2, amount: d.reserve2 }];
        const sides = [];
        for (const a of assets || []) {
          const denom = assetDenom(a.info);
          if (!denom) continue;
          const m = await describeDenom(denom, ctx.cw20, ctx.denomCache);
          let price = null;
          if (m.fiat && ctx.fx.rates[m.fiat]) price = 1 / ctx.fx.rates[m.fiat];
          else if (m.llama && ctx.prices[m.llama] != null) price = ctx.prices[m.llama];
          sides.push({ denom, symbol: m.symbol, amount: Number(a.amount) / 10 ** m.decimals, price });
        }
        poolData.push({ dex: p.dex, sides });
      } catch (e) {}
    });
    const implied = new Map();
    for (const { sides } of poolData) {
      if (sides.length !== 2) continue;
      for (const [x, y] of [[sides[0], sides[1]], [sides[1], sides[0]]]) {
        if (x.price == null && y.price != null && x.amount > 0) {
          const e = implied.get(x.denom) || { usd: 0, amt: 0 };
          e.usd += y.amount * y.price; e.amt += x.amount;
          implied.set(x.denom, e);
        }
      }
    }
    for (const { dex, sides } of poolData) {
      for (const x of sides) {
        let price = x.price, via = "feed";
        if (price == null && implied.has(x.denom)) { const e = implied.get(x.denom); price = e.amt > 0 ? e.usd / e.amt : null; via = "pool"; }
        const e = liq.get(x.denom) || { denom: x.denom, symbol: x.symbol, amount: 0, usd: 0, pools: 0, priced: price != null, via: price != null ? via : null, dexes: {} };
        e.amount += x.amount; e.pools++;
        e.dexes[dex] = (e.dexes[dex] || 0) + (price != null ? x.amount * price : 0);
        if (price != null) e.usd += x.amount * price;
        liq.set(x.denom, e);
      }
    }
    const rows = [...liq.values()].map((x) => ({ ...x, amount: r6(x.amount), usd: Math.round(x.usd), dexes: Object.fromEntries(Object.entries(x.dexes).map(([k, v]) => [k, Math.round(v)])), kind: x.denom.startsWith("cw20:") ? "cw20" : "native" })).sort((a, b) => b.usd - a.usd || b.pools - a.pools);
    log("dex pairs", JSON.stringify(perDex), "pools read", poolData.length, "tokens", rows.length);
    return { source: "Terraswap, Terraport and Garuda factories", dexes: perDex, pairs: pairs.length, tokens: rows.slice(0, 20), cw20: rows.filter((x) => x.kind === "cw20" && x.usd > 0).slice(0, 40), native: rows.filter((x) => x.kind === "native").slice(0, 15), featured: FEATURED.map((f) => ({ ...f, ...(rows.find((x) => x.denom === "cw20:" + f.addr) || { usd: 0, pools: 0, dexes: {} }) })) };
  } catch (e) { log("terraswap liquidity failed", e.message); return null; }
}

async function main() {
  const hdr = await lcd("/cosmos/base/tendermint/v1beta1/blocks/latest");
  const latest = { height: Number(hdr.block.header.height), time: hdr.block.header.time };
  const snap = readJson("classic.json", {});
  const luncUsd = snap.prices && snap.prices.lunc ? snap.prices.lunc.price : null;
  const ustcUsd = snap.prices && snap.prices.ustc ? snap.prices.ustc.price : null;
  const cw20 = await cw20List();
  const fx = await fxRates();
  const denomCache = readJson("denom-cache.json", {});
  const prices = await llamaPrices(Object.values(BASE).map((b) => b.llama).concat(Object.values(EVM).map((b) => b.llama)));
  if (luncUsd) prices["coingecko:terra-luna"] = luncUsd;
  if (ustcUsd) prices["coingecko:terrausd"] = ustcUsd;
  const ctx = { latest, cw20, fx, denomCache, prices, luncUsd, ustcUsd };

  const tr = await treasury(ctx);
  ctx.treasuryUsd = tr.totalUsd;
  const luncRow = tr.holdings.find((h) => h.denom === "uluna"), ustcRow = tr.holdings.find((h) => h.denom === "uusd");
  ctx.cpLunc = luncRow ? luncRow.amount : 0; ctx.cpUstc = ustcRow ? ustcRow.amount : 0;
  const th = await treasuryHistory(ctx);
  const df = await defi();
  const or = await oracle(ctx);
  let act = null;
  try { act = await activity(ctx); } catch (e) { log("activity failed", e.message); act = readJson("activity-daily.json", null); }
  let ibc = null;
  try { ibc = await ibcFlows(ctx); } catch (e) { log("ibc failed", e.message); }
  const liq = await terraswapLiquidity(ctx);
  writeJson("denom-cache.json", denomCache);

  const days = act ? Object.entries(act.days).sort((a, b) => a[0].localeCompare(b[0])).map(([d, x]) => ({ d, txs: x.txs, blocks: x.blocks, complete: x.blocks >= (act.blocksPerDay || 14000) * 0.97 })) : [];
  const prev = readJson("ecosystem.json", {});
  writeJson("ecosystem.json", {
    generatedAt: new Date().toISOString(),
    height: latest.height,
    treasury: tr,
    treasuryHistory: th.points.map((p) => ({ t: p.t, lunc: r6(p.lunc), ustc: r6(p.ustc), luncUsd: p.luncUsd ?? null, usdTotal: p.usdTotal ?? null })),
    defi: df.protocols ? df : prev.defi || df,
    oracle: or,
    activity: { days, blocksPerDay: act && act.blocksPerDay },
    ibc: ibc || prev.ibc || null,
    liquidity: liq || prev.liquidity || null,
    prices: { luncUsd, ustcUsd },
  });
  log("ecosystem ok", "treasury usd", tr.totalUsd, "denoms", tr.denoms, "priced", tr.priced);
}
main().catch((e) => { console.error(e); process.exit(1); });
