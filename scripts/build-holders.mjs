// Holders and rich list for LUNC (uluna) and USTC (uusd).
// Scans /cosmos/bank/v1beta1/denom_owners/<denom> page by page within a time budget and resumes on the next run.
// State: data/holders-scan.json (committed). Output: data/holders.json.
import fs from "fs";
const DATA = new URL("../data/", import.meta.url);
const LCDS = ["https://terra-classic-lcd.publicnode.com", "https://lcd.terra-classic.hexxagon.io"];
const BUDGET = Number(process.env.HOLDERS_BUDGET_MS || 8 * 60000);
const LIMIT = 2000;
const TOPN = 300;
const MODULES = {
  terra1fl48vsnmsdzcv85q5d2q4z5ajdha8yu3nln0mh: "Bonded tokens pool",
  terra1tygms3xhhs3yv487phx3dw4a95jn7t7l8l07dr: "Not-bonded tokens pool",
  terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu: "Burn module",
  terra1jv65s3grqf6v6jl3dp4t6c9t9rk99cd8pm7utl: "Distribution module (community pool + staking rewards)",
  terra1jgp27m8fykex4e4jtt0l7ze8q528ux2lh4zh0f: "Oracle pool",
  terra17xpfvakm2amg962yls6f84z3kell8c5lkaeqfa: "Fee collector",
  terra10d07y265gmmuvt4z0w9aw880jnsr700juxf95n: "Governance module",
  terra1yl6hdjhmkf37639730gffanpzndzdpmhgmvf4r: "IBC transfer escrow",
  terra1xds4f0m87ajl3a6az6s2enhxrd0wta48kzx23l: "Wasm module",
  terra1m3h30wlvsf8llruxtpukdvsy0km2kum8w4ac9q: "Mint module",
  terra1untf85jwv3kt0puyyc39myxjvplagr3wstgs5s: "Market module",
  terra1vmafl8f3s6uuzwnxkqz0eza47v6ecn0t0yeca7: "Treasury module",
  terra1vlthgax23ca9syk7xgaz347xmf4nunefpvvhws: "Interchain accounts",
};
// Exchange wallets are labelled only with a cited public source. None are confirmed yet.
const EXCHANGES = {
  terra1lsmt5a8vqqus5fwslx8pyyemgjtg4y6uvj5ry9: { name: "Binance cold wallet", source: "Governance proposal #12239 (v4.2.0 upgrade)", sourceUrl: "https://finder.terraclassic.community/columbus-5/gov/12239" },
  terra1tf9mt0tt84mn26zccazpeduf7axvw6a7yy9u7x: { name: "Binance hot wallet", source: "Governance proposal #12239 (v4.2.0 upgrade)", sourceUrl: "https://finder.terraclassic.community/columbus-5/gov/12239" },
  terra18vnrzlzm2c4xfsx382pj2xndqtt00rvhu24sqe: { name: "Binance burn wallet", source: "lunc.asia Binance LUNC Burn", sourceUrl: "https://lunc.asia/binance-lunc-burn" },
};
const BUCKETS = [
  ["< 1", 0, 1], ["1 – 1K", 1, 1e3], ["1K – 100K", 1e3, 1e5], ["100K – 1M", 1e5, 1e6],
  ["1M – 10M", 1e6, 1e7], ["10M – 100M", 1e7, 1e8], ["100M – 1B", 1e8, 1e9], ["≥ 1B", 1e9, Infinity],
];
const log = (...a) => console.log(new Date().toISOString(), ...a);
const read = (n, fb) => { try { return JSON.parse(fs.readFileSync(new URL(n, DATA), "utf8")); } catch (e) { return fb; } };
const write = (n, v) => fs.writeFileSync(new URL(n, DATA), JSON.stringify(v));
const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
async function get(path) {
  let err;
  for (let i = 0; i < 6; i++) {
    for (const b of LCDS) {
      try { const r = await fetch(b + path, { signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); err = new Error(b + " " + r.status); } catch (e) { err = e; }
    }
    await sleep(1500 * (i + 1));
  }
  throw err;
}
function fresh(denom) {
  return { denom, key: "", pages: 0, count: 0, sum: 0, buckets: BUCKETS.map(() => ({ n: 0, amount: 0 })), top: [], startedAt: new Date().toISOString(), done: false };
}
async function scan(st, deadline) {
  while (!st.done && Date.now() < deadline) {
    const d = await get("/cosmos/bank/v1beta1/denom_owners/" + st.denom + "?pagination.limit=" + LIMIT + (st.key ? "&pagination.key=" + encodeURIComponent(st.key) : ""));
    for (const o of d.denom_owners || []) {
      if (o.balance.denom !== st.denom) continue;
      const a = Number(o.balance.amount) / 1e6;
      if (!(a > 0)) continue;
      st.count++; st.sum += a;
      const bi = BUCKETS.findIndex((b) => a >= b[1] && a < b[2]);
      st.buckets[bi].n++; st.buckets[bi].amount += a;
      if (st.top.length < TOPN || a > st.top[st.top.length - 1].a) {
        st.top.push({ addr: o.address, a });
        st.top.sort((x, y) => y.a - x.a);
        if (st.top.length > TOPN) st.top.length = TOPN;
      }
    }
    st.pages++;
    st.key = (d.pagination && d.pagination.next_key) || "";
    if (!st.key) { st.done = true; st.finishedAt = new Date().toISOString(); }
    if (st.pages % 50 === 0) log(st.denom, "pages", st.pages, "holders", st.count);
  }
  return st;
}
async function isContract(addr) {
  try { const r = await fetch(LCDS[0] + "/cosmwasm/wasm/v1/contract/" + addr, { signal: AbortSignal.timeout(15000) }); if (r.status === 404 || r.status === 400 || r.status === 500) return null; if (!r.ok) return null; const j = await r.json(); return j.contract_info ? (j.contract_info.label && j.contract_info.label !== addr ? j.contract_info.label : "") : null; } catch (e) { return null; }
}
async function refreshTop(list, denom) {
  // Balances of the top list change between scans; refresh them from current state.
  for (const t of list) {
    try { const b = await get("/cosmos/bank/v1beta1/balances/" + t.addr + "/by_denom?denom=" + denom); t.a = Number(b.balance.amount) / 1e6; } catch (e) {}
  }
  list.sort((x, y) => y.a - x.a);
}
async function main() {
  const all = read("holders-scan.json", {});
  const out = read("holders.json", { denoms: {} });
  out.denoms = out.denoms || {};
  const deadline = Date.now() + BUDGET;
  for (const denom of ["uluna", "uusd"]) {
    let st = all[denom] && all[denom].scan ? all[denom].scan : fresh(denom);
    // restart a finished scan once it is older than 20h, so the count gets a daily trend
    if (st.done && Date.now() - Date.parse(st.finishedAt) > 20 * 3600e3) {
      all[denom].prev = { count: st.count, at: st.finishedAt };
      st = fresh(denom);
    }
    if (!st.done && Date.now() < deadline) {
      try { await scan(st, deadline); } catch (e) { log(denom, "scan error", e.message); }
    }
    all[denom] = all[denom] || {};
    all[denom].scan = st;
    log(denom, "pages", st.pages, "holders", st.count, "done", st.done);
    if (st.done) {
      const top = st.top.slice(0, 100).map((t) => ({ ...t }));
      await refreshTop(top, denom);
      const supply = Number((await get("/cosmos/bank/v1beta1/supply/by_denom?denom=" + denom)).amount.amount) / 1e6;
      for (const t of top) {
        if (MODULES[t.addr]) { t.kind = "module"; t.label = MODULES[t.addr]; continue; }
        if (EXCHANGES[t.addr]) { t.kind = "exchange"; t.label = EXCHANGES[t.addr].name; t.source = EXCHANGES[t.addr].source; t.sourceUrl = EXCHANGES[t.addr].sourceUrl; continue; }
        const c = await isContract(t.addr);
        if (c != null) { t.kind = "contract"; t.label = c ? "Contract · " + c : "Contract"; }
      }
      const hist = (out.denoms[denom] && out.denoms[denom].history) || [];
      const day = st.finishedAt.slice(0, 10);
      const h2 = hist.filter((h) => h.d !== day).concat([{ d: day, count: st.count }]).slice(-180);
      const share = (n) => top.slice(0, n).reduce((s, t) => s + t.a, 0) / supply;
      const exTop = top.filter((t) => t.kind !== "module");
      out.denoms[denom] = {
        symbol: denom === "uluna" ? "LUNC" : "USTC",
        count: st.count,
        scannedAt: st.finishedAt,
        scanStartedAt: st.startedAt,
        supply,
        buckets: BUCKETS.map((b, i) => ({ label: b[0], n: st.buckets[i].n, amount: Math.round(st.buckets[i].amount) })),
        top10Share: share(10),
        top50Share: share(50),
        top100Share: share(100),
        top10ShareExModules: exTop.slice(0, 10).reduce((s, t) => s + t.a, 0) / supply,
        top: top.map((t, i) => ({ rank: i + 1, addr: t.addr, amount: Math.round(t.a), share: t.a / supply, kind: t.kind || null, label: t.label || null, source: t.source || null, sourceUrl: t.sourceUrl || null })),
        history: h2,
      };
    } else if (!out.denoms[denom]) {
      out.denoms[denom] = { symbol: denom === "uluna" ? "LUNC" : "USTC", count: null, progress: { pages: st.pages, holdersSoFar: st.count } };
    } else if (out.denoms[denom].count == null) {
      out.denoms[denom].progress = { pages: st.pages, holdersSoFar: st.count };
    }
  }
  out.generatedAt = new Date().toISOString();
  out.note = "Holder counts are bank balances of the denom from /cosmos/bank/v1beta1/denom_owners, scanned in pages across runs. Staked LUNC sits in the bonded and not-bonded pool module accounts, so delegators are counted through those pools, not individually.";
  write("holders-scan.json", all);
  write("holders.json", out);
  const L = out.denoms.uluna;
  log("holders.json", L && L.count, L && L.top10Share);
}
main().catch((e) => { console.error(e); process.exit(1); });
