// Hourly snapshot builder for the Terra Classic (LUNC) dashboard.
// Reads columbus-5 state from public LCDs, prices from CoinGecko (CoinPaprika fallback),
// DeFi TVL from DefiLlama, and keeps history files in data/. Read-only.
// Run: node scripts/build-classic.mjs
import fs from "fs";

const LCDS = ["https://terra-classic-lcd.publicnode.com", "https://lcd.terra-classic.hexxagon.io"];
const ARCHIVE = "https://lcd.terra-classic.hexxagon.io";
const RPCS = ["https://terra-classic-rpc.publicnode.com", "https://rpc.terra-classic.hexxagon.io"];
const BURN = "terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu";
const FEE_COLLECTOR = "terra17xpfvakm2amg962yls6f84z3kell8c5lkaeqfa";
const ORACLE = "terra1jgp27m8fykex4e4jtt0l7ze8q528ux2lh4zh0f";
const DATA = new URL("../data/", import.meta.url);
const file = (n) => new URL(n, DATA);
const readJson = (n, fallback) => { try { return JSON.parse(fs.readFileSync(file(n), "utf8")); } catch (e) { return fallback; } };
const writeJson = (n, v) => fs.writeFileSync(file(n), JSON.stringify(v));
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function getJson(url, timeoutMs = 30000, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json", ...headers } });
    const text = await res.text();
    let j = null; try { j = JSON.parse(text); } catch (e) {}
    if (!res.ok) { const err = new Error("HTTP " + res.status + " " + url); err.status = res.status; throw err; }
    if (!j) throw new Error("Bad JSON " + url);
    return j;
  } finally { clearTimeout(t); }
}

let activeLcd = null;
async function lcd(path, height) {
  const order = LCDS.slice();
  if (activeLcd) order.sort((a, b) => (a === activeLcd ? -1 : b === activeLcd ? 1 : 0));
  let err;
  for (const base of order) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const j = await getJson(base + path, 30000, height ? { "x-cosmos-block-height": String(height) } : {});
        if (!height) activeLcd = base;
        return j;
      } catch (e) { err = e; if (e.status && e.status < 500 && e.status !== 429) break; }
    }
  }
  throw err;
}
async function archive(path, height) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await getJson(ARCHIVE + path, 30000, height ? { "x-cosmos-block-height": String(height) } : {}); }
    catch (e) { if (attempt === 2) throw e; await new Promise((r) => setTimeout(r, 1000)); }
  }
}
async function rpc(path) {
  let err;
  for (const base of RPCS) {
    try { const j = await getJson(base + path, 60000); if (j.error) throw new Error(JSON.stringify(j.error)); return j.result; }
    catch (e) { err = e; }
  }
  throw err;
}

const num = (x) => (x == null ? null : Number(x));
const tok = (x) => (x == null ? null : Number(x) / 1e6);
const coinAmt = (list, denom) => { const c = (list || []).find((x) => x.denom === denom); return c ? Number(c.amount) / 1e6 : 0; };

async function blockHeader(height) {
  const j = await lcd("/cosmos/base/tendermint/v1beta1/blocks/" + (height || "latest"));
  return { height: Number(j.block.header.height), time: j.block.header.time, chainId: j.block.header.chain_id, appVersion: null };
}

async function stateAt(height) {
  const get = height ? (p) => archive(p, height) : (p) => lcd(p);
  const [lunc, ustc, pool, cp, oracle] = await Promise.all([
    get("/cosmos/bank/v1beta1/supply/by_denom?denom=uluna"),
    get("/cosmos/bank/v1beta1/supply/by_denom?denom=uusd"),
    get("/cosmos/staking/v1beta1/pool"),
    get("/cosmos/distribution/v1beta1/community_pool"),
    get("/cosmos/bank/v1beta1/balances/" + ORACLE),
  ]);
  return {
    supply: tok(lunc.amount.amount),
    ustcSupply: tok(ustc.amount.amount),
    bonded: tok(pool.pool.bonded_tokens),
    unbonding: tok(pool.pool.not_bonded_tokens),
    community: coinAmt(cp.pool, "uluna"),
    communityUstc: coinAmt(cp.pool, "uusd"),
    oracle: coinAmt(oracle.balances, "uluna"),
    oracleUstc: coinAmt(oracle.balances, "uusd"),
  };
}

