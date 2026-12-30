// Builds burn-leaderboard, unbonding and redelegation data for the Terra Classic dashboard
// from the public columbus-5 tx index (starts at block 30,522,054, 23 Sep 2026 UTC).
// Incremental: keeps compact event lists in data/ and only scans transactions newer than the last scanned height.
// Read-only. Run: node scripts/build-activity.mjs
import fs from "fs";

const RPCS = ["https://terra-classic-rpc.publicnode.com", "https://rpc.terra-classic.hexxagon.io"];
const LCDS = ["https://terra-classic-lcd.publicnode.com", "https://lcd.terra-classic.hexxagon.io"];
const BURN = "terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu";
const FEE = "terra17xpfvakm2amg962yls6f84z3kell8c5lkaeqfa";
const DATA = new URL("../data/", import.meta.url);
const readJson = (n, fb) => { try { return JSON.parse(fs.readFileSync(new URL(n, DATA), "utf8")); } catch (e) { return fb; } };
const writeJson = (n, v) => fs.writeFileSync(new URL(n, DATA), JSON.stringify(v));
const log = (...a) => console.log(new Date().toISOString(), ...a);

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
    for (let a = 0; a < 3; a++) {
      try { const j = await getJson(base + path); if (j.error) throw new Error(JSON.stringify(j.error)); return j.result; }
      catch (e) { err = e; await new Promise((r) => setTimeout(r, 800 * (a + 1))); }
    }
  }
  throw err;
}
async function lcd(path) {
  let err;
  for (const base of LCDS) { try { return await getJson(base + path, 30000); } catch (e) { err = e; } }
  throw err;
}

// Fetch all txs matching query with height > afterHeight (desc pages until we pass it).
async function fetchNew(query, afterHeight, onTx) {
  let page = 1, reached = false, n = 0, maxH = afterHeight;
  while (!reached) {
    const q = encodeURIComponent(JSON.stringify(query));
    const res = await rpc("/tx_search?query=" + q + "&per_page=100&page=" + page + "&order_by=%22desc%22");
    const txs = res.txs || [];
    if (!txs.length) break;
    for (const t of txs) {
      const h = Number(t.height);
      if (h <= afterHeight) { reached = true; continue; }
      if (t.tx_result.code !== 0) continue;
      onTx(t, h);
      n++;
      if (h > maxH) maxH = h;
    }
    if (page * 100 >= Number(res.total_count)) break;
    page++;
    if (page % 100 === 0) log(query, "page", page);
  }
  return { n, maxH, reached };
}

const blockTimes = new Map();
async function blockTime(h) {
  if (blockTimes.has(h)) return blockTimes.get(h);
  const r = await rpc("/block?height=" + h);
  const t = Date.parse(r.block.header.time);
  blockTimes.set(h, t);
  return t;
}

function attrs(e) { const a = {}; for (const x of e.attributes) a[x.key] = x.value; return a; }
function coinAmt(amount, denom) {
  let v = 0;
  for (const part of String(amount || "").split(",")) {
    const m = part.match(/^([0-9.]+)([a-zA-Z0-9/]+)$/);
    if (m && m[2] === denom) v += Number(m[1].split(".")[0]) / 1e6;
  }
  return v;
}

