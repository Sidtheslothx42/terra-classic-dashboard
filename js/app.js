// Terra Classic (LUNC) dashboard. Read-only: public LCD/RPC, CoinGecko/CoinPaprika, DefiLlama.
// No wallet connection. Every displayed time is UTC.
(function () {
  "use strict";
  const F = TG_FMT;
  const C = TC_CHARTS;
  const LCDS = ["https://terra-classic-lcd.publicnode.com", "https://lcd.terra-classic.hexxagon.io"];
  const BURN = "terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu";
  const ORACLE = "terra1jgp27m8fykex4e4jtt0l7ze8q528ux2lh4zh0f";
  const GOV = "https://sidtheslothx42.github.io/terra-governance-tracker/#overview/lunc";
  const FINDER_ACC = "https://finder.terraclassic.community/columbus-5/account/";
  const FINDER_VAL = "https://finder.terraclassic.community/columbus-5/staking/";
  const TABS = ["overview", "price", "tax", "burns", "supply", "validators", "staking", "treasury", "defi", "activity", "holders", "chain", "alerts"];
  const COL = { lunc: "#4f8cff", burn: "#c1121f", burnSoft: "#e0242f", good: "#3ecf8e", warn: "#f0a43e", bad: "#f0635f", oracle: "#b06cf0", community: "#f2c14e", unbond: "#f0a43e", liquid: "#5b6475", ustc: "#3ecf8e", direct: "#f2c14e" };

  const S = { snap: null, history: null, burns: null, prices: null, live: {}, source: {}, errors: [], tab: "overview", loadedAt: null, priceChart: null, valSort: { key: "tokens", dir: -1 }, burnMode: "day", burnAsset: "lunc" };

  // ---------- helpers ----------
  const $ = (id) => document.getElementById(id);
  const esc = F.esc;
  function compact(v, d) {
    if (v == null || !isFinite(v)) return "—";
    const a = Math.abs(v);
    if (a >= 1e12) return (v / 1e12).toFixed(d == null ? 2 : d) + "T";
    if (a >= 1e9) return (v / 1e9).toFixed(d == null ? 2 : d) + "B";
    if (a >= 1e6) return (v / 1e6).toFixed(d == null ? 2 : d) + "M";
    if (a >= 1e3) return (v / 1e3).toFixed(d == null ? 1 : d) + "K";
    return v.toFixed(d == null ? 0 : d);
  }
  function price(v) {
    if (v == null || !isFinite(v)) return "—";
    if (v >= 1) return "$" + v.toFixed(4);
    if (v >= 0.01) return "$" + v.toFixed(5);
    return "$" + v.toFixed(8).replace(/0+$/, "");
  }
  function usd(v) {
    if (v == null || !isFinite(v)) return "—";
    if (Math.abs(v) >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (Math.abs(v) >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (Math.abs(v) >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return "$" + v.toFixed(2);
  }
  function pctv(x, d) { if (x == null || !isFinite(x)) return "—"; return (x * 100).toFixed(d == null ? 2 : d) + "%"; }
  function chg(x) {
    if (x == null || !isFinite(x)) return '<span class="flat">—</span>';
    const cls = x > 0.05 ? "up" : x < -0.05 ? "down" : "flat";
    return '<span class="' + cls + '">' + (x > 0 ? "▲ " : x < 0 ? "▼ " : "") + Math.abs(x).toFixed(2) + "%</span>";
  }
  function signed(v, fmt) { if (v == null || !isFinite(v)) return "—"; return (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(Math.abs(v)); }
  const shortAddr = (a) => a.slice(0, 10) + "…" + a.slice(-5);
  const dayLabel = (d) => { const [y, m, dd] = d.split("-"); return Number(dd) + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]; };

  async function fetchJson(url, opts) {
    opts = opts || {};
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), opts.timeoutMs || 15000);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: Object.assign({ Accept: "application/json" }, opts.headers || {}), cache: opts.cache });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } finally { clearTimeout(t); }
  }
  let activeLcd = null;
  async function lcd(path) {
    const order = LCDS.slice();
    if (activeLcd) order.sort((a, b) => (a === activeLcd ? -1 : b === activeLcd ? 1 : 0));
    let err;
    for (const base of order) {
      try { const j = await fetchJson(base + path); activeLcd = base; return j; }
      catch (e) { err = e; }
    }
    throw err;
  }
  async function local(name) { return fetchJson(name + "?t=" + Math.floor(Date.now() / 60000), { cache: "no-cache" }); }

  // ---------- data loading ----------
  async function loadStatic() {
    const [snap, history, burns, prices] = await Promise.all([
      local("data/classic.json").catch((e) => { S.errors.push("snapshot: " + e.message); return null; }),
      local("data/history.json").catch(() => null),
      local("data/burns-daily.json").catch(() => null),
      local("data/prices.json").catch(() => null),
    ]);
    S.snap = snap; S.history = history; S.burns = burns; S.prices = prices;
  }

  async function loadLiveChain() {
    try {
      const [blk, lunc, ustc, pool, cp, oracle, tax, treasury, distr, burn] = await Promise.all([
        lcd("/cosmos/base/tendermint/v1beta1/blocks/latest"),
        lcd("/cosmos/bank/v1beta1/supply/by_denom?denom=uluna"),
        lcd("/cosmos/bank/v1beta1/supply/by_denom?denom=uusd"),
        lcd("/cosmos/staking/v1beta1/pool"),
        lcd("/cosmos/distribution/v1beta1/community_pool"),
        lcd("/cosmos/bank/v1beta1/balances/" + ORACLE),
        lcd("/terra/tax/v1beta1/params"),
        lcd("/terra/treasury/v1beta1/params"),
        lcd("/cosmos/distribution/v1beta1/params"),
        lcd("/cosmos/bank/v1beta1/balances/" + BURN),
      ]);
      const amt = (list, d) => { const c = (list || []).find((x) => x.denom === d); return c ? Number(c.amount) / 1e6 : 0; };
      S.live.chain = {
        height: Number(blk.block.header.height), time: blk.block.header.time, lcd: activeLcd,
        state: {
          supply: Number(lunc.amount.amount) / 1e6, ustcSupply: Number(ustc.amount.amount) / 1e6,
          bonded: Number(pool.pool.bonded_tokens) / 1e6, unbonding: Number(pool.pool.not_bonded_tokens) / 1e6,
          community: amt(cp.pool, "uluna"), communityUstc: amt(cp.pool, "uusd"),
          oracle: amt(oracle.balances, "uluna"), oracleUstc: amt(oracle.balances, "uusd"),
        },
        tax: { burnTaxRate: Number(tax.params.burn_tax_rate), burnTaxSplit: Number(treasury.params.burn_tax_split), oracleSplit: Number(treasury.params.oracle_split), communityTax: Number(distr.params.community_tax) },
        burnBalances: burn.balances,
      };
      S.source.chain = "live";
    } catch (e) {
      S.source.chain = S.snap ? "snapshot" : "none";
      S.errors.push("chain: " + e.message);
    }
  }

  async function loadLivePrices() {
    try {
      const j = await fetchJson("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=terra-luna,terrausd&price_change_percentage=24h,7d,30d", { timeoutMs: 12000 });
      const l = j.find((x) => x.id === "terra-luna"), u = j.find((x) => x.id === "terrausd");
      if (!l) throw new Error("no data");
      const pick = (x) => x && ({ price: x.current_price, change24h: x.price_change_percentage_24h_in_currency ?? x.price_change_percentage_24h, change7d: x.price_change_percentage_7d_in_currency ?? null, change30d: x.price_change_percentage_30d_in_currency ?? null, marketCap: x.market_cap, volume: x.total_volume, high24h: x.high_24h, low24h: x.low_24h, rank: x.market_cap_rank, circulating: x.circulating_supply, ath: x.ath, updatedAt: x.last_updated });
      S.live.prices = { source: "CoinGecko", lunc: pick(l), ustc: pick(u) };
      S.source.prices = "live";
      return;
    } catch (e) { /* fallback */ }
    try {
      const [l, u] = await Promise.all([
        fetchJson("https://api.coinpaprika.com/v1/tickers/lunc-terra-classic", { timeoutMs: 12000 }),
        fetchJson("https://api.coinpaprika.com/v1/tickers/ust-terrausd", { timeoutMs: 12000 }).catch(() => null),
      ]);
      const pick = (x) => x && ({ price: x.quotes.USD.price, change24h: x.quotes.USD.percent_change_24h, change7d: x.quotes.USD.percent_change_7d, change30d: x.quotes.USD.percent_change_30d, marketCap: x.quotes.USD.market_cap, volume: x.quotes.USD.volume_24h, rank: x.rank, ath: x.quotes.USD.ath_price, updatedAt: x.last_updated });
      S.live.prices = { source: "CoinPaprika", lunc: pick(l), ustc: pick(u) };
      S.source.prices = "live";
    } catch (e) {
      S.source.prices = S.snap && S.snap.prices ? "snapshot" : "none";
    }
  }

  // ---------- derived ----------
  function chain() {
    if (S.live.chain) return Object.assign({}, S.live.chain, { from: "live" });
    if (S.snap) return { height: S.snap.chain.height, time: S.snap.chain.time, lcd: S.snap.chain.lcd, state: S.snap.state, tax: S.snap.tax, burnBalances: S.snap.burnModule.balances, from: "snapshot" };
    return null;
  }
  function px() {
    if (S.live.prices) return S.live.prices;
    if (S.snap && S.snap.prices) return Object.assign({ snapshotAt: S.snap.generatedAt }, S.snap.prices);
    return null;
  }
  function taxSplit(t) {
    // Mirrors x/tax ProcessTaxSplits in classic-terra/core.
    const split = t.burnTaxSplit, osr = t.oracleSplit, ct = t.communityTax;
    const denom = ct * osr + 1 - ct;
    const adj = denom > 0 ? ct * (osr / denom) : ct;
    const community = split * adj;
    const oracle = (split - community) * osr;
    const burn = 1 - community - oracle;
    return { burn, community, oracle };
  }
  function burnDays() {
    if (!S.burns) return [];
    const today = new Date().toISOString().slice(0, 10);
    return S.burns.days.map((d, i) => Object.assign({}, d, { partial: d.d === today || i === 0, lunc: d.taxLunc + d.directLunc, ustc: d.taxUstc + d.directUstc }));
  }
  function sumDays(days, key) { return days.reduce((s, d) => s + (d[key] || 0), 0); }

  // ---------- tooltip ----------
  const tip = () => $("tip");
  function showTip(ev, html) {
    const t = tip();
    if (!ev) { t.hidden = true; return; }
    t.innerHTML = html; t.hidden = false;
    const x = Math.min(ev.clientX + 14, window.innerWidth - t.offsetWidth - 8);
    const y = Math.min(ev.clientY + 14, window.innerHeight - t.offsetHeight - 8);
    t.style.left = Math.max(4, x) + "px"; t.style.top = Math.max(4, y) + "px";
  }
  function bindTips(scope) {
    scope.querySelectorAll("[data-tip]").forEach((el) => {
      el.addEventListener("pointermove", (ev) => showTip(ev, el.getAttribute("data-tip")));
      el.addEventListener("pointerleave", () => showTip(null));
    });
  }

  // ---------- components ----------
  function hero(k, v, sub, cls, spark) {
    return '<div class="hero ' + (cls || "") + '"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + (sub || "") + "</div>" + (spark || "") + "</div>";
  }
  function stackBar(parts, tall) {
    const total = parts.reduce((s, p) => s + p.value, 0) || 1;
    return '<div class="stack' + (tall ? " tall" : "") + '">' + parts.map((p) => '<i style="width:' + ((p.value / total) * 100).toFixed(3) + "%;background:" + p.color + '" data-tip="' + esc(p.label + ": " + compact(p.value) + " (" + pctv(p.value / total, 2) + ")") + '"></i>').join("") + "</div>" +
      '<div class="legend">' + parts.map((p) => '<span><i class="sw" style="background:' + p.color + '"></i>' + esc(p.label) + " <b>" + compact(p.value) + "</b> " + pctv(p.value / total, 1) + "</span>").join("") + "</div>";
  }
  function param(k, v, s) { return '<div class="param"><div class="k">' + k + '</div><div class="v">' + v + '</div>' + (s ? '<div class="s">' + s + "</div>" : "") + "</div>"; }

  function barsChart(items, opts) {
    opts = opts || {};
    const max = Math.max(...items.map((i) => i.value), 1e-12);
    return '<div class="bars">' + items.map((i) => {
      const h = (i.value / max) * 100;
      const segs = i.segs || [{ value: i.value, color: opts.color || COL.burn }];
      const tot = segs.reduce((s, x) => s + x.value, 0) || 1;
      return '<div class="b' + (i.partial ? " partial" : "") + '" data-tip="' + esc(i.tip || "") + '">' + segs.map((s) => '<i style="height:' + ((s.value / tot) * h).toFixed(2) + "%;background:" + s.color + '"></i>').join("") + "</div>";
    }).join("") + "</div>" +
      '<div class="bars-x"><span>' + esc(items.length ? items[0].x : "") + "</span><span>" + esc(items.length ? items[Math.floor(items.length / 2)].x : "") + "</span><span>" + esc(items.length ? items[items.length - 1].x : "") + "</span></div>";
  }

  function lineSvg(points, w, h, color, fmt) {
    if (!points || points.length < 2) return '<div class="note">Not enough history yet.</div>';
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    let y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = (y1 - y0) * 0.1 || Math.abs(y1) * 0.01 || 1;
    y0 -= pad; y1 += pad;
    const padL = 58, padR = 8, padT = 8, padB = 20;
    const X = (x) => padL + ((x - x0) / (x1 - x0 || 1)) * (w - padL - padR);
    const Y = (y) => padT + (1 - (y - y0) / (y1 - y0 || 1)) * (h - padT - padB);
    let s = '<svg class="chart" viewBox="0 0 ' + w + " " + h + '" width="100%" style="display:block" role="img">';
    for (let i = 0; i <= 3; i++) {
      const v = y0 + ((y1 - y0) * i) / 3, y = Y(v);
      s += '<line x1="' + padL + '" x2="' + (w - padR) + '" y1="' + y + '" y2="' + y + '" stroke="#1f1f24"/>';
      s += '<text x="' + (padL - 5) + '" y="' + (y + 3) + '" text-anchor="end" fill="#8d93a0" font-size="10">' + esc((fmt || compact)(v)) + "</text>";
    }
    const pts = points.map((p) => X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join(" ");
    s += '<polygon fill="' + color + '" opacity="0.12" points="' + X(x0).toFixed(1) + "," + Y(y0).toFixed(1) + " " + pts + " " + X(x1).toFixed(1) + "," + Y(y0).toFixed(1) + '"/>';
    s += '<polyline fill="none" stroke="' + color + '" stroke-width="1.8" points="' + pts + '"/>';
    for (const p of points) s += '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="6" fill="transparent" data-tip="' + esc(F.utc(new Date(p[0]).toISOString()) + " · " + (fmt || compact)(p[1])) + '"/>';
    const f = (t) => { const d = new Date(t); return d.getUTCDate() + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]; };
    s += '<text x="' + padL + '" y="' + (h - 5) + '" fill="#8d93a0" font-size="10">' + f(x0) + "</text>";
    s += '<text x="' + (w - padR) + '" y="' + (h - 5) + '" text-anchor="end" fill="#8d93a0" font-size="10">' + f(x1) + " UTC</text>";
    return s + "</svg>";
  }

  // ---------- views ----------
  function priceSeries() {
    if (!S.prices || !S.prices.points) return [];
    return S.prices.points;
  }

  function renderOverview() {
    const c = chain(), p = px();
    const el = $("tab-overview");
    if (!c) { el.innerHTML = '<div class="card">Chain data unavailable.</div>'; return; }
    const st = c.state;
    const lp = p && p.lunc, up = p && p.ustc;
    const staked = st.bonded / st.supply;
    const hist = priceSeries();
    const sparkVals = hist.slice(-30).map((x) => x[1]);
    const days = burnDays();
    const full = days.filter((d) => !d.partial);
    const last30 = full.slice(-30);
    const burned30 = sumDays(last30, "lunc");
    const snap = S.snap || {};
    const infl = snap.inflation;
    const cards = [
      hero("LUNC price", price(lp && lp.price), lp ? chg(lp.change24h) + ' <span>24h</span> <span class="tag">' + esc(p.source) + "</span>" : "price unavailable", "blue", C.spark(sparkVals, 64, 22, lp && lp.change24h < 0 ? COL.bad : COL.good)),
      hero("Market cap", usd(lp && lp.marketCap), lp ? "rank #" + lp.rank + " · vol " + usd(lp.volume) : "", "blue"),
      hero("24h volume", usd(lp && lp.volume), lp ? "7d " + chg(lp.change7d) + " · 30d " + chg(lp.change30d) : "", ""),
      hero("Total supply", compact(st.supply) + " <small>LUNC</small>", "on-chain · block " + F.num(c.height), ""),
      hero("Bonded", compact(st.bonded) + " <small>LUNC</small>", pctv(staked, 1) + " of supply staked", "good"),
      hero("Staking APR", infl === 0 ? "No mint" : pctv(infl, 2), infl === 0 ? '<span class="tag">inflation 0%</span> rewards from fees' : "", infl === 0 ? "warn" : ""),
      hero("Community pool", compact(st.community) + " <small>LUNC</small>", compact(st.communityUstc) + " USTC + stables", ""),
      hero("USTC price", price(up && up.price), up ? chg(up.change24h) + " 24h · cap " + usd(up.marketCap) : "", ""),
      hero("USTC supply", compact(st.ustcSupply) + " <small>USTC</small>", "on-chain uusd", ""),
      hero("Burn tax", pctv(c.tax.burnTaxRate, 2), "of each taxed transfer", "red"),
    ];
    const split = taxSplit(c.tax);
    const supplyParts = supplyBreakdown(st);
    const vals = snap.validators || [];
    const nk = nakamoto(vals);
    el.innerHTML =
      '<div class="heroes">' + cards.join("") + "</div>" +
      '<div class="grid g-2-1">' +
        '<div class="card"><h3>LUNC price <span class="right">' + esc(S.prices ? S.prices.source : "") + " · UTC</span></h3>" + priceTools("ov") + '<div class="chart-wrap"><canvas id="priceCanvasOv"></canvas></div></div>' +
        '<div class="card"><h3>Burns · last 30 full days</h3><div class="big-num">' + compact(burned30) + ' <small>LUNC</small></div><div class="muted small">' + (lp ? usd(burned30 * lp.price) + " at current price · " : "") + compact(burned30 / 30) + '/day</div>' +
          barsChart(last30.map((d) => ({ x: dayLabel(d.d), value: d.lunc, tip: d.d + " UTC · " + compact(d.lunc) + " LUNC" })), { color: COL.burn }) +
          '<div class="note">Sent to the burn module. <a href="#burns">Burn details →</a></div></div>' +
      "</div>" +
      '<div class="grid g3">' +
        '<div class="card"><h3>Where 1,000 LUNC of tax goes</h3>' + taxFlow(c, 1000) + '<div class="note"><a href="#tax">Tax details →</a></div></div>' +
        '<div class="card"><h3>Supply breakdown</h3>' + stackBar(supplyParts) + '<div class="note"><a href="#supply">Supply details →</a></div></div>' +
        '<div class="card"><h3>Bonded set</h3>' +
          '<div class="params" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
          param("Active validators", (snap.validatorCounts && snap.validatorCounts.bonded) || vals.length, "max " + (snap.staking ? snap.staking.maxValidators : "—")) +
          param("Nakamoto coefficient", nk.n || "—", nk.n ? "validators holding > ⅓" : "") +
          param("Largest validator", vals.length ? pctv(vals[0].tokens / st.bonded, 1) : "—", vals.length ? esc(vals[0].moniker) : "") +
          param("Top 10 power", vals.length ? pctv(vals.slice(0, 10).reduce((s, v) => s + v.tokens, 0) / st.bonded, 1) : "—") +
          "</div>" +
          powerStrip(vals, st.bonded) +
          '<div class="note"><a href="#validators">Validator table →</a></div></div>' +
      "</div>" +
      '<div class="grid g2">' + govCard() +
        '<div class="card"><h3>Oracle vs market</h3>' + oracleCompare(lp) + "</div>" +
      "</div>";
    mountPriceChart("priceCanvasOv", "ov");
    bindTips(el);
  }

  function supplyBreakdown(st) {
    const liquid = st.supply - st.bonded - st.unbonding - st.community - st.oracle;
    return [
      { label: "Bonded", value: st.bonded, color: COL.lunc },
      { label: "Unbonding", value: st.unbonding, color: COL.unbond },
      { label: "Community pool", value: st.community, color: COL.community },
      { label: "Oracle pool", value: st.oracle, color: COL.oracle },
      { label: "Liquid / other", value: Math.max(liquid, 0), color: COL.liquid },
    ];
  }

  function nakamoto(vals) {
    const total = vals.reduce((s, v) => s + v.tokens, 0);
    let cum = 0;
    for (let i = 0; i < vals.length; i++) { cum += vals[i].tokens; if (cum > total / 3) return { n: i + 1, total }; }
    return { n: null, total };
  }

  function powerStrip(vals, bonded) {
    if (!vals.length) return "";
    const colors = ["#4f8cff", "#3b73d9", "#6ea0ff", "#2f5fbf", "#8fb6ff"];
    const top = vals.slice(0, 10);
    const rest = bonded - top.reduce((s, v) => s + v.tokens, 0);
    const parts = top.map((v, i) => ({ label: "#" + (i + 1) + " " + v.moniker, value: v.tokens, color: colors[i % colors.length] })).concat([{ label: "Others", value: rest, color: "#3a3f4b" }]);
    return '<div style="margin-top:10px">' + stackBar(parts).replace(/<div class="legend">[\s\S]*<\/div>$/, "") + "</div>";
  }

  function taxFlow(c, amount) {
    const s = taxSplit(c.tax);
    const rows = [
      { label: "🔥 Burned", v: amount * s.burn, color: COL.burn },
      { label: "Community pool", v: amount * s.community, color: COL.community },
      { label: "Oracle pool", v: amount * s.oracle, color: COL.oracle },
    ];
    return '<div class="flow-dst">' + rows.map((r) => '<div class="flow-row"><span>' + r.label + '</span><div class="track"><i style="width:' + ((r.v / amount) * 100).toFixed(2) + "%;background:" + r.color + '"></i></div><span class="amt">' + r.v.toFixed(0) + " · " + pctv(r.v / amount, 0) + "</span></div>").join("") + "</div>";
  }

  function govCard() {
    const g = S.snap && S.snap.governance;
    let body = '<div class="muted small">Governance snapshot unavailable.</div>';
    if (g) {
      const open = g.open.length ? g.open.map((p) => '<div class="prow"><span class="tag ' + (p.status === "voting" ? "good" : "warn") + '">#' + p.id + '</span><span class="t">' + esc(p.title) + '</span><span class="tally-cell muted small">' + F.utc(p.end) + "</span></div>").join("") : '<div class="muted small">No proposals in voting or deposit.</div>';
      const recent = g.recent.filter((p) => p.status === "passed" || p.status === "rejected").slice(0, 5).map((p) => {
        const t = p.tally;
        return '<div class="prow"><span class="tag ' + (p.status === "passed" ? "good" : "bad") + '">#' + p.id + '</span><span class="t" title="' + esc(p.title) + '">' + esc(p.title) + '</span><span class="tally-cell">' + (t ? '<div class="tally"><i style="width:' + t.yes * 100 + '%;background:' + COL.good + '"></i><i style="width:' + t.abstain * 100 + '%;background:#7d8799"></i><i style="width:' + t.no * 100 + '%;background:' + COL.bad + '"></i><i style="width:' + t.veto * 100 + '%;background:' + COL.oracle + '"></i></div><div class="muted" style="font-size:10.5px">Yes ' + pctv(t.yes, 1) + " · " + esc(p.status) + "</div>" : "") + "</span></div>";
      }).join("");
      body = '<div class="small muted" style="margin-bottom:4px">Open now</div><div class="plist">' + open + '</div><div class="small muted" style="margin:10px 0 4px">Recent results</div><div class="plist">' + recent + "</div>";
    }
    return '<div class="card"><h3>Governance <span class="right"><a href="' + GOV + '">Open LUNC governance tracker ↗</a></span></h3>' + body + "</div>";
  }

  function oracleCompare(lp) {
    const snap = S.snap;
    if (!snap || !snap.oracle) return '<div class="muted small">Oracle data unavailable.</div>';
    const usdRate = snap.oracle.rates.find((r) => r.denom === "uusd");
    const o = usdRate ? usdRate.amount : null;
    const m = lp ? lp.price : null;
    const diff = o && m ? m / o - 1 : null;
    return '<div class="params" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
      param("Oracle USD / LUNC", price(o), "validator votes") +
      param("Market price", price(m), lp ? "market feed" : "") +
      param("Market vs oracle", diff == null ? "—" : signed(diff * 100, (v) => v.toFixed(2) + "%"), diff == null ? "" : Math.abs(diff) < 0.03 ? '<span class="tag good">aligned</span>' : '<span class="tag warn">gap</span>') +
      "</div>" +
      '<div class="note">Oracle snapshot ' + F.utc(snap.generatedAt) + '. <a href="#chain">All oracle rates →</a></div>';
  }

  function priceTools(id) {
    return '<div class="chart-tools"><div class="seg" data-range="' + id + '">' +
      [["7", "7d"], ["30", "30d"], ["90", "90d"], ["365", "1y"], ["0", "All"]].map((r) => '<button type="button" data-days="' + r[0] + '"' + (r[0] === "90" ? ' class="on"' : "") + ">" + r[1] + "</button>").join("") +
      '</div><button type="button" class="btn" data-reset="' + id + '">Reset zoom</button><span class="hint">Scroll or pinch to zoom · drag to pan · double-click to reset</span></div>';
  }

  function mountPriceChart(canvasId, id) {
    const cv = $(canvasId);
    if (!cv) return;
    const pts = priceSeries();
    if (!pts.length) { cv.parentElement.innerHTML = '<div class="note">Price history unavailable.</div>'; return; }
    const chart = C.timeChart(cv, {
      height: id === "ov" ? 280 : 420,
      series: [
        { name: "Volume", color: "rgba(79,140,255,0.28)", axis: "r", type: "bar", points: pts.map((p) => [p[0], p[2]]) },
        { name: "Price", color: COL.lunc, axis: "l", points: pts.map((p) => [p[0], p[1]]), fill: "rgba(79,140,255,0.25)" },
      ],
      fmtL: (v) => price(v),
      fmtR: (v) => usd(v),
      tip: (ev, h) => {
        if (!ev) return showTip(null);
        showTip(ev, "<b>" + F.utc(new Date(h.t).toISOString()) + "</b><br>Price " + price(h.vals.Price) + "<br>Volume " + usd(h.vals.Volume));
      },
    });
    chart.setRange(90 * 86400e3);
    document.querySelectorAll('[data-range="' + id + '"] button').forEach((b) => b.addEventListener("click", () => {
      document.querySelectorAll('[data-range="' + id + '"] button').forEach((x) => x.classList.toggle("on", x === b));
      const d = Number(b.dataset.days);
      chart.setRange(d ? d * 86400e3 : 0);
    }));
    const rb = document.querySelector('[data-reset="' + id + '"]');
    if (rb) rb.addEventListener("click", () => chart.reset());
  }

  function renderPrice() {
    const p = px();
    const lp = p && p.lunc, up = p && p.ustc;
    const el = $("tab-price");
    const pts = priceSeries();
    const ath = lp && lp.ath;
    el.innerHTML =
      '<div class="heroes">' +
        hero("LUNC price", price(lp && lp.price), lp ? chg(lp.change24h) + " 24h" : "", "blue") +
        hero("7 days", lp ? chg(lp.change7d) : "—", "", "") +
        hero("30 days", lp ? chg(lp.change30d) : "—", "", "") +
        hero("24h high / low", lp ? price(lp.high24h) : "—", lp ? "low " + price(lp.low24h) : "", "") +
        hero("Market cap", usd(lp && lp.marketCap), lp ? "rank #" + lp.rank : "", "blue") +
        hero("Circulating", lp && lp.circulating ? compact(lp.circulating) : "—", p ? esc(p.source) + " figure" : "", "") +
        hero("From ATH", lp && ath ? pctv(lp.price / ath - 1, 2) : "—", ath ? "ATH " + price(ath) : "", "") +
        hero("USTC", price(up && up.price), up ? chg(up.change24h) + " · " + (up.price ? pctv(up.price - 1, 2) + " vs $1" : "") : "", "") +
        hero("Source", p ? esc(p.source) : "—", p && p.snapshotAt ? "snapshot " + F.utc(p.snapshotAt) : lp && lp.updatedAt ? F.utc(lp.updatedAt) : "", "") +
        hero("History", pts.length ? pts.length + " pts" : "—", pts.length ? F.utc(new Date(pts[0][0]).toISOString(), { dateOnly: true }) + " →" : "", "") +
      "</div>" +
      '<div class="card"><h3>LUNC price and volume <span class="right">' + esc(S.prices ? S.prices.source : "") + " · daily · UTC</span></h3>" + priceTools("px") + '<div class="chart-wrap"><canvas id="priceCanvas"></canvas></div><div class="note">Blue line: price (left axis). Bars: 24h volume (right axis).</div></div>' +
      '<div class="card"><h3>USTC</h3><div class="params">' +
        param("Price", price(up && up.price), up ? chg(up.change24h) + " 24h" : "") +
        param("Market cap", usd(up && up.marketCap), up && up.rank ? "rank #" + up.rank : "") +
        param("24h volume", usd(up && up.volume)) +
        param("On-chain supply", chain() ? compact(chain().state.ustcSupply) + " USTC" : "—") +
      "</div></div>";
    mountPriceChart("priceCanvas", "px");
    bindTips(el);
  }

  function renderTax() {
    const c = chain();
    const el = $("tab-tax");
    if (!c) { el.innerHTML = '<div class="card">Chain data unavailable.</div>'; return; }
    const t = Object.assign({}, S.snap ? S.snap.tax : {}, c.tax);
    const s = taxSplit(t);
    const rate = t.burnTaxRate;
    const days = burnDays().filter((d) => !d.partial);
    const last30 = days.slice(-30);
    const taxLunc30 = sumDays(last30, "taxLunc");
    const grossTax30 = s.burn ? taxLunc30 / s.burn : null;
    el.innerHTML =
      '<div class="heroes">' +
        hero("Burn tax rate", pctv(rate, 2), "x/tax burn_tax_rate", "red") +
        hero("Burned share of tax", pctv(s.burn, 1), pctv(rate * s.burn, 3) + " of transfer", "red") +
        hero("Community pool share", pctv(s.community, 1), pctv(rate * s.community, 3) + " of transfer", "") +
        hero("Oracle pool share", pctv(s.oracle, 1), pctv(rate * s.oracle, 3) + " of transfer", "") +
        hero("Tax collected · 30d", grossTax30 == null ? "—" : compact(grossTax30) + " <small>LUNC</small>", "implied from burned LUNC ÷ burn share", "") +
      "</div>" +
      '<div class="grid g2">' +
        '<div class="card"><h3>Where each 1,000 LUNC of tax goes</h3>' +
          '<div class="split-flow"><div class="flow-src"><div class="muted small">Tax collected</div><div class="v">1,000</div><div class="muted small">LUNC</div></div><div class="flow-arrow">→</div>' + taxFlow(c, 1000) + "</div>" +
          '<div style="margin-top:12px">' + stackBar([{ label: "Burned", value: s.burn, color: COL.burn }, { label: "Community pool", value: s.community, color: COL.community }, { label: "Oracle pool", value: s.oracle, color: COL.oracle }].map((x) => Object.assign({}, x, { value: x.value * 1000 }))) + "</div>" +
          '<div class="note">Computed from on-chain params with the chain\'s tax-split logic: burn_tax_split ' + pctv(t.burnTaxSplit, 0) + " is set aside, community_tax " + pctv(t.communityTax, 0) + " of that goes to the community pool, oracle_split " + pctv(t.oracleSplit, 0) + " of the rest to the oracle pool, and the remainder is burned.</div></div>" +
        '<div class="card"><h3>Tax on a 1,000,000 LUNC transfer</h3>' +
          (function () {
            const tax = 1e6 * rate;
            const parts = [{ label: "Burned", value: tax * s.burn, color: COL.burn }, { label: "Community pool", value: tax * s.community, color: COL.community }, { label: "Oracle pool", value: tax * s.oracle, color: COL.oracle }];
            return '<div class="big-num">' + compact(tax) + ' <small>LUNC tax</small></div><div class="muted small">' + pctv(rate, 2) + " of 1,000,000 LUNC</div><div style=\"margin-top:10px\">" + stackBar(parts) + "</div>";
          })() +
          '<div class="note">Tax-exempt addresses listed by governance pay no burn tax.</div></div>' +
      "</div>" +
      '<div class="card"><h3>Tax parameters</h3><div class="params">' +
        param("burn_tax_rate", pctv(t.burnTaxRate, 2), "x/tax") +
        param("burn_tax_split", pctv(t.burnTaxSplit, 0), "share not burned") +
        param("oracle_split", pctv(t.oracleSplit, 0), "of non-community remainder") +
        param("community_tax", pctv(t.communityTax, 0), "x/distribution") +
        param("LUNC gas price", t.gasPriceUluna != null ? t.gasPriceUluna + " uluna" : "—", "minimum") +
                param("Epoch tax proceeds", t.epochTaxProceeds ? compact(t.epochTaxProceeds.lunc) + " LUNC" : "—", t.epochTaxProceeds ? compact(t.epochTaxProceeds.ustc) + " USTC" : "") +
        param("Oracle Tobin tax", S.snap && S.snap.oracle ? S.snap.oracle.params.tobin.map((x) => pctv(x, 0)).join(", ") : "—", "whitelist denoms") +
      "</div></div>" +
      '<div class="card"><h3>Daily tax burns <span class="right">LUNC sent from fee collector to burn module</span></h3>' +
        barsChart(days.slice(-90).map((d) => ({ x: dayLabel(d.d), value: d.taxLunc, tip: d.d + " UTC · " + compact(d.taxLunc) + " LUNC burned from tax · " + compact(d.taxUstc) + " USTC" })), { color: COL.burn }) +
        '<div class="note">Full UTC days only. History starts ' + (S.burns ? F.utc(S.burns.indexStart.time, { dateOnly: true }) : "—") + ", where the public tx index begins.</div></div>";
    bindTips(el);
  }

  function monthly(days, key) {
    const m = new Map();
    for (const d of days) {
      const k = d.d.slice(0, 7);
      m.set(k, (m.get(k) || 0) + (d[key] || 0));
    }
    return [...m.entries()].map(([k, v]) => ({ k, v }));
  }

  function renderBurns() {
    const c = chain();
    const el = $("tab-burns");
    const days = burnDays();
    if (!days.length) { el.innerHTML = '<div class="card">Burn history unavailable.</div>'; return; }
    const full = days.filter((d) => !d.partial);
    const today = days[days.length - 1];
    const totalLunc = sumDays(days, "lunc"), totalUstc = sumDays(days, "ustc");
    const directLunc = sumDays(days, "directLunc"), directUstc = sumDays(days, "directUstc");
    const last7 = full.slice(-7), prev7 = full.slice(-14, -7), last30 = full.slice(-30);
    const s7 = sumDays(last7, "lunc"), sp7 = sumDays(prev7, "lunc");
    const p = px(); const lp = p && p.lunc;
    const hist = S.history && S.history.points ? S.history.points : [];
    const first = hist[0];
    const supplyDrop = first && c ? first.supply - c.state.supply : null;
    const ustcDrop = first && c ? first.ustcSupply - c.state.ustcSupply : null;
    const burnBal = c ? (c.burnBalances || []) : [];
    const balLunc = burnBal.filter((b) => b.denom === "uluna").reduce((s, b) => s + Number(b.amount) / 1e6, 0);
    const balUstc = burnBal.filter((b) => b.denom === "uusd").reduce((s, b) => s + Number(b.amount) / 1e6, 0);

    const mode = S.burnMode, asset = S.burnAsset;
    let items;
    if (mode === "month") {
      const key = asset === "lunc" ? "lunc" : "ustc";
      items = monthly(days, key).map((m) => ({ x: F.monthLabel(m.k), value: m.v, partial: true, tip: m.k + " · " + compact(m.v) + " " + asset.toUpperCase(), segs: null }));
      // mark partial months: first and current
      if (items.length) { items[items.length - 1].partial = true; }
    } else if (mode === "cum") {
      let acc = 0;
      const key = asset === "lunc" ? "lunc" : "ustc";
      items = days.map((d) => { acc += d[key]; return { x: dayLabel(d.d), value: acc, tip: d.d + " UTC · cumulative " + compact(acc) + " " + asset.toUpperCase() }; });
    } else {
      items = days.map((d) => ({
        x: dayLabel(d.d), value: asset === "lunc" ? d.lunc : d.ustc, partial: d.partial,
        tip: d.d + " UTC" + (d.partial ? " (partial)" : "") + " · tax " + compact(asset === "lunc" ? d.taxLunc : d.taxUstc) + " · direct " + compact(asset === "lunc" ? d.directLunc : d.directUstc),
        segs: [{ value: asset === "lunc" ? d.taxLunc : d.taxUstc, color: COL.burn }, { value: asset === "lunc" ? d.directLunc : d.directUstc, color: COL.direct }],
      }));
    }

    const supplyPts = hist.map((h) => [Date.parse(h.t), h.supply]);
    el.innerHTML =
      '<div class="heroes">' +
        hero("Burn module balance", compact(balLunc) + " LUNC", compact(balUstc) + " USTC · burned at end of block", "red") +
        hero("LUNC burned since " + (S.burns ? dayLabel(S.burns.indexStart.time.slice(0, 10)) : ""), compact(totalLunc), (lp ? usd(totalLunc * lp.price) + " · " : "") + "to burn module", "red") +
        hero("USTC burned since start", compact(totalUstc), "to burn module", "") +
        hero("Last 7 full days", compact(s7) + " <small>LUNC</small>", sp7 ? chg((s7 / sp7 - 1) * 100) + " vs prior 7d" : "", "") +
        hero("Last 30 full days", compact(sumDays(last30, "lunc")) + " <small>LUNC</small>", compact(sumDays(last30, "lunc") / 30) + "/day", "") +
        hero("Today so far", today ? compact(today.lunc) + " <small>LUNC</small>" : "—", today ? today.d + " UTC · partial" : "", "") +
        hero("Direct sends to burn", compact(directLunc) + " <small>LUNC</small>", compact(directUstc) + " USTC · not from tax", "") +
        hero("Supply change", supplyDrop == null ? "—" : signed(-supplyDrop, compact) + " <small>LUNC</small>", first ? "since " + F.utc(first.t, { dateOnly: true }) : "", supplyDrop > 0 ? "good" : "") +
      "</div>" +
      '<div class="grid g-2-1">' +
        '<div class="card"><h3>Burn module <span class="right">terra1sk06…anxu</span></h3>' +
          '<div class="addr"><a href="' + FINDER_ACC + BURN + '">' + BURN + "</a></div>" +
          '<div class="params" style="margin-top:10px;grid-template-columns:repeat(3,minmax(0,1fr))">' +
            param("Account type", "Module · burn", "permission: burner") +
            param("Balance now", burnBal.length ? burnBal.length + " denoms" : "0", "emptied every block") +
            param("Indexed burn txs", S.burns ? F.num(S.burns.txCount) : "—", "since index start") +
          "</div>" +
          '<div class="note">Coins sent here are destroyed by the chain (supply falls), so the balance reads 0. Totals above are the sum of transfers into this module.</div></div>' +
        '<div class="card"><h3>Supply reduction</h3>' +
          '<div class="delta-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
            param("LUNC supply", supplyDrop == null ? "—" : signed(-supplyDrop, compact), first ? "from " + compact(first.supply) : "") +
            param("USTC supply", ustcDrop == null ? "—" : signed(-ustcDrop, compact), first ? "from " + compact(first.ustcSupply) : "") +
          "</div>" +
          '<div class="note">' + (first ? "Archive/snapshot history from " + F.utc(first.t) + "." : "") + " Supply change reflects burns net of any minting (inflation is " + pctv(S.snap ? S.snap.inflation : 0, 2) + ").</div></div>" +
      "</div>" +
      '<div class="card"><h3>Burn trend <span class="right">UTC days</span></h3>' +
        '<div class="chart-tools"><div class="seg" id="burnAsset"><button type="button" data-a="lunc"' + (asset === "lunc" ? ' class="on"' : "") + '>LUNC</button><button type="button" data-a="ustc"' + (asset === "ustc" ? ' class="on"' : "") + '>USTC</button></div>' +
        '<div class="seg" id="burnMode"><button type="button" data-m="day"' + (mode === "day" ? ' class="on"' : "") + '>Daily</button><button type="button" data-m="month"' + (mode === "month" ? ' class="on"' : "") + '>Monthly</button><button type="button" data-m="cum"' + (mode === "cum" ? ' class="on"' : "") + '>Cumulative</button></div>' +
        '<span class="hint"><i class="sw" style="background:' + COL.burn + '"></i> tax burns &nbsp;<i class="sw" style="background:' + COL.direct + '"></i> direct sends &nbsp;· faded = partial period</span></div>' +
        barsChart(items) +
        '<div class="note">Source: columbus-5 tx index, transfers to the burn module. Public index starts at block ' + (S.burns ? F.num(S.burns.indexStart.height) : "") + " (" + (S.burns ? F.utc(S.burns.indexStart.time) : "") + "). Days are assigned from block heights, so a few boundary transactions may land on the neighbouring day.</div></div>" +
      '<div class="grid g2">' +
        '<div class="card"><h3>Monthly LUNC burns</h3>' + monthCols(monthly(days, "lunc")) + "</div>" +
        '<div class="card"><h3>LUNC total supply <span class="right">archive + hourly snapshots</span></h3>' + lineSvg(supplyPts, 640, 220, COL.lunc, (v) => (v / 1e12).toFixed(4) + "T") + "</div>" +
      "</div>";
    $("burnAsset").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { S.burnAsset = b.dataset.a; renderBurns(); }));
    $("burnMode").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { S.burnMode = b.dataset.m; renderBurns(); }));
    bindTips(el);
  }

  function monthCols(rows) {
    const max = Math.max(...rows.map((r) => r.v), 1);
    return '<div class="cols">' + rows.map((r) => '<div class="c" data-tip="' + esc(r.k + " · " + compact(r.v) + " LUNC") + '"><div class="val">' + compact(r.v) + '</div><div class="bar" style="height:' + ((r.v / max) * 75).toFixed(1) + '%;background:' + COL.burn + '"></div><div class="lab">' + F.monthLabel(r.k) + "</div></div>").join("") + "</div>";
  }

  function renderSupply() {
    const c = chain();
    const el = $("tab-supply");
    if (!c) { el.innerHTML = '<div class="card">Chain data unavailable.</div>'; return; }
    const st = c.state;
    const parts = supplyBreakdown(st);
    const hist = S.history && S.history.points ? S.history.points : [];
    const p = px(); const lp = p && p.lunc;
    const first = hist[0];
    const bondedRatio = st.bonded / st.supply;
    const cp = (S.snap && S.snap.communityPool) || [];
    const stables = cp.filter((x) => x.denom !== "uluna").sort((a, b) => b.amount - a.amount);
    const names = { uusd: "USTC", ukrw: "KRTC", uidr: "IDTC", umnt: "MNTC", ujpy: "JPTC", usdr: "SDTC", ueur: "EUTC", ugbp: "GBTC", ucny: "CNTC", uaud: "AUTC", ucad: "CATC", uchf: "CHTC", usgd: "SGTC", uthb: "THTC", usek: "SETC", unok: "NOTC", udkk: "DKTC", uhkd: "HKTC", uinr: "INTC", umyr: "MYTC", uphp: "PHTC", utwd: "TWTC" };
    el.innerHTML =
      '<div class="heroes">' +
        hero("Total supply", compact(st.supply), "LUNC on-chain", "blue") +
        hero("Bonded", compact(st.bonded), pctv(bondedRatio, 2) + " of supply", "good") +
        hero("Unbonding", compact(st.unbonding), pctv(st.unbonding / st.supply, 2) + " of supply", "warn") +
        hero("Community pool", compact(st.community), pctv(st.community / st.supply, 2) + " of supply", "") +
        hero("Oracle pool", compact(st.oracle), pctv(st.oracle / st.supply, 2) + " of supply", "") +
        hero("Market cap", usd(lp && lp.marketCap), lp && lp.circulating ? "circulating " + compact(lp.circulating) : "", "blue") +
        hero("FDV", lp ? usd(lp.price * st.supply) : "—", "supply × price", "") +
        hero("USTC supply", compact(st.ustcSupply), "on-chain", "") +
      "</div>" +
      '<div class="grid g2">' +
        '<div class="card"><h3>Where the supply sits</h3><div class="donut-row">' +
          C.donut(parts, 190, 26, pctv(bondedRatio, 1), "bonded") +
          '<div class="kv-list">' + parts.map((x) => '<div class="kv-item"><i class="sw" style="background:' + x.color + '"></i><span>' + x.label + '</span><span class="amt">' + compact(x.value) + '</span><span class="pc">' + pctv(x.value / st.supply, 2) + "</span></div>").join("") + "</div>" +
        "</div>" +
        '<div class="gauge" data-tip="Bonded target parameter (seigniorage_burden_target) 67%"><i style="width:' + (bondedRatio * 100).toFixed(2) + '%"></i><b style="left:67%"></b></div>' +
        '<div class="muted small">Staked ratio ' + pctv(bondedRatio, 2) + " · marker: 67% bonded target parameter</div></div>" +
        '<div class="card"><h3>Community pool</h3><div class="params" style="grid-template-columns:repeat(2,minmax(0,1fr))">' + param("LUNC", compact(st.community)) + param("USTC", compact(st.communityUstc)) + "</div>" +
          '<div class="rates" style="margin-top:8px">' + stables.filter((x) => x.denom !== "uusd").slice(0, 22).map((x) => '<div class="rate"><div class="k">' + esc(names[x.denom] || x.denom) + '</div><div class="v">' + compact(x.amount) + "</div></div>").join("") + "</div></div>" +
      "</div>" +
      '<div class="grid g2">' +
        '<div class="card"><h3>Total supply trend <span class="right">' + (first ? "from " + F.utc(first.t, { dateOnly: true }) : "") + "</span></h3>" + lineSvg(hist.map((h) => [Date.parse(h.t), h.supply]), 640, 230, COL.lunc, (v) => (v / 1e12).toFixed(4) + "T") + "</div>" +
        '<div class="card"><h3>Bonded LUNC trend</h3>' + lineSvg(hist.map((h) => [Date.parse(h.t), h.bonded]), 640, 230, COL.good, (v) => compact(v)) + "</div>" +
        '<div class="card"><h3>Staked ratio trend</h3>' + lineSvg(hist.map((h) => [Date.parse(h.t), h.bonded / h.supply]), 640, 230, COL.lunc, (v) => pctv(v, 2)) + "</div>" +
        '<div class="card"><h3>USTC supply trend</h3>' + lineSvg(hist.map((h) => [Date.parse(h.t), h.ustcSupply]), 640, 230, COL.ustc, (v) => compact(v)) + "</div>" +
      "</div>" +
      '<div class="note">History combines archive state from the Hexxagon LCD (about 6-hourly samples)' + (S.history && S.history.archiveFrom ? " starting " + F.utc(S.history.archiveFrom.t) : "") + " with hourly snapshots from this site. Public nodes do not keep older state.</div>";
    bindTips(el);
  }

  function renderValidators() {
    const c = chain();
    const el = $("tab-validators");
    const snap = S.snap;
    const vals = (snap && snap.validators) || [];
    if (!vals.length) { el.innerHTML = '<div class="card">Validator snapshot unavailable.</div>'; return; }
    const bonded = vals.reduce((s, v) => s + v.tokens, 0);
    const nk = nakamoto(vals);
    const counts = snap.validatorCounts || {};
    const sorted = vals.slice().sort((a, b) => b.tokens - a.tokens);
    const comms = vals.map((v) => v.commission);
    const buckets = [[0, 0.025, "≤ 2.5%"], [0.025, 0.05, "2.5–5%"], [0.05, 0.1, "5–10%"], [0.1, 0.2, "10–20%"], [0.2, 1.01, "≥ 20%"]];
    const bucketRows = buckets.map(([lo, hi, lab], i) => {
      const inB = vals.filter((v) => (i === 0 ? v.commission <= hi : v.commission > lo && v.commission <= hi));
      return { lab, n: inB.length, power: inB.reduce((s, v) => s + v.tokens, 0) };
    });
    const wavg = vals.reduce((s, v) => s + v.commission * v.tokens, 0) / bonded;
    const med = comms.slice().sort((a, b) => a - b)[Math.floor(comms.length / 2)];
    const top10 = sorted.slice(0, 10).reduce((s, v) => s + v.tokens, 0) / bonded;

    const key = S.valSort.key, dir = S.valSort.dir;
    const rank = new Map(sorted.map((v, i) => [v.op, i + 1]));
    const rows = vals.slice().sort((a, b) => { const x = a[key], y = b[key]; return (typeof x === "string" ? x.localeCompare(y) : x - y) * dir; });
    const th = (k, label, cls) => '<th class="' + (cls || "") + (key === k ? " sorted" : "") + '" data-sort="' + k + '">' + label + (key === k ? (dir > 0 ? " ▲" : " ▼") : "") + "</th>";
    const maxPow = sorted[0].tokens;
    el.innerHTML =
      '<div class="heroes">' +
        hero("Active validators", counts.bonded || vals.length, "max set " + (snap.staking ? snap.staking.maxValidators : "—"), "blue") +
        hero("Nakamoto coefficient", nk.n || "—", "to exceed ⅓ of power", nk.n && nk.n < 7 ? "warn" : "good") +
        hero("Largest validator", pctv(sorted[0].tokens / bonded, 1), esc(sorted[0].moniker), sorted[0].tokens / bonded > 0.1 ? "warn" : "") +
        hero("Top 10 power", pctv(top10, 1), "", top10 > 0.66 ? "warn" : "") +
        hero("Median commission", pctv(med, 2), "power-weighted " + pctv(wavg, 2), "") +
        hero("Outside the set", (counts.unbonding != null ? counts.unbonding : "—") + " unbonding · " + (counts.unbonded != null ? counts.unbonded : "—") + " unbonded", (counts.total || "—") + " registered", "") +
      "</div>" +
      '<div class="grid g-2-1">' +
        '<div class="card"><h3>Voting power distribution</h3>' +
          '<div class="cols" style="height:190px;gap:2px">' + sorted.map((v, i) => '<div class="c" data-tip="' + esc("#" + (i + 1) + " " + v.moniker + " · " + compact(v.tokens) + " LUNC · " + pctv(v.tokens / bonded, 2) + " · commission " + pctv(v.commission, 1)) + '"><div class="bar" style="height:' + ((v.tokens / maxPow) * 95).toFixed(1) + "%;background:" + (i < nk.n ? COL.burnSoft : COL.lunc) + '"></div></div>').join("") + "</div>" +
          '<div class="bars-x"><span>#1</span><span>#' + Math.ceil(sorted.length / 2) + "</span><span>#" + sorted.length + "</span></div>" +
          '<div class="note"><i class="sw" style="background:' + COL.burnSoft + '"></i> top ' + nk.n + " validators together hold more than ⅓ of bonded power.</div></div>" +
        '<div class="card"><h3>Commission distribution</h3>' +
          '<div class="cols">' + bucketRows.map((b) => '<div class="c" data-tip="' + esc(b.lab + " · " + b.n + " validators · " + pctv(b.power / bonded, 1) + " of power") + '"><div class="val">' + b.n + '</div><div class="bar" style="height:' + ((b.n / Math.max(...bucketRows.map((x) => x.n), 1)) * 75).toFixed(1) + '%"></div><div class="lab">' + b.lab + "</div></div>").join("") + "</div>" +
          '<div class="params" style="margin-top:10px;grid-template-columns:repeat(2,minmax(0,1fr))">' + param("Min commission", snap.staking ? pctv(snap.staking.minCommission, 2) : "—") + param("Unbonding", snap.staking ? F.duration(parseInt(snap.staking.unbondingTime, 10)) : "—") + "</div></div>" +
      "</div>" +
      '<div class="card"><h3>Bonded validators <span class="right">click a column to sort · snapshot ' + F.utc(snap.generatedAt) + "</span></h3>" +
        '<div class="table-wrap"><table class="vals"><thead><tr>' + th("rank", "#") + th("moniker", "Validator", "l") + th("tokens", "Bonded LUNC") + th("share", "Power") + th("cum", "Cumulative") + th("commission", "Commission") + "<th>Explorer</th></tr></thead><tbody>" +
        (function () {
          let cum = 0; const cumMap = new Map();
          for (const v of sorted) { cum += v.tokens; cumMap.set(v.op, cum / bonded); }
          return rows.map((v) => { const share = v.tokens / bonded; return "<tr><td>" + rank.get(v.op) + '</td><td class="l">' + esc(v.moniker) + (v.jailed ? ' <span class="tag bad">jailed</span>' : "") + "</td><td>" + compact(v.tokens) + '</td><td><i class="pw" style="width:' + Math.max(2, (v.tokens / maxPow) * 70).toFixed(0) + 'px"></i>' + pctv(share, 2) + "</td><td>" + pctv(cumMap.get(v.op), 1) + "</td><td>" + pctv(v.commission, 2) + '</td><td><a href="' + FINDER_VAL + v.op + '">Finder ↗</a></td></tr>'; }).join("");
        })() +
        "</tbody></table></div></div>";
    el.querySelectorAll("th[data-sort]").forEach((h) => h.addEventListener("click", () => {
      const k = h.dataset.sort === "rank" || h.dataset.sort === "share" || h.dataset.sort === "cum" ? "tokens" : h.dataset.sort;
      if (S.valSort.key === k) S.valSort.dir *= -1; else S.valSort = { key: k, dir: k === "moniker" ? 1 : -1 };
      renderValidators();
    }));
    bindTips(el);
  }

  function renderChain() {
    const snap = S.snap;
    const el = $("tab-chain");
    if (!snap) { el.innerHTML = '<div class="card">Snapshot unavailable.</div>'; return; }
    const c = chain();
    const p = px(); const lp = p && p.lunc;
    const rates = snap.oracle.rates.slice().sort((a, b) => a.denom.localeCompare(b.denom));
    const defi = snap.defi;
    const ibc = snap.ibc;
    const vc = snap.validatorCounts || {};
    el.innerHTML =
      '<div class="heroes">' +
        hero("Block height", F.num(c.height), F.utc(c.time, { seconds: true }), "blue") +
        hero("Core version", esc(snap.chain.appVersion || "—"), "columbus-5", "") +
        hero("Inflation", pctv(snap.inflation, 2), "mint", "") +
        hero("DeFi TVL", defi ? usd(defi.tvl) : "—", "DefiLlama", "") +
        hero("IBC channels", ibc ? ibc.open + " open" : "—", ibc ? ibc.total + " total" : "", "") +
        hero("Validators", (vc.bonded || "—") + " bonded", (vc.total || "—") + " registered", "") +
      "</div>" +
      '<div class="grid g-2-1">' +
        '<div class="card"><h3>Oracle rates <span class="right">foreign units per 1 LUNC · snapshot ' + F.utc(snap.generatedAt) + "</span></h3>" +
          '<div class="rates">' + rates.map((r) => { const name = r.denom.slice(1).toUpperCase(); return '<div class="rate"><div class="k">' + esc(name) + ' / LUNC</div><div class="v">' + (r.amount >= 0.01 ? r.amount.toFixed(6) : r.amount.toPrecision(5)) + '</div><div class="s">1 ' + esc(name) + " = " + compact(1 / r.amount) + " LUNC</div></div>"; }).join("") + "</div></div>" +
        '<div class="card"><h3>Oracle pool</h3><div class="params" style="grid-template-columns:repeat(2,minmax(0,1fr))">' + param("LUNC", compact(c.state.oracle)) + param("USTC", compact(c.state.oracleUstc)) + "</div>" +
          '<div class="params" style="margin-top:8px;grid-template-columns:repeat(2,minmax(0,1fr))">' +
          param("Vote period", snap.oracle.params.votePeriod + " blocks") + param("Vote threshold", pctv(snap.oracle.params.voteThreshold, 0)) +
          param("Reward band", pctv(snap.oracle.params.rewardBand, 0)) + param("Whitelist", snap.oracle.params.whitelist + " denoms") + "</div>" +
          "</div>" +
      "</div>" +
      '<div class="grid g2">' +
        '<div class="card"><h3>Chain parameters</h3><div class="params">' +
          param("Unbonding", F.duration(parseInt(snap.staking.unbondingTime, 10))) +
          param("Max validators", snap.staking.maxValidators) +
          param("Min commission", pctv(snap.staking.minCommission, 2)) +
          param("Downtime slash", pctv(snap.slashing.slashDowntime, 2)) +
          param("Double-sign slash", pctv(snap.slashing.slashDoubleSign, 1)) +
          param("Jail after downtime", Math.round(parseInt(snap.slashing.downtimeJail, 10) / 60) + " min") +
          param("Signed blocks window", F.num(snap.slashing.signedBlocksWindow), "min signed " + pctv(snap.slashing.minSigned, 0)) +
          param("LUNC gas price", snap.tax.gasPriceUluna + " uluna") +
        "</div></div>" +
        '<div class="card"><h3>DeFi TVL <span class="right">DefiLlama</span></h3>' + (defi ? lineSvg(defi.series.map((x) => [x[0], x[1]]), 640, 200, COL.good, usd) +
          '<div class="pool-list" style="margin-top:8px">' + defi.protocols.slice(0, 8).map((x) => '<div class="pool-row"><span class="nm">' + esc(x.name) + '</span><div class="track"><i style="width:' + ((x.tvl / defi.protocols[0].tvl) * 100).toFixed(1) + '%;background:' + COL.lunc + '"></i></div><span class="amt">' + usd(x.tvl) + "</span></div>").join("") + "</div>" : '<div class="muted small">Unavailable.</div>') + "</div>" +
      "</div>" +
      govCard();
    bindTips(el);
  }

  // ---------- shell ----------
  const rendered = {};
  function renderAll(force) {
    // Render the visible tab now; other tabs render when first opened (lazy tabs).
    const fns = { overview: renderOverview, price: renderPrice, tax: renderTax, burns: renderBurns, supply: renderSupply, validators: renderValidators, chain: renderChain };
    for (const t of Object.keys(fns)) {
      if (force === true || t === S.tab || t === "overview") { fns[t](); rendered[t] = true; }
      else rendered[t] = false;
    }
    if (window.TC_EXTRA && window.TC_EXTRA.render) { try { window.TC_EXTRA.render(); } catch (e) { console.warn("extra", e); } }
    renderStatus();
  }
  window.TC_APP = { S, chain, px, burnDays, taxSplit, compact, price, usd, pctv, chg, signed, dayLabel, hero, stackBar, param, barsChart, lineSvg, bindTips, showTip, local, lcd, supplyBreakdown };

  function renderStatus() {
    const c = chain();
    const st = $("topStatus");
    const snapAge = S.snap ? Date.now() - Date.parse(S.snap.generatedAt) : Infinity;
    let cls = "", text = "";
    if (S.source.chain === "live" && c) { text = "Live · block " + F.num(c.height) + " · " + F.utc(c.time); }
    else if (c) { cls = "stale"; text = "Snapshot · block " + F.num(c.height) + " · " + F.utc(c.time); }
    else { cls = "err"; text = "Data unavailable"; }
    if (snapAge > 3 * 3600e3 && S.source.chain !== "live") cls = "stale";
    st.className = "top-status" + (cls ? " " + cls : "");
    $("topStatusText").textContent = text;
    const banner = $("banner");
    const msgs = [];
    if (S.source.chain !== "live") msgs.push("Live chain query failed; showing the hourly snapshot" + (S.snap ? " from " + F.utc(S.snap.generatedAt) : "") + ".");
    if (S.source.prices !== "live") msgs.push("Live price query failed; showing the saved price" + (S.snap ? " from " + F.utc(S.snap.generatedAt) : "") + ".");
    if (snapAge > 3 * 3600e3 && isFinite(snapAge)) msgs.push("Hourly snapshot is " + Math.round(snapAge / 3600e3) + " h old.");
    banner.hidden = !msgs.length;
    banner.className = "banner" + (!c ? " err" : "");
    banner.textContent = msgs.join(" ");
    const p = px();
    $("footerSources").innerHTML = "Sources: columbus-5 LCD (" + esc(((c && c.lcd) || LCDS[0]).replace("https://", "")) + ", Hexxagon archive) · tx index via public RPC · prices: " + esc(p ? p.source : "unavailable") + (S.source.prices === "live" ? "" : " (saved)") + " · DeFi: DefiLlama · <a href='" + GOV + "'>LUNC governance tracker</a>";
    $("footerUpdated").textContent = "Last updated " + F.utc(new Date(S.loadedAt || Date.now()).toISOString(), { seconds: true }) + (S.snap ? " · snapshot " + F.utc(S.snap.generatedAt) : "");
  }

  function showTab(tab) {
    if (!TABS.includes(tab)) tab = "overview";
    S.tab = tab;
    document.querySelectorAll(".tab").forEach((s) => { s.hidden = s.dataset.tab !== tab; });
    document.querySelectorAll(".tabbar a[data-tab]").forEach((a) => a.classList.toggle("on", a.dataset.tab === tab));
    try { localStorage.setItem("tc_tab", tab); } catch (e) {}
    if (rendered[tab] === false) renderAll(true);
    document.dispatchEvent(new Event("tg-tab"));
    window.dispatchEvent(new Event("resize"));
  }

  function route() {
    const h = location.hash.replace(/^#/, "").split("/")[0];
    if (h && TABS.includes(h)) return showTab(h);
    let saved = null; try { saved = localStorage.getItem("tc_tab"); } catch (e) {}
    showTab(saved || "overview");
  }

  async function refresh() {
    S.errors = [];
    await Promise.all([loadLiveChain(), loadLivePrices()]);
    S.loadedAt = Date.now();
    renderAll();
  }

  async function init() {
    if (TG_EMBED && TG_EMBED.on) {
      const bar = $("tabbarInner");
      if (bar && !bar.querySelector(".embed-gov")) {
        const a = document.createElement("a");
        a.className = "embed-open embed-gov";
        a.href = GOV; a.target = "_blank"; a.rel = "noopener";
        a.textContent = "Governance ↗";
        const open = bar.querySelector(".embed-open");
        bar.insertBefore(a, open || null);
      }
    }
    window.addEventListener("hashchange", route);
    route();
    await loadStatic();
    renderAll();
    await refresh();
    setInterval(refresh, 120000);
    setInterval(() => { loadStatic().then(renderAll); }, 15 * 60000);
  }
  init();
})();