async function prices() {
  try {
    const j = await getJson("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=terra-luna,terrausd&price_change_percentage=24h,7d,30d");
    const l = j.find((x) => x.id === "terra-luna"), u = j.find((x) => x.id === "terrausd");
    if (!l) throw new Error("no terra-luna");
    const pick = (x) => x && ({
      price: x.current_price, change24h: x.price_change_percentage_24h_in_currency ?? x.price_change_percentage_24h,
      change7d: x.price_change_percentage_7d_in_currency ?? null, change30d: x.price_change_percentage_30d_in_currency ?? null,
      marketCap: x.market_cap, volume: x.total_volume, high24h: x.high_24h, low24h: x.low_24h, rank: x.market_cap_rank,
      circulating: x.circulating_supply, ath: x.ath, updatedAt: x.last_updated,
    });
    return { source: "CoinGecko", lunc: pick(l), ustc: pick(u) };
  } catch (e) {
    log("coingecko failed", e.message);
  }
  try {
    const [l, u] = await Promise.all([
      getJson("https://api.coinpaprika.com/v1/tickers/lunc-terra-classic"),
      getJson("https://api.coinpaprika.com/v1/tickers/ust-terrausd").catch(() => null),
    ]);
    const pick = (x) => x && ({ price: x.quotes.USD.price, change24h: x.quotes.USD.percent_change_24h, change7d: x.quotes.USD.percent_change_7d, change30d: x.quotes.USD.percent_change_30d, marketCap: x.quotes.USD.market_cap, volume: x.quotes.USD.volume_24h, rank: x.rank, ath: x.quotes.USD.ath_price, updatedAt: x.last_updated });
    return { source: "CoinPaprika", lunc: pick(l), ustc: pick(u) };
  } catch (e) {
    log("coinpaprika failed", e.message);
    return null;
  }
}

async function priceHistory() {
  const prev = readJson("prices.json", null);
  try {
    const j = await getJson("https://api.coingecko.com/api/v3/coins/terra-luna/market_chart?vs_currency=usd&days=365");
    const vol = new Map((j.total_volumes || []).map((v) => [v[0], v[1]]));
    const pts = j.prices.map((p) => [p[0], Number(p[1].toPrecision(7)), Math.round(vol.get(p[0]) || 0)]);
    return { source: "CoinGecko", updatedAt: new Date().toISOString(), points: pts };
  } catch (e) {
    log("price history failed", e.message);
    return prev;
  }
}

async function defi() {
  try {
    const [chains, hist, protocols] = await Promise.all([
      getJson("https://api.llama.fi/v2/chains"),
      getJson("https://api.llama.fi/v2/historicalChainTvl/Terra%20Classic"),
      getJson("https://api.llama.fi/protocols"),
    ]);
    const c = chains.find((x) => x.name === "Terra Classic");
    const cutoff = Date.now() / 1000 - 91 * 86400;
    const series = hist.filter((x) => x.date >= cutoff).map((x) => [x.date * 1000, Math.round(x.tvl)]);
    const rows = protocols.filter((p) => ((p.chainTvls || {})["Terra Classic"] > 0 || (p.chainTvls || {})["Terra"] > 0) && p.category !== "CEX")
      .map((p) => ({ name: p.name, category: p.category, tvl: (p.chainTvls || {})["Terra Classic"] || (p.chainTvls || {})["Terra"] || 0, change7d: p.change_7d ?? null }))
      .filter((p) => p.tvl > 0).sort((a, b) => b.tvl - a.tvl).slice(0, 12);
    return { source: "DefiLlama", tvl: c ? c.tvl : null, series, protocols: rows };
  } catch (e) { log("defillama failed", e.message); return readJson("classic.json", {}).defi || null; }
}

async function validators() {
  const j = await lcd("/cosmos/staking/v1beta1/validators?status=BOND_STATUS_BONDED&pagination.limit=200");
  const list = j.validators.map((v) => ({
    op: v.operator_address,
    moniker: v.description.moniker,
    tokens: tok(v.tokens),
    commission: Number(v.commission.commission_rates.rate),
    maxCommission: Number(v.commission.commission_rates.max_rate),
    jailed: v.jailed,
  }));
  list.sort((a, b) => b.tokens - a.tokens);
  const counts = {};
  for (const s of ["BOND_STATUS_UNBONDING", "BOND_STATUS_UNBONDED"]) {
    try { const r = await lcd("/cosmos/staking/v1beta1/validators?status=" + s + "&pagination.limit=1&pagination.count_total=true"); counts[s] = Number(r.pagination.total); } catch (e) { counts[s] = null; }
  }
  try { const r = await lcd("/cosmos/staking/v1beta1/validators?pagination.limit=1&pagination.count_total=true"); counts.total = Number(r.pagination.total); } catch (e) { counts.total = null; }
  return { list, counts: { bonded: list.length, unbonding: counts.BOND_STATUS_UNBONDING, unbonded: counts.BOND_STATUS_UNBONDED, total: counts.total } };
}