// ---------- burns by sender ----------
// Event list row: [height, senderIdx, taxLunc, directLunc, taxUstc, directUstc]
async function burns() {
  const db = readJson("burn-events.json", { senders: [], events: [], lastHeight: 0, indexStart: null });
  const idx = new Map(db.senders.map((s, i) => [s, i]));
  const sid = (s) => { if (!idx.has(s)) { idx.set(s, db.senders.length); db.senders.push(s); } return idx.get(s); };
  const status = await rpc("/status");
  if (!db.indexStart) db.indexStart = { height: Number(status.sync_info.earliest_block_height), time: status.sync_info.earliest_block_time };
  const fresh = new Map(); // key height|sender -> row
  const res = await fetchNew("transfer.recipient='" + BURN + "'", db.lastHeight || 0, (t, h) => {
    const evs = t.tx_result.events || [];
    const msgSender = {};
    let txSender = null;
    for (const e of evs) {
      if (e.type !== "message") continue;
      const a = attrs(e);
      if (!a.sender) continue;
      if (a.msg_index != null && a.action) msgSender[a.msg_index] = a.sender;
      if (!txSender && a.sender !== FEE) txSender = a.sender;
    }
    // tax payers: senders of transfers into the fee collector, per msg_index
    const taxPayer = {};
    for (const e of evs) {
      if (e.type !== "transfer") continue;
      const a = attrs(e);
      if (a.recipient === FEE && a.sender !== FEE) {
        const k = a.msg_index == null ? "_" : a.msg_index;
        if (!taxPayer[k]) taxPayer[k] = a.sender;
      }
    }
    for (const e of evs) {
      if (e.type !== "transfer") continue;
      const a = attrs(e);
      if (a.recipient !== BURN) continue;
      const k = a.msg_index == null ? "_" : a.msg_index;
      const direct = a.sender !== FEE;
      const sender = direct ? a.sender : (taxPayer[k] || msgSender[k] || txSender || "unknown");
      const key = h + "|" + sender + "|" + t.hash;
      let row = fresh.get(key);
      if (!row) { row = [h, sid(sender), 0, 0, 0, 0, t.hash.slice(0, 8)]; fresh.set(key, row); }
      const l = coinAmt(a.amount, "uluna"), u = coinAmt(a.amount, "uusd");
      if (direct) { row[3] += l; row[5] += u; } else { row[2] += l; row[4] += u; }
    }
  });
  for (const row of fresh.values()) db.events.push(row.map((v, i) => (i >= 2 && i <= 5 ? Math.round(v * 1e6) / 1e6 : v)));
  db.events.sort((a, b) => a[0] - b[0]);
  db.lastHeight = Math.max(db.lastHeight || 0, res.maxH);
  log("burn events: new txs", res.n, "rows", db.events.length, "senders", db.senders.length, "last", db.lastHeight);
  return db;
}

// ---------- staking ----------
async function staking() {
  const db = readJson("staking-events.json", { unbonds: [], redelegations: [], cancels: [], lastUndel: 0, lastRedel: 0, lastCancel: 0 });
  const seenU = new Set(db.unbonds.map((u) => u.k));
  const r1 = await fetchNew("message.action='/cosmos.staking.v1beta1.MsgUndelegate'", db.lastUndel || 0, (t, h) => {
    for (const e of t.tx_result.events || []) {
      if (e.type !== "unbond") continue;
      const a = attrs(e);
      const k = t.hash.slice(0, 10) + ":" + (a.msg_index || "0");
      if (seenU.has(k)) continue;
      seenU.add(k);
      db.unbonds.push({ k, h, d: a.delegator, v: a.validator, a: coinAmt(a.amount, "uluna"), c: a.completion_time });
    }
  });
  db.lastUndel = Math.max(db.lastUndel || 0, r1.maxH);
  const seenR = new Set(db.redelegations.map((u) => u.k));
  const r2 = await fetchNew("message.action='/cosmos.staking.v1beta1.MsgBeginRedelegate'", db.lastRedel || 0, (t, h) => {
    for (const e of t.tx_result.events || []) {
      if (e.type !== "redelegate") continue;
      const a = attrs(e);
      const k = t.hash.slice(0, 10) + ":" + (a.msg_index || "0");
      if (seenR.has(k)) continue;
      seenR.add(k);
      db.redelegations.push({ k, h, d: a.delegator, s: a.source_validator, v: a.destination_validator, a: coinAmt(a.amount, "uluna"), c: a.completion_time });
    }
  });
  db.lastRedel = Math.max(db.lastRedel || 0, r2.maxH);
  const seenC = new Set(db.cancels.map((u) => u.k));
  const r3 = await fetchNew("message.action='/cosmos.staking.v1beta1.MsgCancelUnbondingDelegation'", db.lastCancel || 0, (t, h) => {
    const msgs = (t.tx && t.tx.body && t.tx.body.messages) || [];
    // decode from events is unreliable; record height and hash, details resolved below if present
    let i = 0;
    for (const e of t.tx_result.events || []) {
      if (e.type !== "message") continue;
      const a = attrs(e);
      if (a.action !== "/cosmos.staking.v1beta1.MsgCancelUnbondingDelegation") continue;
      const k = t.hash.slice(0, 10) + ":" + i++;
      if (seenC.has(k)) continue;
      seenC.add(k);
      db.cancels.push({ k, h });
    }
    void msgs;
  });
  db.lastCancel = Math.max(db.lastCancel || 0, r3.maxH);
  log("staking: new undelegates", r1.n, "redelegates", r2.n, "cancels", r3.n, "| totals", db.unbonds.length, db.redelegations.length, db.cancels.length);
  return db;
}