async function governance() {
  try {
    const j = await lcd("/cosmos/gov/v1/proposals?pagination.limit=40&pagination.reverse=true");
    const tally = (t) => { if (!t) return null; const y = Number(t.yes_count), n = Number(t.no_count), v = Number(t.no_with_veto_count), a = Number(t.abstain_count); const s = y + n + v + a; return s ? { yes: y / s, no: n / s, veto: v / s, abstain: a / s } : null; };
    const props = j.proposals.map((p) => ({
      id: Number(p.id), status: p.status.replace("PROPOSAL_STATUS_", "").toLowerCase(),
      title: p.title || (p.messages && p.messages[0] && p.messages[0].content && p.messages[0].content.title) || "",
      end: p.voting_end_time, expedited: !!p.expedited, tally: tally(p.final_tally_result),
    }));
    const open = [];
    for (const st of [2, 1]) {
      try { const r = await lcd("/cosmos/gov/v1/proposals?proposal_status=" + st + "&pagination.limit=20"); for (const p of r.proposals) open.push({ id: Number(p.id), status: st === 2 ? "voting" : "deposit", title: p.title || "", end: st === 2 ? p.voting_end_time : p.deposit_end_time }); } catch (e) {}
    }
    return { open, recent: props.slice(0, 12) };
  } catch (e) { log("gov failed", e.message); return null; }
}

async function ibc() {
  try {
    const all = [];
    let key = null;
    for (let i = 0; i < 10; i++) {
      const j = await lcd("/ibc/core/channel/v1/channels?pagination.limit=500" + (key ? "&pagination.key=" + encodeURIComponent(key) : ""));
      all.push(...j.channels);
      key = j.pagination && j.pagination.next_key;
      if (!key) break;
    }
    const counts = {};
    for (const c of all) counts[c.state.replace("STATE_", "").toLowerCase()] = (counts[c.state.replace("STATE_", "").toLowerCase()] || 0) + 1;
    return { total: all.length, open: counts.open || 0, counts };
  } catch (e) { return null; }
}

// ---------- burns ----------
function coins(amount) {
  const out = {};
  for (const part of String(amount || "").split(",")) {
    const m = part.match(/^([0-9.]+)([a-zA-Z0-9/]+)$/);
    if (!m) continue;
    out[m[2]] = (out[m[2]] || 0n) + BigInt(m[1].split(".")[0]);
  }
  return out;
}

async function updateBurns() {
  const b = readJson("burns-daily.json", null);
  if (!b) { log("no burns-daily.json; run burn-backfill first"); return null; }
  const q = encodeURIComponent(JSON.stringify("transfer.recipient='" + BURN + "'"));
  const byHeight = new Map();
  let page = 1, reached = false, scanned = 0;
  while (!reached && page < 400) {
    const res = await rpc("/tx_search?query=" + q + "&per_page=100&page=" + page + "&order_by=%22desc%22");
    const txs = res.txs || [];
    if (!txs.length) break;
    for (const t of txs) {
      const h = Number(t.height);
      if (h <= b.lastHeight) { reached = true; continue; }
      scanned++;
      if (t.tx_result.code !== 0) continue;
      for (const e of t.tx_result.events || []) {
        if (e.type !== "transfer") continue;
        const a = {}; for (const x of e.attributes) a[x.key] = x.value;
        if (a.recipient !== BURN) continue;
        let x = byHeight.get(h); if (!x) { x = { tax: {}, direct: {} }; byHeight.set(h, x); }
        const dst = a.sender === FEE_COLLECTOR ? x.tax : x.direct;
        for (const [d, v] of Object.entries(coins(a.amount))) dst[d] = (dst[d] || 0n) + v;
      }
    }
    if (Number(res.total_count) <= page * 100) break;
    page++;
  }
  // Time anchors: hourly history heights plus latest.
  const hist = readJson("history.json", { points: [] });
  const latest = await blockHeader();
  const anchors = hist.points.map((p) => [p.h, Date.parse(p.t)]).concat([[latest.height, Date.parse(latest.time)]]);
  const status = await rpc("/status");
  anchors.push([Number(status.sync_info.earliest_block_height), Date.parse(status.sync_info.earliest_block_time)]);
  anchors.sort((a, c) => a[0] - c[0]);
  const timeOf = (h) => {
    if (h <= anchors[0][0]) return anchors[0][1];
    for (let i = 1; i < anchors.length; i++) {
      if (anchors[i][0] >= h) { const [h0, t0] = anchors[i - 1], [h1, t1] = anchors[i]; return h1 === h0 ? t1 : t0 + ((h - h0) / (h1 - h0)) * (t1 - t0); }
    }
    const [h0, t0] = anchors[anchors.length - 2] || anchors[0], [h1, t1] = anchors[anchors.length - 1];
    return h1 === h0 ? t1 : t1 + ((h - h1) / (h1 - h0)) * (t1 - t0);
  };
  const days = new Map(b.days.map((d) => [d.d, d]));
  let maxH = b.lastHeight;
  for (const [h, x] of [...byHeight.entries()].sort((a, c) => a[0] - c[0])) {
    const day = new Date(timeOf(h)).toISOString().slice(0, 10);
    let d = days.get(day);
    if (!d) { d = { d: day, taxLunc: 0, taxUstc: 0, directLunc: 0, directUstc: 0, n: 0, fromHeight: h, toHeight: h, other: {} }; days.set(day, d); }
    d.taxLunc += Number(x.tax.uluna || 0n) / 1e6; d.taxUstc += Number(x.tax.uusd || 0n) / 1e6;
    d.directLunc += Number(x.direct.uluna || 0n) / 1e6; d.directUstc += Number(x.direct.uusd || 0n) / 1e6;
    d.n += 1; d.toHeight = h;
    if (h > maxH) maxH = h;
  }
  b.days = [...days.values()].sort((a, c) => a.d.localeCompare(c.d));
  if (maxH > b.lastHeight) { b.lastHeight = maxH; b.lastHeightTime = new Date(timeOf(maxH)).toISOString(); }
  b.generatedAt = new Date().toISOString();
  b.reachedPrevious = reached;
  writeJson("burns-daily.json", b);
  log("burns updated, new txs", scanned, "reached previous", reached);
  return b;
}

// ---------- supply history backfill from archive ----------
async function backfillSupplyHistory(history, latest) {
  if (history.archiveBackfillDone) return;
  const out = [];
  // daily-ish samples: ~14,400 blocks per day; step 3,600 ~ 6h
  const step = 3600;
  let h = latest.height - step;
  let fails = 0;
  while (fails < 2 && h > latest.height - 400000) {
    try {
      const hdr = await archive("/cosmos/base/tendermint/v1beta1/blocks/" + h);
      const s = await stateAt(h);
      out.push({ t: hdr.block.header.time, h, ...s, src: "archive" });
      fails = 0;
    } catch (e) { fails++; }
    h -= step;
  }
  out.sort((a, b) => a.h - b.h);
  const existing = new Set(history.points.map((p) => p.h));
  history.points = out.filter((p) => !existing.has(p.h)).concat(history.points).sort((a, b) => a.h - b.h);
  history.archiveBackfillDone = true;
  history.archiveFrom = out.length ? { h: out[0].h, t: out[0].t } : null;
  log("archive backfill points", out.length);
}