// Resolve block times for heights, using cached anchors.
// Block times: sample headers every STEP blocks across the indexed range (via /blockchain, 20 headers
// per call) and interpolate linearly between samples. Terra Classic blocks are ~6 s, so the error is
// well under a minute, far below the day-level resolution used here.
const STEP = 1200;
async function buildAnchors(cache) {
  // The tx index starts at block 30,522,054 (publicnode); Hexxagon keeps only ~2 weeks of blocks/txs.
  const status = await rpc("/status");
  const hi = Number(status.sync_info.latest_block_height);
  const lo = Math.min(Number(status.sync_info.earliest_block_height), 30522054);
  const anchors = cache.__anchors || [];
  const have = new Set(anchors.map((a) => a[0]));
  const want = [];
  for (let h = lo; h <= hi; h += STEP) if (!have.has(h)) want.push(h);
  if (!have.has(hi)) want.push(hi);
  await pool(want, 4, async (h) => {
    try { const r = await lcd("/cosmos/base/tendermint/v1beta1/blocks/" + h); anchors.push([h, Date.parse(r.block.header.time)]); } catch (e) { /* next run */ }
  });
  const m = new Map(anchors.map((a) => [a[0], a[1]]));
  cache.__anchors = [...m.entries()].sort((a, b) => a[0] - b[0]);
  log("time anchors", cache.__anchors.length, "of", Math.ceil((hi - lo) / STEP) + 1);
  return cache.__anchors;
}
async function pool(items, n, fn) {
  const q = items.slice();
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) { const x = q.shift(); await fn(x); } }));
}
function interp(anchors, h) {
  if (!anchors.length) return null;
  if (h <= anchors[0][0]) return anchors[0][1];
  let lo = 0, hi = anchors.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (anchors[mid][0] < h) lo = mid + 1; else hi = mid; }
  if (anchors[lo][0] === h || lo === 0) return anchors[lo][1];
  const [h0, t0] = anchors[lo - 1], [h1, t1] = anchors[lo];
  if (h > h1) { // beyond last anchor: extrapolate
    return h1 === h0 ? t1 : t1 + ((h - h1) / (h1 - h0)) * (t1 - t0);
  }
  return t0 + ((h - h0) / (h1 - h0)) * (t1 - t0);
}
async function timesFor(heights, cache) {
  const anchors = cache.__anchors || [];
  for (const h of new Set(heights)) { const t = interp(anchors, h); if (t != null) cache[h] = Math.round(t); }
}

async function main() {
  const times = readJson("block-times.json", {});
  await buildAnchors(times);
  const b = await burns();
  await timesFor(b.events.map((e) => e[0]), times);
  b.events = b.events.filter((e) => times[e[0]] != null);
  // attach time via separate array aligned by height map; store times used
  const s = await staking();
  await timesFor([...s.unbonds.map((u) => u.h), ...s.redelegations.map((u) => u.h), ...s.cancels.map((u) => u.h)], times);
  writeJson("block-times.json", { __anchors: times.__anchors || [] });

  const now = Date.now();
  const day = (h) => new Date(times[h]).toISOString().slice(0, 10);

  // leaderboard windows
  const windows = { d7: 7, d30: 30, all: 1e6 };
  const board = {};
  for (const [wk, days] of Object.entries(windows)) {
    const since = now - days * 86400e3;
    const m = new Map();
    for (const [h, si, tl, dl, tu, du] of b.events) {
      if (times[h] < since) continue;
      let x = m.get(si);
      if (!x) { x = { taxLunc: 0, directLunc: 0, taxUstc: 0, directUstc: 0, n: 0 }; m.set(si, x); }
      x.taxLunc += tl; x.directLunc += dl; x.taxUstc += tu; x.directUstc += du; x.n++;
    }
    const rows = [...m.entries()].map(([si, x]) => ({ addr: b.senders[si], ...x, totalLunc: x.taxLunc + x.directLunc }));
    const byLunc = rows.slice().sort((a, c) => c.totalLunc - a.totalLunc).slice(0, 25);
    const byDirect = rows.filter((r) => r.directLunc + r.directUstc > 0).sort((a, c) => (c.directLunc + c.directUstc * 86) - (a.directLunc + a.directUstc * 86)).slice(0, 15);
    const byUstc = rows.filter((r) => r.taxUstc + r.directUstc > 0).sort((a, c) => (c.taxUstc + c.directUstc) - (a.taxUstc + a.directUstc)).slice(0, 10);
    board[wk] = { senders: rows.length, top: byLunc, topDirect: byDirect, topUstc: byUstc };
  }
  // large direct burns (for big moves), last 30 days
  const directBurns = b.events.filter((e) => (e[3] > 0 || e[5] > 0) && times[e[0]] >= now - 30 * 86400e3)
    .map((e) => ({ h: e[0], t: new Date(times[e[0]]).toISOString(), addr: b.senders[e[1]], lunc: e[3], ustc: e[5], tx: e[6] }))
    .sort((a, c) => c.h - a.h);
  writeJson("burn-events.json", b);
  writeJson("burners.json", {
    generatedAt: new Date().toISOString(),
    indexStart: b.indexStart,
    lastHeight: b.lastHeight,
    attribution: "Direct sends are credited to the sending address. Tax burns are credited to the address that paid the tax in the same message (the sender of the tax transfer into the fee collector).",
    windows: board,
    directBurns,
  });

  // unbonding wave: completions in the future (next 21 days)
  const vals = {};
  try {
    const snap = readJson("classic.json", null);
    for (const v of (snap && snap.validators) || []) vals[v.op] = v.moniker;
  } catch (e) {}
  const unbonding = s.unbonds.filter((u) => Date.parse(u.c) > now - 86400e3).map((u) => ({ h: u.h, t: times[u.h] ? new Date(times[u.h]).toISOString() : null, d: u.d, v: u.v, a: u.a, c: u.c }));
  const redel = s.redelegations.filter((u) => times[u.h] && times[u.h] > now - 30 * 86400e3).map((u) => ({ h: u.h, t: new Date(times[u.h]).toISOString(), d: u.d, s: u.s, v: u.v, a: u.a }));
  const undelRecent = s.unbonds.filter((u) => times[u.h] && times[u.h] > now - 30 * 86400e3).map((u) => ({ h: u.h, t: new Date(times[u.h]).toISOString(), d: u.d, v: u.v, a: u.a, c: u.c }));
  try {
    const all = [];
    let key = null;
    for (let i = 0; i < 5; i++) {
      const j = await lcd("/cosmos/staking/v1beta1/validators?pagination.limit=500" + (key ? "&pagination.key=" + encodeURIComponent(key) : ""));
      all.push(...j.validators);
      key = j.pagination && j.pagination.next_key;
      if (!key) break;
    }
    const names = {};
    for (const v of all) names[v.operator_address] = v.description.moniker;
    if (all.length) writeJson("validator-names.json", names);
  } catch (e) { log("validator names failed", e.message); }
  // Chain-state unbonding: every validator's unbonding delegations, read from the LCD.
  // This includes undelegations made through contracts (which the message.action index misses)
  // and excludes cancelled unbondings, so it matches the chain exactly.
  async function chainUnbonding() {
    const vals = [];
    let key = null;
    for (let i = 0; i < 10; i++) {
      const j = await lcd("/cosmos/staking/v1beta1/validators?pagination.limit=200" + (key ? "&pagination.key=" + encodeURIComponent(key) : ""));
      vals.push(...j.validators);
      key = j.pagination && j.pagination.next_key;
      if (!key) break;
    }
    const pool = (await lcd("/cosmos/staking/v1beta1/pool")).pool;
    const entries = [];
    const names = readJson("validator-names.json", {});
    const queue = vals.slice();
    async function worker() {
      while (queue.length) {
        const v = queue.shift();
        names[v.operator_address] = v.description.moniker;
        let k = null;
        for (let i = 0; i < 50; i++) {
          const d = await lcd("/cosmos/staking/v1beta1/validators/" + v.operator_address + "/unbonding_delegations?pagination.limit=500" + (k ? "&pagination.key=" + encodeURIComponent(k) : ""));
          for (const ub of d.unbonding_responses || []) for (const e of ub.entries || []) entries.push({ h: Number(e.creation_height), d: ub.delegator_address, v: ub.validator_address, a: Number(e.balance) / 1e6, c: e.completion_time });
          k = d.pagination && d.pagination.next_key;
          if (!k) break;
        }
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    const sum = (st) => vals.filter((v) => v.status === st).reduce((t, v) => t + Number(v.tokens) / 1e6, 0);
    const cnt = (st) => vals.filter((v) => v.status === st).length;
    const ubd = entries.reduce((t, e) => t + e.a, 0);
    const notBonded = Number(pool.not_bonded_tokens) / 1e6;
    const onUnbonded = sum("BOND_STATUS_UNBONDED"), onUnbonding = sum("BOND_STATUS_UNBONDING");
    const topUnbonded = vals.filter((v) => v.status !== "BOND_STATUS_BONDED").map((v) => ({ v: v.operator_address, name: v.description.moniker, status: v.status.replace("BOND_STATUS_", "").toLowerCase(), jailed: !!v.jailed, tokens: Number(v.tokens) / 1e6 })).sort((a, b) => b.tokens - a.tokens).slice(0, 10);
    return {
      entries,
      reconcile: {
        notBondedPool: notBonded,
        unbondingDelegations: ubd,
        unbondingEntries: entries.length,
        stakeOnUnbondedValidators: onUnbonded,
        unbondedValidators: cnt("BOND_STATUS_UNBONDED"),
        stakeOnUnbondingValidators: onUnbonding,
        unbondingValidators: cnt("BOND_STATUS_UNBONDING"),
        explained: ubd + onUnbonded + onUnbonding,
        difference: notBonded - (ubd + onUnbonded + onUnbonding),
        topNonBonded: topUnbonded,
      },
    };
  }
  writeJson("staking-events.json", s);
  let chainUb = null;
  try { chainUb = await chainUnbonding(); log("chain unbonding", JSON.stringify(chainUb.reconcile).slice(0, 400)); } catch (e) { log("chain unbonding failed", e.message); }
  const waveEntries = chainUb ? chainUb.entries.map((u) => ({ h: u.h, t: null, d: u.d, v: u.v, a: u.a, c: u.c })) : unbonding;
  writeJson("staking-flows.json", {
    generatedAt: new Date().toISOString(),
    source: chainUb ? "chain" : "tx-index",
    note: chainUb
      ? "Unbonding entries read from chain state for every validator. Includes undelegations made through contracts and excludes cancelled unbondings."
      : "From undelegate messages in the public tx index (chain-state read failed on this run).",
    reconcile: chainUb ? chainUb.reconcile : null,
    unbonding: waveEntries,
    undelegations: undelRecent,
    redelegations: redel,
    cancels: s.cancels.length,
  });
  log("done", "unbonding pending", unbonding.length, "redelegations 30d", redel.length);
}
main().catch((e) => { console.error(e); process.exit(1); });