async function main() {
  const latest = await blockHeader();
  let appVersion = null;
  try { const n = await lcd("/cosmos/base/tendermint/v1beta1/node_info"); appVersion = n.application_version && n.application_version.version; } catch (e) {}
  const [state, tax, treasury, distr, staking, slashing, mint, oracleRates, oracleParams, burnBal, burnAcct, taxProceeds, vals, gov, channels, px, tvl] = await Promise.all([
    stateAt(null),
    lcd("/terra/tax/v1beta1/params"),
    lcd("/terra/treasury/v1beta1/params"),
    lcd("/cosmos/distribution/v1beta1/params"),
    lcd("/cosmos/staking/v1beta1/params"),
    lcd("/cosmos/slashing/v1beta1/params"),
    lcd("/cosmos/mint/v1beta1/inflation"),
    lcd("/terra/oracle/v1beta1/denoms/exchange_rates"),
    lcd("/terra/oracle/v1beta1/params"),
    lcd("/cosmos/bank/v1beta1/balances/" + BURN),
    lcd("/cosmos/auth/v1beta1/accounts/" + BURN),
    lcd("/terra/treasury/v1beta1/tax_proceeds").catch(() => null),
    validators(),
    governance(),
    ibc(),
    prices(),
    defi(),
  ]);
  const gasLunc = (tax.params.gas_prices || []).find((g) => g.denom === "uluna");
  const snap = {
    generatedAt: new Date().toISOString(),
    chain: { chainId: latest.chainId, height: latest.height, time: latest.time, appVersion, lcd: activeLcd },
    state,
    burnModule: { address: BURN, name: burnAcct.account && burnAcct.account.name, permissions: burnAcct.account && burnAcct.account.permissions, balances: burnBal.balances },
    tax: {
      burnTaxRate: Number(tax.params.burn_tax_rate),
      burnTaxSplit: Number(treasury.params.burn_tax_split),
      oracleSplit: Number(treasury.params.oracle_split),
      communityTax: Number(distr.params.community_tax),
      gasPriceUluna: gasLunc ? Number(gasLunc.amount) : null,
      taxPolicy: treasury.params.tax_policy,
      epochTaxProceeds: taxProceeds ? { lunc: coinAmt(taxProceeds.tax_proceeds, "uluna"), ustc: coinAmt(taxProceeds.tax_proceeds, "uusd") } : null,
    },
    staking: { unbondingTime: staking.params.unbonding_time, maxValidators: staking.params.max_validators, minCommission: Number(staking.params.min_commission_rate) },
    slashing: { downtimeJail: slashing.params.downtime_jail_duration, slashDowntime: Number(slashing.params.slash_fraction_downtime), slashDoubleSign: Number(slashing.params.slash_fraction_double_sign), signedBlocksWindow: Number(slashing.params.signed_blocks_window), minSigned: Number(slashing.params.min_signed_per_window) },
    inflation: Number(mint.inflation),
    oracle: {
      rates: oracleRates.exchange_rates.map((r) => ({ denom: r.denom, amount: Number(r.amount) })),
      params: { votePeriod: Number(oracleParams.params.vote_period), voteThreshold: Number(oracleParams.params.vote_threshold), rewardBand: Number(oracleParams.params.reward_band), rewardWindow: Number(oracleParams.params.reward_distribution_window), slashFraction: Number(oracleParams.params.slash_fraction), whitelist: (oracleParams.params.whitelist || []).length, tobin: [...new Set((oracleParams.params.whitelist || []).map((w) => Number(w.tobin_tax)))] },
    },
    communityPool: null,
    validators: vals.list,
    validatorCounts: vals.counts,
    governance: gov,
    ibc: channels,
    prices: px,
    defi: tvl,
  };
  const cp = await lcd("/cosmos/distribution/v1beta1/community_pool");
  snap.communityPool = cp.pool.map((c) => ({ denom: c.denom, amount: Number(c.amount) / 1e6 })).filter((c) => !c.denom.startsWith("ibc/"));
  const oracleBal = await lcd("/cosmos/bank/v1beta1/balances/" + ORACLE);
  snap.oraclePool = oracleBal.balances.map((c) => ({ denom: c.denom, amount: Number(c.amount) / 1e6 })).filter((c) => !c.denom.startsWith("ibc/"));

  const history = readJson("history.json", { points: [] });
  await backfillSupplyHistory(history, latest);
  const point = { t: latest.time, h: latest.height, ...state, price: px && px.lunc ? px.lunc.price : null, ustcPrice: px && px.ustc ? px.ustc.price : null, validators: vals.list.length, src: "snapshot" };
  const last = history.points[history.points.length - 1];
  if (!last || last.h !== point.h) {
    // keep at most one snapshot per hour
    if (last && last.src === "snapshot" && Date.parse(point.t) - Date.parse(last.t) < 50 * 60000) history.points[history.points.length - 1] = point;
    else history.points.push(point);
  }
  history.updatedAt = snap.generatedAt;
  writeJson("history.json", history);
  writeJson("classic.json", snap);
  const ph = await priceHistory();
  if (ph) writeJson("prices.json", ph);
  await updateBurns();
  log("snapshot ok", latest.height, "supply", state.supply, "price", px && px.source, px && px.lunc && px.lunc.price);
}
main().catch((e) => { console.error(e); process.exit(1); });
