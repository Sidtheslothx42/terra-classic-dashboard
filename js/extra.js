// Terra Classic dashboard extras: burn projections, burn leaderboard, unbonding wave, redelegation flows,
// treasury holdings, DeFi / stablecoin, activity and IBC flows, big-move feed with opt-in notifications,
// and the daily shareable snapshot card. Read-only. Times in UTC.
(function () {
  "use strict";
  if (!window.TC_APP) return;
  const A = window.TC_APP;
  const F = TG_FMT;
  const { compact, price, usd, pctv, chg, signed, dayLabel, hero, param, barsChart, lineSvg } = A;
  const esc = F.esc;
  const GOV = "https://sidtheslothx42.github.io/terra-governance-tracker/#overview/lunc";
  const FINDER_ACC = "https://finder.terraclassic.community/columbus-5/account/";
  const FINDER_TX = "https://finder.terraclassic.community/columbus-5/tx/";
  const SITE = "https://sidtheslothx42.github.io/terra-classic-dashboard/";
  const COL = { lunc: "#4f8cff", burn: "#c1121f", burnSoft: "#e0242f", good: "#3ecf8e", warn: "#f0a43e", bad: "#f0635f", oracle: "#b06cf0", community: "#f2c14e", unbond: "#f0a43e", direct: "#f2c14e", ustc: "#3ecf8e", in: "#3ecf8e", out: "#f0635f" };
  const X = { burners: null, flows: null, eco: null, loaded: false, boardWin: "d7", boardMode: "all", redelWin: "h24", alertFilter: "all" };
  const $ = (id) => document.getElementById(id);
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dLabel = (iso) => { const d = new Date(iso); return d.getUTCDate() + " " + MON[d.getUTCMonth()]; };
  const shortAddr = (a) => (a ? a.slice(0, 10) + "…" + a.slice(-5) : "—");
  const days = (n) => (n == null || !isFinite(n) ? "—" : n >= 730 ? (n / 365.25).toFixed(1) + " yr" : n >= 90 ? Math.round(n / 30.44) + " mo" : Math.round(n) + " d");

  // Well-known public entities, as labelled by the public LUNC burn trackers (luncmetrics.com, lunccommunity.com).
  const LABELS = {
    terra17xpfvakm2amg962yls6f84z3kell8c5lkaeqfa: "Fee collector (tax)",
    terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu: "Burn module",
    terra1cwnw4mxanhk47kuvunz067smvwgzwjfgpfuzjy: "Terra Form Labs",
    terra1zz2ncf84e4mzmkc4jmvljlwpqvqq4szmct6kafvj: null,
    terra18vnrzlzm2c4xfsx382pj2xndqtt00rvhu24sqe: "Binance",
    terra1tf9mt0tt84mn26zccazpeduf7axvw6a7yy9u7x: "Binance",
    terra13mxmmchqqa8jqncdvm2j3zlkfnrg4wvtku4szv: "Bitkub",
    terra1w8nc8ev0ylg97qnj080np4lnljngdvpd90ev63: "MEXC",
    terra1v74a3q9dmxh8xz2k3h0kqqqqqqqqqqqqqqqqqq: null,
    terra1g9htux72h5nj5c0hpzely3rqwnryzmy22xlxpu: "DFLUNC Protocol",
    terra1sq6th05hdwwwxvymzytc93lvhjxyx4pkjurhgj: "LunaticsToken",
    terra1u27kgxl68z39vvzgdkxccu6aqdwwayf0samuwg: "DFLUNC Protocol",
    terra153mwt0upple9klvrryrtckx9vneguw6ja33d3c: "TerraCasino",
    terra16aumxyfeh2vrd2kr9qk2gadmwmg4jm5kw6nryp: "BURN IT ALL (BIA Validator)",
    terra1j688xcf3fypt354emne2hek2fpkf5xcy25faka: "Vikris crypto burn",
  };
  for (const k of Object.keys(LABELS)) if (!LABELS[k]) delete LABELS[k];

  const later = (fn) => ("requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1500));
  async function loadFull() {
    if (X.full || X.fullLoading) return;
    X.fullLoading = true;
    const [b, f, e, n] = await Promise.all([
      A.local("data/burners.json").catch(() => null),
      A.local("data/staking-flows.json").catch(() => null),
      A.local("data/ecosystem.json").catch(() => null),
      A.local("data/validator-names.json").catch(() => null),
    ]);
    X.fullLoading = false;
    if (b) X.burners = b;
    if (f) X.flows = f;
    if (e) X.eco = e;
    if (n) X.names = n;
    X.full = !!(b && f && e);
    X.loaded = true;
    render();
  }
  async function load() {
    if (X.full) return loadFull();
    const o = await A.local("data/overview-extra.json").catch(() => null);
    if (o) {
      X.burners = o.burners; X.flows = o.flows; X.eco = o.eco; X.names = o.names || {}; X.loaded = true;
      later(loadFull);
      return;
    }
    return loadFull();
  }

  function valName(op) {
    const v = ((A.S.snap && A.S.snap.validators) || []).find((x) => x.op === op);
    if (v) return v.moniker;
    if (X.names && X.names[op]) return X.names[op];
    return op ? op.slice(0, 14) + "…" : "—";
  }
  function addrCell(a) {
    const lab = LABELS[a];
    return '<a class="addr" href="' + FINDER_ACC + esc(a) + '" target="_blank" rel="noopener">' + esc(shortAddr(a)) + "</a>" + (lab ? ' <span class="tag blue">' + esc(lab) + "</span>" : "");
  }
  const seg = (name, opts, cur) => '<div class="seg" data-xseg="' + name + '">' + opts.map((o) => '<button type="button" data-v="' + o[0] + '"' + (o[0] === cur ? ' class="on"' : "") + ">" + o[1] + "</button>").join("") + "</div>";

  // ---------- burn projections ----------
  function fullDays() { return A.burnDays().filter((d) => !d.partial); }
  function pace(n) {
    const f = fullDays();
    const use = f.slice(-n);
    if (!use.length) return null;
    return use.reduce((s, d) => s + d.lunc, 0) / use.length;
  }
  function projections() {
    const c = A.chain();
    if (!c) return null;
    const supply = c.state.supply;
    const p7 = pace(7), p30 = pace(30), p90 = pace(Math.min(90, fullDays().length));
    const paces = [
      { key: "d7", label: "7-day pace", perDay: p7, color: "#f2c14e" },
      { key: "d30", label: "30-day pace", perDay: p30, color: "#e0242f" },
      { key: "d90", label: (fullDays().length < 90 ? fullDays().length + "-day" : "90-day") + " pace", perDay: p90, color: "#b06cf0" },
    ].filter((p) => p.perDay != null && p.perDay > 0);
    if (!paces.length) return null;
    const vals = paces.map((p) => p.perDay);
    const mid = p30 || p7;
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const proj = (perDay, years) => Math.max(0, supply - perDay * 365.25 * years);
    const milestones = [6.4e12, 6.3e12, 6.2e12, 6.1e12, 6.0e12, 5.5e12, 5e12, 4e12, 3e12, 2e12, 1e12].filter((m) => m < supply);
    const passed = [6.4e12].filter((m) => m >= supply);
    const ms = milestones.slice(0, 6).map((m) => ({ m, days: (supply - m) / mid, daysFast: (supply - m) / hi, daysSlow: (supply - m) / lo, date: new Date(Date.now() + ((supply - m) / mid) * 86400e3).toISOString() }));
    return { supply, paces, mid, lo, hi, proj, ms, passed, trend: p7 && p30 ? p7 / p30 - 1 : null };
  }

  function projectionChart(P) {
    const w = 760, h = 280, padL = 62, padR = 12, padT = 12, padB = 26;
    const years = 5;
    const now = Date.now();
    const horizon = now + years * 365.25 * 86400e3;
    const minSupply = Math.min(...P.paces.map((p) => P.proj(p.perDay, years)), ...P.ms.slice(0, 3).map((m) => m.m));
    let y0 = Math.max(0, minSupply * 0.97), y1 = P.supply * 1.005;
    const X_ = (t) => padL + ((t - now) / (horizon - now)) * (w - padL - padR);
    const Y = (v) => padT + (1 - (v - y0) / (y1 - y0 || 1)) * (h - padT - padB);
    let s = '<svg class="chart" viewBox="0 0 ' + w + " " + h + '" width="100%" style="display:block" role="img" aria-label="Projected LUNC supply">';
    for (let i = 0; i <= 4; i++) {
      const v = y0 + ((y1 - y0) * i) / 4, y = Y(v);
      s += '<line x1="' + padL + '" x2="' + (w - padR) + '" y1="' + y + '" y2="' + y + '" stroke="#1f1f24"/>';
      s += '<text x="' + (padL - 5) + '" y="' + (y + 3) + '" text-anchor="end" fill="#8d93a0" font-size="10">' + compact(v) + "</text>";
    }
    for (let yr = 0; yr <= years; yr++) {
      const t = now + yr * 365.25 * 86400e3, x = X_(t);
      const d = new Date(t);
      s += '<text x="' + x + '" y="' + (h - 8) + '" text-anchor="middle" fill="#8d93a0" font-size="10">' + (yr === 0 ? "now" : MON[d.getUTCMonth()] + " " + d.getUTCFullYear()) + "</text>";
    }
    // pace band between fastest and slowest pace
    const N = 40;
    const top = [], bot = [];
    for (let i = 0; i <= N; i++) {
      const t = now + ((horizon - now) * i) / N;
      const yrs = (t - now) / (365.25 * 86400e3);
      top.push(X_(t).toFixed(1) + "," + Y(P.proj(P.lo, yrs)).toFixed(1));
      bot.unshift(X_(t).toFixed(1) + "," + Y(P.proj(P.hi, yrs)).toFixed(1));
    }
    s += '<polygon points="' + top.concat(bot).join(" ") + '" fill="#e0242f" opacity="0.16"/>';
    for (const p of P.paces) {
      const pts = [];
      for (let i = 0; i <= N; i++) { const t = now + ((horizon - now) * i) / N; pts.push(X_(t).toFixed(1) + "," + Y(P.proj(p.perDay, (t - now) / (365.25 * 86400e3))).toFixed(1)); }
      s += '<polyline fill="none" stroke="' + p.color + '" stroke-width="' + (p.key === "d30" ? 2.2 : 1.4) + '"' + (p.key === "d30" ? "" : ' stroke-dasharray="5 4"') + ' points="' + pts.join(" ") + '"/>';
    }
    for (const m of P.ms.slice(0, 4)) {
      if (m.m < y0) continue;
      const y = Y(m.m);
      s += '<line x1="' + padL + '" x2="' + (w - padR) + '" y1="' + y + '" y2="' + y + '" stroke="#4f8cff" stroke-dasharray="2 4" opacity="0.7"/>';
      s += '<text x="' + (w - padR - 4) + '" y="' + (y - 4) + '" text-anchor="end" fill="#bcd2ff" font-size="10">' + compact(m.m) + "</text>";
    }
    s += "</svg>";
    return s + '<div class="legend">' + P.paces.map((p) => '<span><i class="sw" style="background:' + p.color + '"></i>' + esc(p.label) + " <b>" + compact(p.perDay) + "/day</b></span>").join("") + '<span><i class="sw" style="background:rgba(224,36,47,0.35)"></i>Pace band</span></div>';
  }

  function projectionCard(compactMode) {
    const P = projections();
    if (!P) return '<div class="card"><h3>Burn projection</h3><div class="muted small">Burn history unavailable.</div></div>';
    const rows = [["1 year", 1], ["5 years", 5]].map(([lab, y]) =>
      '<div class="proj-row"><span class="lab">' + lab + "</span>" + P.paces.map((p) => '<span class="pv"><i class="sw" style="background:' + p.color + '"></i>' + compact(P.proj(p.perDay, y)) + "</span>").join("") + "</div>").join("");
    const head = '<div class="proj-row head"><span class="lab">Supply in</span>' + P.paces.map((p) => '<span class="pv">' + esc(p.label) + "</span>").join("") + "</div>";
    const msHtml = P.ms.slice(0, compactMode ? 3 : 6).map((m) =>
      '<div class="ms"><div class="k">' + compact(m.m) + ' LUNC</div><div class="v">' + days(m.days) + '</div><div class="s">' + dLabel(m.date) + " " + new Date(m.date).getUTCFullYear() + " · " + days(m.daysFast) + "–" + days(m.daysSlow) + "</div></div>").join("");
    return '<div class="card proj-card"><h3>Burn projection <span class="right">estimate · straight-line at recent pace</span></h3>' +
      '<div class="proj-grid">' + head + rows + "</div>" +
      '<div class="small muted" style="margin:8px 0 4px">Countdown to supply milestones at the 30-day pace (range: fastest–slowest pace)</div>' +
      '<div class="ms-grid">' + msHtml + "</div>" +
      (compactMode ? '<div class="note"><a href="#burns">Projection chart →</a></div>' : '<div style="margin-top:10px">' + projectionChart(P) + '</div><div class="note">Estimate only: assumes the recent daily burn rate continues. Burns depend on on-chain activity, the tax rate and direct sends. Supply now ' + compact(P.supply) + " LUNC." + (P.trend != null ? " 7-day pace is " + signed(P.trend * 100, (v) => v.toFixed(0) + "%") + " vs the 30-day pace." : "") + "</div>") +
      "</div>";
  }

  // ---------- leaderboard ----------
  function leaderboardCard() {
    if (!X.burners || !X.burners.windows) return '<div class="card"><h3>Burn leaderboard</h3><div class="muted small">Loading…</div></div>';
    const B = X.burners;
    if (!B) return '<div class="card"><h3>Burn leaderboard</h3><div class="muted small">Leaderboard data unavailable.</div></div>';
    const w = B.windows[X.boardWin] || { top: [] };
    let rows = X.boardMode === "direct" ? w.topDirect : X.boardMode === "ustc" ? w.topUstc : w.top;
    rows = (rows || []).slice(0, 20);
    const val = (r) => (X.boardMode === "ustc" ? r.taxUstc + r.directUstc : X.boardMode === "direct" ? r.directLunc : r.totalLunc);
    const max = Math.max(...rows.map(val), 1e-9);
    const body = rows.map((r, i) => {
      const tot = r.totalLunc || 1;
      const taxShare = Math.max(0, Math.min(1, r.taxLunc / tot));
      return "<tr><td>" + (i + 1) + '</td><td class="l">' + addrCell(r.addr) + "</td>" +
        '<td class="l barcell"><div class="lb-bar" style="width:' + ((val(r) / max) * 100).toFixed(1) + '%"><i style="width:' + (taxShare * 100).toFixed(1) + '%;background:' + COL.burn + '"></i><i style="width:' + ((1 - taxShare) * 100).toFixed(1) + '%;background:' + COL.direct + '"></i></div></td>' +
        "<td>" + compact(r.taxLunc) + "</td><td>" + compact(r.directLunc) + "</td><td>" + compact(r.totalLunc) + "</td><td>" + compact(r.taxUstc + r.directUstc) + "</td><td>" + r.n + "</td></tr>";
    }).join("");
    const since = B.indexStart ? F.utc(B.indexStart.time, { dateOnly: true }) : "index start";
    return '<div class="card"><h3>Burn leaderboard <span class="right">' + seg("boardWin", [["d7", "7d"], ["d30", "30d"], ["all", "All tracked"]], X.boardWin) + " " + seg("boardMode", [["all", "All burns"], ["direct", "Direct sends"], ["ustc", "USTC"]], X.boardMode) + "</span></h3>" +
      '<div class="table-wrap"><table class="vals"><thead><tr><th>#</th><th class="l">Sender</th><th class="l">Tax vs direct</th><th>Tax LUNC</th><th>Direct LUNC</th><th>Total LUNC</th><th>USTC</th><th>Txs</th></tr></thead><tbody>' + (body || '<tr><td colspan="8" class="l muted">No burns in this window.</td></tr>') + "</tbody></table></div>" +
      '<div class="legend"><span><i class="sw" style="background:' + COL.burn + '"></i>Tax burns (credited to the address that paid the tax)</span><span><i class="sw" style="background:' + COL.direct + '"></i>Direct sends to the burn module</span></div>' +
      '<div class="note">' + (w.senders || 0) + " sending addresses in this window. Tracked since " + since + ", where the public tx index begins. Labels only for well-known public entities named by public burn trackers.</div></div>";
  }

  function directBurnsCard() {
    const B = X.burners;
    if (!B || !B.directBurns) return "";
    const list = B.directBurns.filter((d) => d.lunc >= 1000 || d.ustc >= 10).slice(0, 12);
    return '<div class="card"><h3>Largest direct burns · last 30 days <span class="right">sends straight to the burn module</span></h3>' +
      (list.length ? '<div class="feed">' + list.map((d) => '<div class="feed-row"><span class="t">' + F.utc(d.t) + "</span><span>" + addrCell(d.addr) + '</span><span class="amt">' + (d.lunc ? compact(d.lunc) + " LUNC" : "") + (d.ustc ? " " + compact(d.ustc) + " USTC" : "") + "</span></div>").join("") + "</div>" : '<div class="muted small">No direct burns of 1,000+ LUNC in the last 30 days.</div>') + "</div>";
  }

  // ---------- unbonding wave ----------
  function unbondingWave() {
    const Fl = X.flows;
    if (!Fl) return null;
    const now = Date.now();
    const start = new Date(now); start.setUTCHours(0, 0, 0, 0);
    const buckets = [];
    for (let i = 0; i < 21; i++) buckets.push({ t: start.getTime() + i * 86400e3, amount: 0, n: 0 });
    let later = 0, pending = 0;
    for (const u of Fl.unbonding || []) {
      const c = Date.parse(Array.isArray(u) ? u[1] : u.c);
      if (c < now) continue;
      pending += Array.isArray(u) ? u[0] : u.a;
      const idx = Math.floor((c - start.getTime()) / 86400e3);
      if (idx >= 0 && idx < 21) { const ua = Array.isArray(u) ? u[0] : u.a; buckets[idx].amount += ua; buckets[idx].n++; } else if (idx >= 21) later += (Array.isArray(u) ? u[0] : u.a);
    }
    const sorted = buckets.map((b) => b.amount).slice().sort((a, b) => b - a);
    const peakCut = sorted[2] || 0;
    return { buckets, later, pending, peakCut, next7: buckets.slice(0, 7).reduce((s, b) => s + b.amount, 0) };
  }

  function unbondingCard() {
    const W = unbondingWave();
    if (!W) return '<div class="card"><h3>Unbonding wave</h3><div class="muted small">Unbonding data unavailable.</div></div>';
    const items = W.buckets.map((b) => {
      const peak = b.amount > 0 && b.amount >= W.peakCut;
      return { x: dLabel(b.t), value: b.amount, tip: new Date(b.t).toISOString().slice(0, 10) + " UTC · " + compact(b.amount) + " LUNC unlocking · " + b.n + " entries" + (peak ? " · peak day" : ""), segs: [{ value: b.amount, color: peak ? COL.burnSoft : COL.unbond }] };
    });
    const peak = W.buckets.slice().sort((a, b) => b.amount - a.amount)[0];
    return '<div class="card"><h3>Unbonding wave · next 21 days <span class="right">LUNC unlocking per UTC day</span></h3>' +
      '<div class="params" style="margin-bottom:8px">' + param("Unlocking · 21 days", compact(W.pending) + " LUNC", X.flows.source === "chain" ? "unbonding delegations on chain" : "tracked entries") + param("Next 7 days", compact(W.next7) + " LUNC") + param("Peak day", peak && peak.amount ? dLabel(peak.t) : "—", peak && peak.amount ? compact(peak.amount) + " LUNC" : "") + param("Later than 21 days", compact(W.later) + " LUNC") + "</div>" +
      barsChart(items) +
      '<div class="legend"><span><i class="sw" style="background:' + COL.burnSoft + '"></i>Peak days (top 3)</span><span><i class="sw" style="background:' + COL.unbond + '"></i>Other days</span></div>' +
      '<div class="note">' + unbondingExplain() + "</div></div>";
  }


  function unbondingExplain() {
    const R = X.flows && X.flows.reconcile;
    if (!R) return "Chain-wide unbonding now: " + (A.chain() ? compact(A.chain().state.unbonding) + " LUNC" : "—") + ".";
    const diff = Math.abs(R.difference);
    return "Entries come from chain state for every validator, so undelegations made through contracts are included and cancelled unbondings are excluded. " +
      "The staking pool’s not-bonded total of " + compact(R.notBondedPool) + " LUNC is larger than the " + compact(R.unbondingDelegations) + " LUNC unlocking, because it also holds stake still delegated to validators that are no longer bonded: " +
      compact(R.stakeOnUnbondedValidators) + " LUNC on " + R.unbondedValidators + " unbonded validators and " + compact(R.stakeOnUnbondingValidators) + " LUNC on " + R.unbondingValidators + " unbonding validators. " +
      "Those delegations have no unlock date until the delegator undelegates. Sum of the three: " + compact(R.explained) + " LUNC" + (diff < 1 ? ", matching the pool exactly." : ", difference " + compact(R.difference) + " LUNC.");
  }

  // ---------- redelegations ----------
  function redelStats(hours) {
    const Fl = X.flows;
    const since = Date.now() - hours * 3600e3;
    const list = ((Fl && Fl.redelegations) || []).filter((r) => Date.parse(r.t) >= since);
    const net = new Map();
    const pair = new Map();
    for (const r of list) {
      net.set(r.v, (net.get(r.v) || 0) + r.a);
      net.set(r.s, (net.get(r.s) || 0) - r.a);
      const k = r.s + ">" + r.v;
      pair.set(k, (pair.get(k) || 0) + r.a);
    }
    const nets = [...net.entries()].map(([op, v]) => ({ op, v })).sort((a, b) => b.v - a.v);
    const pairs = [...pair.entries()].map(([k, a]) => { const [s, v] = k.split(">"); return { s, v, a }; }).sort((a, b) => b.a - a.a);
    return { list: list.slice().sort((a, b) => b.h - a.h), nets, pairs, total: list.reduce((s, r) => s + r.a, 0) };
  }

  function flowSvg(pairs) {
    const top = pairs.slice(0, 8);
    if (!top.length) return '<div class="muted small">No redelegations in this window.</div>';
    const srcs = [...new Set(top.map((p) => p.s))], dsts = [...new Set(top.map((p) => p.v))];
    const rowH = 34, w = 720, h = Math.max(srcs.length, dsts.length) * rowH + 20;
    const max = top[0].a;
    const yOf = (arr, k) => 14 + arr.indexOf(k) * rowH + rowH / 2 - 6;
    let s = '<svg viewBox="0 0 ' + w + " " + h + '" width="100%" style="display:block" role="img" aria-label="Redelegation flows">';
    for (const p of top) {
      const y1 = yOf(srcs, p.s), y2 = yOf(dsts, p.v);
      const sw = Math.max(1.5, (p.a / max) * 14);
      s += '<path d="M250 ' + y1 + " C 360 " + y1 + ", 360 " + y2 + ", 470 " + y2 + '" fill="none" stroke="#e0242f" stroke-opacity="0.55" stroke-width="' + sw.toFixed(1) + '" data-tip="' + esc(valName(p.s) + " → " + valName(p.v) + " · " + compact(p.a) + " LUNC") + '"/>';
    }
    srcs.forEach((k) => { const y = yOf(srcs, k); s += '<text x="244" y="' + (y + 4) + '" text-anchor="end" fill="#f0b3b6" font-size="11">' + esc(valName(k).slice(0, 26)) + "</text>"; });
    dsts.forEach((k) => { const y = yOf(dsts, k); s += '<text x="476" y="' + (y + 4) + '" fill="#9fe3c3" font-size="11">' + esc(valName(k).slice(0, 26)) + "</text>"; });
    s += '<text x="244" y="10" text-anchor="end" fill="#8d93a0" font-size="10">FROM</text><text x="476" y="10" fill="#8d93a0" font-size="10">TO</text>';
    return s + "</svg>";
  }

  function renderStaking() {
    const el = $("tab-staking");
    if (!el) return;
    const hours = X.redelWin === "h24" ? 24 : 168;
    const R = redelStats(hours);
    const gains = R.nets.filter((n) => n.v > 0).slice(0, 8), losses = R.nets.filter((n) => n.v < 0).slice(-8).reverse();
    const maxAbs = Math.max(...R.nets.map((n) => Math.abs(n.v)), 1);
    const netRow = (n) => '<div class="pool-row"><span class="nm">' + esc(valName(n.op)) + '</span><div class="track"><i style="width:' + ((Math.abs(n.v) / maxAbs) * 100).toFixed(1) + "%;background:" + (n.v >= 0 ? COL.good : COL.bad) + '"></i></div><span class="amt ' + (n.v >= 0 ? "up" : "down") + '">' + signed(n.v, compact) + "</span></div>";
    const feed = R.list.slice(0, 15).map((r) => '<div class="feed-row"><span class="t">' + F.utc(r.t) + '</span><span class="flowtxt">' + esc(valName(r.s)) + ' <span class="muted">→</span> ' + esc(valName(r.v)) + '</span><span class="amt">' + compact(r.a) + " LUNC</span></div>").join("");
    const und = ((X.flows && X.flows.undelegations) || []).filter((u) => Date.parse(u.t) >= Date.now() - hours * 3600e3);
    el.innerHTML =
      '<div class="heroes">' +
        hero("Redelegated · " + (hours === 24 ? "24h" : "7d"), compact(R.total) + " <small>LUNC</small>", R.list.length + " redelegations", "") +
        hero("Undelegated · " + (hours === 24 ? "24h" : "7d"), compact(und.reduce((s, u) => s + u.a, 0)) + " <small>LUNC</small>", und.length + " undelegations", "warn") +
        hero("Top gainer", gains.length ? esc(valName(gains[0].op)) : "—", gains.length ? '<span class="up">' + signed(gains[0].v, compact) + " LUNC</span>" : "", "good") +
        hero("Top loser", losses.length ? esc(valName(losses[0].op)) : "—", losses.length ? '<span class="down">' + signed(losses[0].v, compact) + " LUNC</span>" : "", "red") +
        hero("Unlocking · 7 days", (function () { const W = unbondingWave(); return W ? compact(W.next7) + " <small>LUNC</small>" : "—"; })(), "unbonding wave", "warn") +
      "</div>" +
      unbondingCard() +
      '<div class="grid g-2-1">' +
        '<div class="card"><h3>Redelegation flows <span class="right">' + seg("redelWin", [["h24", "24h"], ["d7", "7d"]], X.redelWin) + "</span></h3>" + flowSvg(R.pairs) + '<div class="note">Top flows by LUNC moved between validators. Hover a flow for details.</div></div>' +
        '<div class="card"><h3>Net redelegation by validator</h3><div class="small muted" style="margin-bottom:4px">Net gain</div><div class="pool-list">' + (gains.map(netRow).join("") || '<div class="muted small">None.</div>') + '</div><div class="small muted" style="margin:8px 0 4px">Net loss</div><div class="pool-list">' + (losses.map(netRow).join("") || '<div class="muted small">None.</div>') + "</div></div>" +
      "</div>" +
      '<div class="card"><h3>Recent redelegations</h3><div class="feed">' + (feed || '<div class="muted small">None in this window.</div>') + "</div></div>";
    A.bindTips(el);
  }

  // ---------- treasury ----------
  function treemap(rows, w, h) {
    // simple slice-and-dice alternating treemap
    const items = rows.filter((r) => r.usd > 0);
    const total = items.reduce((s, r) => s + r.usd, 0) || 1;
    const palette = ["#4f8cff", "#3ecf8e", "#f2c14e", "#b06cf0", "#e0242f", "#38d1d6", "#f08c3e", "#8d93a0", "#d66bd6", "#6bcf6b"];
    const out = [];
    function lay(list, x, y, ww, hh, horiz, depth) {
      if (!list.length) return;
      if (list.length === 1) { out.push({ r: list[0], x, y, w: ww, h: hh, depth }); return; }
      const sum = list.reduce((s, r) => s + r.usd, 0);
      let acc = 0, i = 0;
      while (i < list.length - 1 && acc + list[i].usd < sum / 2) { acc += list[i].usd; i++; }
      if (i === 0) { acc = list[0].usd; i = 1; }
      const frac = acc / sum;
      if (horiz) { lay(list.slice(0, i), x, y, ww * frac, hh, !horiz, depth + 1); lay(list.slice(i), x + ww * frac, y, ww * (1 - frac), hh, !horiz, depth + 1); }
      else { lay(list.slice(0, i), x, y, ww, hh * frac, !horiz, depth + 1); lay(list.slice(i), x, y + hh * frac, ww, hh * (1 - frac), !horiz, depth + 1); }
    }
    lay(items, 0, 0, w, h, true, 0);
    let s = '<svg viewBox="0 0 ' + w + " " + h + '" width="100%" style="display:block" role="img" aria-label="Community pool holdings treemap">';
    out.forEach((o, i) => {
      const col = palette[i % palette.length];
      s += '<rect x="' + (o.x + 1).toFixed(1) + '" y="' + (o.y + 1).toFixed(1) + '" width="' + Math.max(0, o.w - 2).toFixed(1) + '" height="' + Math.max(0, o.h - 2).toFixed(1) + '" fill="' + col + '" opacity="0.78" rx="3" data-tip="' + esc(o.r.symbol + " · " + compact(o.r.amount) + " · " + usd(o.r.usd) + " · " + pctv(o.r.usd / total, 1)) + '"/>';
      if (o.w > 54 && o.h > 28) {
        s += '<text x="' + (o.x + 7).toFixed(1) + '" y="' + (o.y + 17).toFixed(1) + '" fill="#fff" font-size="12" font-weight="700">' + esc(o.r.symbol) + "</text>";
        if (o.h > 42) s += '<text x="' + (o.x + 7).toFixed(1) + '" y="' + (o.y + 32).toFixed(1) + '" fill="#f0f0f0" font-size="11">' + usd(o.r.usd) + "</text>";
      }
    });
    return s + "</svg>";
  }

  function renderTreasury() {
    const el = $("tab-treasury");
    if (!el) return;
    const E = X.eco;
    if (!E || !E.treasury || !E.treasury.holdings) { el.innerHTML = '<div class="card">Treasury data unavailable.</div>'; return; }
    const T = E.treasury;
    const priced = T.holdings.filter((h) => h.usd != null);
    const unpriced = T.holdings.filter((h) => h.usd == null);
    const lunc = T.holdings.find((h) => h.denom === "uluna"), ustc = T.holdings.find((h) => h.denom === "uusd");
    const hist = (E.treasuryHistory || []).filter((p) => p.luncUsd != null);
    const ustcNow = (A.px() && A.px().ustc && A.px().ustc.price) || (E.prices && E.prices.ustcUsd) || 0;
    const trend = hist.map((p) => [Date.parse(p.t), Math.round(p.luncUsd + (p.ustc || 0) * ustcNow)]);
    const passed = (T.spends || []).filter((s) => s.status === "passed");
    el.innerHTML =
      '<div class="heroes">' +
        hero("Community pool value", usd(T.totalUsd), T.priced + " of " + T.denoms + " denoms priced", "blue") +
        hero("LUNC held", lunc ? compact(lunc.amount) : "—", lunc && lunc.usd != null ? usd(lunc.usd) : "", "") +
        hero("USTC held", ustc ? compact(ustc.amount) : "—", ustc && ustc.usd != null ? usd(ustc.usd) : "", "") +
        hero("Other denoms", String(T.denoms - (lunc ? 1 : 0) - (ustc ? 1 : 0)), usd(T.totalUsd - ((lunc && lunc.usd) || 0) - ((ustc && ustc.usd) || 0)) + " priced", "") +
        hero("Last passed spend", passed.length ? "#" + passed[0].id : "—", passed.length ? dLabel(passed[0].end) + " " + new Date(passed[0].end).getUTCFullYear() + " · " + passed[0].amounts.map((a) => compact(a.amount) + " " + a.symbol).join(", ") : "", "warn") +
      "</div>" +
      '<div class="grid g-2-1">' +
        '<div class="card"><h3>Holdings by USD value <span class="right">snapshot ' + F.utc(E.generatedAt) + "</span></h3>" + treemap(priced, 720, 320) + "</div>" +
        '<div class="card"><h3>Pool value trend <span class="right">USD</span></h3>' + lineSvg(trend, 420, 220, COL.community, usd) + '<div class="note">LUNC held × LUNC price at that time, plus USTC held × the current USTC price. Other denoms are excluded from the trend.</div></div>' +
      "</div>" +
      '<div class="grid g-2-1">' +
        '<div class="card"><h3>All holdings <span class="right">' + T.denoms + " denoms</span></h3><div class=\"table-wrap\"><table class=\"vals\"><thead><tr><th class=\"l\">Token</th><th class=\"l\">Type</th><th>Amount</th><th>Price</th><th>USD</th><th>Share</th></tr></thead><tbody>" +
          T.holdings.map((h) => '<tr><td class="l"><b>' + esc(h.symbol) + "</b>" + (h.base && h.base !== h.symbol ? ' <span class="muted small">' + esc(h.base.length > 28 ? h.base.slice(0, 26) + "…" : h.base) + "</span>" : "") + '</td><td class="l">' + esc(h.kind) + (h.path ? ' <span class="muted small">' + esc(h.path) + "</span>" : "") + "</td><td>" + compact(h.amount, h.amount < 1 ? 4 : 2) + "</td><td>" + (h.priceUsd == null ? "—" : price(h.priceUsd)) + "</td><td>" + (h.usd == null ? '<span class="muted">unpriced</span>' : usd(h.usd)) + "</td><td>" + (h.usd == null ? "—" : pctv(h.usd / (T.totalUsd || 1), 2)) + "</td></tr>").join("") +
        "</tbody></table></div>" + (unpriced.length ? '<div class="note">' + unpriced.length + " denom(s) have no reliable price feed and are listed without a USD value.</div>" : "") + "</div>" +
        '<div class="card"><h3>Recent spends <span class="right"><a href="' + GOV + '">Governance tracker ↗</a></span></h3><div class="plist">' +
          (T.spends || []).slice(0, 12).map((s) => '<div class="spend"><div class="spend-top"><a href="' + GOV + '">#' + s.id + '</a> <span class="tag ' + (s.status === "passed" ? "good" : s.status === "rejected" ? "bad" : "") + '">' + esc(s.status) + '</span><span class="muted small">' + dLabel(s.end) + " " + new Date(s.end).getUTCFullYear() + '</span><b class="amt">' + s.amounts.map((a) => compact(a.amount) + " " + esc(a.symbol)).join(", ") + '</b></div><div class="small">' + esc(s.title) + "</div></div>").join("") +
        "</div></div>" +
      "</div>";
    A.bindTips(el);
  }

  // ---------- DeFi ----------
  function renderDefi() {
    const el = $("tab-defi");
    if (!el) return;
    const E = X.eco;
    const D = E && E.defi;
    const c = A.chain();
    const p = A.px(); const up = p && p.ustc, lp = p && p.lunc;
    if (!D) { el.innerHTML = '<div class="card">DeFi data unavailable.</div>'; return; }
    const hist = (A.S.history && A.S.history.points) || [];
    const ustcSeries = hist.map((x) => [Date.parse(x.t), x.ustcSupply]);
    const dex = D.dex || {};
    const protoRows = (D.protocols || []).map((x) => "<tr><td class=\"l\">" + (x.url ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.name) + "</a>" : esc(x.name)) + '</td><td class="l">' + esc(x.category || "") + "</td><td>" + usd(x.tvl) + '</td><td><i class="pw" style="width:' + Math.max(2, x.share * 80).toFixed(0) + 'px"></i>' + pctv(x.share, 1) + "</td><td>" + chg(x.change1d) + "</td><td>" + chg(x.change7d) + "</td></tr>").join("");
    const repeg = up && up.price != null ? up.price : null;
    el.innerHTML =
      '<div class="heroes">' +
        hero("DeFi TVL", usd(D.tvl), "DefiLlama · Terra Classic", "blue") +
        hero("TVL 7d", chg(D.change7d), "vs 7 days ago", "") +
        hero("TVL 30d", chg(D.change30d), "vs 30 days ago", "") +
        hero("DEX volume 24h", dex.total24h != null ? usd(dex.total24h) : "—", dex.change7d != null ? "7d " + chg(dex.change7d) : "", "") +
        hero("DEX volume 7d", dex.total7d != null ? usd(dex.total7d) : "—", dex.total30d != null ? "30d " + usd(dex.total30d) : "", "") +
        hero("USTC price", price(repeg), up ? chg(up.change24h) + " 24h" : "", "") +
        hero("USTC to $1", repeg ? (1 / repeg).toFixed(1) + "×" : "—", repeg ? pctv(repeg, 2) + " of peg" : "", "warn") +
        hero("USTC supply", c ? compact(c.state.ustcSupply) : "—", up && up.marketCap ? "market cap " + usd(up.marketCap) : "", "") +
      "</div>" +
      '<div class="grid g2">' +
        '<div class="card"><h3>Chain TVL <span class="right">DefiLlama · 1 year</span></h3>' + lineSvg((D.series || []).map((x) => [x[0], x[1]]), 640, 220, COL.good, usd) + "</div>" +
        '<div class="card"><h3>DEX volume <span class="right">DefiLlama · daily</span></h3>' + (dex.series && dex.series.length ? barsChart(dex.series.slice(-120).map((x) => ({ x: dLabel(x[0]), value: x[1], tip: new Date(x[0]).toISOString().slice(0, 10) + " UTC · " + usd(x[1]) })), { color: COL.lunc }) : '<div class="muted small">Unavailable.</div>') +
          (dex.protocols && dex.protocols.length ? '<div class="pool-list" style="margin-top:8px">' + dex.protocols.slice(0, 6).map((x) => '<div class="pool-row"><span class="nm">' + esc(x.name) + '</span><div class="track"><i style="width:' + ((x.total30d || 0) / Math.max(...dex.protocols.map((y) => y.total30d || 0), 1) * 100).toFixed(1) + '%;background:' + COL.lunc + '"></i></div><span class="amt">' + usd(x.total30d || 0) + "</span></div>").join("") + '</div><div class="note">Bars: 30-day volume by DEX. Some DEXs are listed by DefiLlama without volume.</div>' : "") + "</div>" +
      "</div>" +
      '<div class="card"><h3>Protocols on Terra Classic <span class="right">DefiLlama · share of listed protocol TVL</span></h3><div class="table-wrap"><table class="vals"><thead><tr><th class="l">Protocol</th><th class="l">Category</th><th>TVL</th><th>Share</th><th>1d</th><th>7d</th></tr></thead><tbody>' + protoRows + "</tbody></table></div></div>" +
      '<div class="grid g2">' +
        '<div class="card"><h3>USTC on-chain supply <span class="right">uusd total supply</span></h3>' + lineSvg(ustcSeries, 640, 200, COL.ustc, compact) + "</div>" +
        '<div class="card"><h3>USTC market</h3><div class="params" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
          param("Price", price(repeg), up ? "7d " + (up.change7d != null ? up.change7d.toFixed(1) + "%" : "—") + " · 30d " + (up.change30d != null ? up.change30d.toFixed(1) + "%" : "—") : "") +
          param("Market cap", usd(up && up.marketCap)) +
          param("24h volume", usd(up && up.volume)) +
          param("Gap to $1", repeg ? pctv(1 - repeg, 2) : "—", "below peg") +
          param("On-chain supply", c ? compact(c.state.ustcSupply) : "—") +
          param("On-chain value", c && repeg ? usd(c.state.ustcSupply * repeg) : "—", "supply × price") +
        '</div><div class="note">No official repeg mechanism is active on chain; the peg figures are market distance only.</div></div>' +
      "</div>";
    A.bindTips(el);
  }

  // ---------- activity ----------
  function renderActivity() {
    const el = $("tab-activity");
    if (!el) return;
    const E = X.eco;
    if (!E) { el.innerHTML = '<div class="card">Activity data unavailable.</div>'; return; }
    const daysArr = ((E.activity && E.activity.days) || []);
    const full = daysArr.filter((d) => d.complete);
    const last = full[full.length - 1];
    const avg7 = full.slice(-7).reduce((s, d) => s + d.txs, 0) / Math.max(1, Math.min(7, full.length));
    const ibc = E.ibc;
    const w = ibc && ibc.windows ? ibc.windows.d7 : null;
    const liq = E.liquidity;
    const snap = A.S.snap || {};
    el.innerHTML =
      '<div class="heroes">' +
        hero("Txs · last full day", last ? F.num(last.txs) : "—", last ? last.d + " UTC" : "", "blue") +
        hero("Txs · 7-day avg", full.length ? F.num(Math.round(avg7)) : "—", "per day", "") +
        hero("Blocks · day", last ? F.num(last.blocks) : "—", E.activity && E.activity.blocksPerDay ? "~" + F.num(E.activity.blocksPerDay) + " blocks/day" : "", "") +
        hero("IBC in · 7d", w ? usd(w.inUsd) : "—", w ? w.inN + " transfers" : "", "good") +
        hero("IBC out · 7d", w ? usd(w.outUsd) : "—", w ? w.outN + " transfers" : "", "red") +
        hero("IBC channels", snap.ibc ? snap.ibc.open + " open" : "—", snap.ibc ? snap.ibc.total + " total" : "", "") +
      "</div>" +
      '<div class="card"><h3>Daily transactions <span class="right">UTC days · counted from block metadata</span></h3>' +
        (daysArr.length ? barsChart(daysArr.slice(-31).map((d) => ({ x: dayLabel(d.d), value: d.txs, partial: !d.complete, tip: d.d + " UTC · " + F.num(d.txs) + " txs · " + F.num(d.blocks) + " blocks" + (d.complete ? "" : " (partial)") })), { color: COL.lunc }) : '<div class="muted small">Unavailable.</div>') +
        '<div class="note">Active accounts are not shown: counting unique signers needs every transaction decoded, which the free public endpoints cannot serve reliably.</div></div>' +
      ibcCards(ibc) +
      exchangeCard() +
      liquidityCards(liq);
    A.bindTips(el);
  }

  function ibcCards(ibc) {
    if (!ibc || !ibc.windows) return '<div class="card"><h3>IBC flows</h3><div class="muted small">Unavailable.</div></div>';
    const win = X.ibcWin || "d7";
    const w = ibc.windows[win];
    const max = Math.max(...w.chains.map((c) => Math.max(c.inUsd, c.outUsd)), 1);
    const rows = w.chains.slice(0, 12).map((c) => '<div class="ibc-row"><span class="nm">' + esc(c.chain) + '</span><div class="ibc-bars"><div class="ib"><i style="width:' + ((c.inUsd / max) * 100).toFixed(1) + "%;background:" + COL.in + '"></i><span>' + usd(c.inUsd) + " · " + c.inN + '</span></div><div class="ib"><i style="width:' + ((c.outUsd / max) * 100).toFixed(1) + "%;background:" + COL.out + '"></i><span>' + usd(c.outUsd) + " · " + c.outN + "</span></div></div><span class=\"amt " + (c.netUsd >= 0 ? "up" : "down") + '\">' + signed(c.netUsd, usd) + "</span></div>").join("");
    const daily = (ibc.daily || []).slice(-30);
    return '<div class="grid g-2-1"><div class="card"><h3>IBC flows by counterparty <span class="right">' + seg("ibcWin", [["d1", "24h"], ["d7", "7d"], ["d30", "30d"]], win) + "</span></h3>" +
      '<div class="params" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:8px">' + param("In", usd(w.inUsd), w.inN + " transfers") + param("Out", usd(w.outUsd), w.outN + " transfers") + param("Net", signed(w.inUsd - w.outUsd, usd), "in − out") + "</div>" +
      '<div class="ibc-list">' + (rows || '<div class="muted small">No IBC transfers in this window.</div>') + "</div>" +
      '<div class="legend"><span><i class="sw" style="background:' + COL.in + '"></i>In</span><span><i class="sw" style="background:' + COL.out + '"></i>Out</span></div>' +
      '<div class="note">' + esc(ibc.valuation || "") + " Counterparty is the chain on the other end of the channel.</div></div>" +
      '<div class="card"><h3>Daily IBC flow <span class="right">USD</span></h3>' + (daily.length ? barsChart(daily.map((d) => ({ x: dayLabel(d.d), value: d.inUsd + d.outUsd, tip: d.d + " UTC · in " + usd(d.inUsd) + " · out " + usd(d.outUsd), segs: [{ value: d.inUsd, color: COL.in }, { value: d.outUsd, color: COL.out }] }))) : '<div class="muted small">Unavailable.</div>') + "</div></div>";
  }

  // ---------- big moves ----------
  function bigMoves() {
    const out = [];
    const daysArr = A.burnDays();
    const full = daysArr.filter((d) => !d.partial);
    for (let i = 7; i < full.length; i++) {
      const prev = full.slice(i - 7, i);
      const avg = prev.reduce((s, d) => s + d.lunc, 0) / 7;
      if (avg > 0 && full[i].lunc >= avg * 2 && full[i].lunc - avg >= 20e6) out.push({ t: full[i].d + "T23:59:00Z", kind: "burn", level: "warn", title: "Burn spike", body: compact(full[i].lunc) + " LUNC burned on " + full[i].d + ", " + (full[i].lunc / avg).toFixed(1) + "× the prior 7-day average" });
    }
    for (const d of (X.burners && X.burners.directBurns) || []) {
      if (d.lunc >= 1e6 || d.ustc >= 10000) out.push({ t: d.t, kind: "burn", level: "good", title: "Large direct burn", body: (d.lunc ? compact(d.lunc) + " LUNC" : "") + (d.ustc ? " " + compact(d.ustc) + " USTC" : "") + " sent to the burn module by " + (LABELS[d.addr] || shortAddr(d.addr)), addr: d.addr });
    }
    const ps = (A.S.prices && A.S.prices.points) || [];
    for (let i = 1; i < ps.length; i++) {
      const dt = ps[i][0] - ps[i - 1][0];
      if (dt > 26 * 3600e3 || dt < 20 * 3600e3) continue;
      const ch = ps[i][1] / ps[i - 1][1] - 1;
      if (Math.abs(ch) >= 0.1 && ps[i][0] > Date.now() - 60 * 86400e3) out.push({ t: new Date(ps[i][0]).toISOString(), kind: "price", level: ch > 0 ? "good" : "bad", title: "Price " + (ch > 0 ? "jump" : "drop"), body: "LUNC " + signed(ch * 100, (v) => v.toFixed(1) + "%") + " in a day, to " + price(ps[i][1]) });
    }
    const Fl = X.flows || {};
    for (const u of Fl.undelegations || []) if (u.a >= 20e6) out.push({ t: u.t, kind: "staking", level: "warn", title: "Large unbond", body: compact(u.a) + " LUNC undelegated from " + valName(u.v) + ", unlocks " + F.utc(u.c, { dateOnly: true }) });
    for (const r of Fl.redelegations || []) if (r.a >= 20e6) out.push({ t: r.t, kind: "staking", level: "neutral", title: "Large redelegation", body: compact(r.a) + " LUNC moved from " + valName(r.s) + " to " + valName(r.v) });
    for (const e of (X.exch && X.exch.large) || []) out.push({ t: e.t, kind: "exchange", level: e.dir === "in" ? "warn" : "neutral", title: "Large exchange " + (e.dir === "in" ? "inflow" : "outflow"), body: (e.lunc ? compact(e.lunc) + " LUNC" : "") + (e.ustc ? " " + compact(e.ustc) + " USTC" : "") + (e.dir === "in" ? " moved into " : " moved out of ") + "Binance" + (e.burn ? " (burn module)" : "") });
    // validator set changes between stored snapshots
    const vs = histValidators();
    for (const v of vs) out.push(v);
    for (const s of (X.eco && X.eco.treasury && X.eco.treasury.spends) || []) {
      if (s.status === "passed" && Date.parse(s.end) > Date.now() - 60 * 86400e3) out.push({ t: s.end, kind: "gov", level: "neutral", title: "Community pool spend passed", body: "#" + s.id + " " + s.title.slice(0, 90) + " · " + s.amounts.map((a) => compact(a.amount) + " " + a.symbol).join(", ") });
    }
    return out.filter((e) => e.t).sort((a, b) => Date.parse(b.t) - Date.parse(a.t));
  }
  function histValidators() {
    // snapshot history stores bonded validator count; a drop means a validator left the active set.
    const pts = ((A.S.history && A.S.history.points) || []).filter((p) => p.validators != null);
    const out = [];
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i].validators - pts[i - 1].validators;
      if (d < 0) out.push({ t: pts[i].t, kind: "validator", level: "bad", title: "Validator left active set", body: "Bonded validators " + pts[i - 1].validators + " → " + pts[i].validators });
      if (d > 0) out.push({ t: pts[i].t, kind: "validator", level: "good", title: "Validator joined active set", body: "Bonded validators " + pts[i - 1].validators + " → " + pts[i].validators });
    }
    return out;
  }

  const AKEY = "tc_alerts_v1";
  let alertSettings = { on: false };
  try { alertSettings = Object.assign(alertSettings, JSON.parse(localStorage.getItem(AKEY) || "{}")); } catch (e) {}
  function toast(title, body) {
    let box = $("toastBox");
    if (!box) { box = document.createElement("div"); box.id = "toastBox"; box.className = "toast-box"; box.setAttribute("aria-live", "polite"); document.body.appendChild(box); }
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = '<img src="assets/favicon.svg" alt="" width="22" height="22"><div><b></b><span></span></div><button type="button" aria-label="Dismiss">×</button>';
    t.querySelector("b").textContent = title;
    t.querySelector("span").textContent = body;
    t.querySelector("button").addEventListener("click", () => t.remove());
    box.appendChild(t);
    setTimeout(() => t.remove(), 12000);
  }
  function notify(title, body) {
    if ("Notification" in window && Notification.permission === "granted" && !(window.TG_EMBED && TG_EMBED.on)) {
      try { new Notification(title, { body, icon: "assets/favicon.svg" }); } catch (e) {}
    }
    toast(title, body);
  }
  function checkAlerts() {
    if (!alertSettings.on) return;
    const moves = bigMoves().filter((m) => Date.parse(m.t) > Date.now() - 2 * 86400e3);
    let seen = [];
    try { seen = JSON.parse(localStorage.getItem(AKEY + "_seen") || "[]"); } catch (e) {}
    const set = new Set(seen);
    const fresh = moves.filter((m) => !set.has(m.t + m.title + m.body));
    if (seen.length) for (const m of fresh.slice(0, 3)) notify("Terra Classic · " + m.title, m.body);
    const all = [...new Set(seen.concat(moves.map((m) => m.t + m.title + m.body)))].slice(-200);
    try { localStorage.setItem(AKEY + "_seen", JSON.stringify(all)); } catch (e) {}
  }

  function renderAlerts() {
    const el = $("tab-alerts");
    if (!el) return;
    const moves = bigMoves();
    const kinds = [["all", "All"], ["burn", "Burns"], ["price", "Price"], ["staking", "Staking"], ["validator", "Validators"], ["gov", "Treasury"]];
    const list = moves.filter((m) => X.alertFilter === "all" || m.kind === X.alertFilter).slice(0, 60);
    const perm = "Notification" in window ? Notification.permission : "unsupported";
    el.innerHTML =
      '<div class="card"><h3>Big-move alerts <span class="right">opt-in · this browser only</span></h3><div class="alert-controls">' +
        '<label class="switch"><input type="checkbox" id="alertToggle"' + (alertSettings.on ? " checked" : "") + '> Notify me about big moves</label>' +
        '<button type="button" class="btn" id="alertTest">Test alert</button>' +
        '<span class="muted small">' + (alertSettings.on ? "On" : "Off") + " · browser notifications " + esc(perm) + (window.TG_EMBED && TG_EMBED.on ? " (in-page toasts inside a frame)" : "") + ". Alerts only work while this page is open.</span></div>" +
        '<div class="note">Watched: burn spikes (day ≥ 2× prior 7-day average), direct burns ≥ 1M LUNC, LUNC price moves ≥ 10% in a day, unbonds or redelegations ≥ 20M LUNC, validators joining or leaving the active set, passed community pool spends.</div></div>' +
      '<div class="card"><h3>Big moves feed <span class="right">' + seg("alertFilter", kinds, X.alertFilter) + "</span></h3>" +
        (list.length ? '<div class="feed moves">' + list.map((m) => '<div class="feed-row mv ' + m.level + '"><span class="t">' + F.utc(m.t) + '</span><span class="tag ' + (m.level === "neutral" ? "" : m.level) + '">' + esc(m.title) + '</span><span class="body">' + esc(m.body) + "</span></div>").join("") + "</div>" : '<div class="muted small">No big moves detected in the tracked window.</div>') + "</div>";
    const tg = $("alertToggle");
    tg.addEventListener("change", async (ev) => {
      alertSettings.on = ev.target.checked;
      try { localStorage.setItem(AKEY, JSON.stringify(alertSettings)); } catch (e) {}
      if (alertSettings.on && "Notification" in window && Notification.permission === "default") { try { await Notification.requestPermission(); } catch (e) {} }
      checkAlerts();
      renderAlerts();
    });
    $("alertTest").addEventListener("click", () => notify("Terra Classic test alert", "This is how a big-move alert looks."));
  }

  // ---------- share card ----------
  function loadImg(src) { return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }); }
  function cardStats() {
    const c = A.chain(), p = A.px();
    const lp = p && p.lunc;
    const daysArr = A.burnDays();
    const full = daysArr.filter((d) => !d.partial);
    const last = full[full.length - 1];
    const prev = full[full.length - 2];
    const b24 = last ? last.lunc : null;
    const b7 = full.slice(-7).reduce((s, d) => s + d.lunc, 0);
    const P = projections();
    const W = unbondingWave();
    return { c, lp, b24, b24day: last && last.d, b7, prev24: prev ? prev.lunc : null, P, W, tax: c && c.tax.burnTaxRate, supply: c && c.state.supply };
  }
  async function drawCard() {
    const cv = $("shareCanvas");
    const ctx = cv.getContext("2d");
    const Wd = 1200, H = 675;
    cv.width = Wd; cv.height = H;
    const g = ctx.createLinearGradient(0, 0, Wd, H);
    g.addColorStop(0, "#0b0b0d"); g.addColorStop(1, "#030303");
    ctx.fillStyle = g; ctx.fillRect(0, 0, Wd, H);
    // grain
    for (let i = 0; i < 2600; i++) { ctx.fillStyle = "rgba(255,255,255," + (Math.random() * 0.035).toFixed(3) + ")"; ctx.fillRect(Math.random() * Wd, Math.random() * H, 1.2, 1.2); }
    ctx.fillStyle = "#c1121f"; ctx.fillRect(0, 0, Wd, 8);
    const oct = await loadImg("assets/octopus.png");
    if (oct) { ctx.globalAlpha = 0.16; ctx.drawImage(oct, Wd - 470, 120, 440, 440 * (oct.height / oct.width || 1)); ctx.globalAlpha = 1; }
    const logo = await loadImg("assets/octopus.svg");
    if (logo) ctx.drawImage(logo, 52, 34, 74, 64);
    try { await document.fonts.load('40px "Black Ops One"'); } catch (e) {}
    ctx.fillStyle = "#f2f2f2"; ctx.font = '46px "Black Ops One", Impact, sans-serif'; ctx.textAlign = "left";
    ctx.fillText("TERRA CLASSIC", 142, 80);
    ctx.fillStyle = "#4f8cff"; ctx.fillRect(146, 92, 12, 12);
    ctx.fillStyle = "#9aa0ab"; ctx.font = "600 20px system-ui, sans-serif";
    const now = new Date();
    ctx.fillText("LUNC · columbus-5 · daily snapshot · " + now.getUTCDate() + " " + MON[now.getUTCMonth()] + " " + now.getUTCFullYear() + " UTC", 168, 105);
    const s = cardStats();
    const tiles = [
      ["LUNC PRICE", price(s.lp && s.lp.price), s.lp && s.lp.change24h != null ? (s.lp.change24h >= 0 ? "▲ " : "▼ ") + Math.abs(s.lp.change24h).toFixed(2) + "% 24h" : "", s.lp && s.lp.change24h < 0 ? "#f0635f" : "#3ecf8e"],
      ["BURNED · LAST FULL DAY", s.b24 != null ? compact(s.b24) + " LUNC" : "—", s.b24day ? s.b24day + " UTC" : "", "#e0242f"],
      ["BURNED · 7 DAYS", compact(s.b7) + " LUNC", s.lp ? usd(s.b7 * s.lp.price) : "", "#e0242f"],
      ["TOTAL SUPPLY", s.supply ? compact(s.supply) + " LUNC" : "—", "on-chain", "#4f8cff"],
      ["BURN TAX", s.tax != null ? pctv(s.tax, 2) : "—", "of each taxed transfer", "#e0242f"],
      ["UNLOCKING · 7 DAYS", s.W ? compact(s.W.next7) + " LUNC" : "—", "unbonding wave", "#f0a43e"],
    ];
    tiles.forEach((t, i) => {
      const col = i % 3, row = Math.floor(i / 3);
      const x = 52 + col * 368, y = 150 + row * 170;
      ctx.fillStyle = "rgba(16,16,19,0.88)"; ctx.strokeStyle = "#26262c"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(x, y, 344, 150, 14); ctx.fill(); ctx.stroke();
      ctx.fillStyle = t[3]; ctx.fillRect(x, y + 14, 4, 122);
      ctx.fillStyle = "#8d93a0"; ctx.font = "700 17px system-ui, sans-serif"; ctx.fillText(t[0], x + 22, y + 40);
      ctx.fillStyle = "#f4f4f5"; ctx.font = "800 38px system-ui, sans-serif"; ctx.fillText(t[1], x + 22, y + 92);
      ctx.fillStyle = t[3]; ctx.font = "600 19px system-ui, sans-serif"; ctx.fillText(t[2] || "", x + 22, y + 126);
    });
    // projection headline
    ctx.fillStyle = "rgba(16,16,19,0.88)"; ctx.strokeStyle = "#3a1418";
    ctx.beginPath(); ctx.roundRect(52, 496, 1096, 104, 14); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#8d93a0"; ctx.font = "700 16px system-ui, sans-serif"; ctx.fillText("BURN PROJECTION · ESTIMATE AT 30-DAY PACE", 74, 528);
    let line = "Projection unavailable";
    if (s.P) {
      const next = s.P.ms[0];
      line = "Supply in 1 year ≈ " + compact(s.P.proj(s.P.mid, 1)) + " · in 5 years ≈ " + compact(s.P.proj(s.P.mid, 5)) + (next ? " · " + compact(next.m) + " in ~" + days(next.days) : "");
    }
    ctx.fillStyle = "#f4f4f5"; ctx.font = "700 30px system-ui, sans-serif"; ctx.fillText(line, 74, 574);
    ctx.fillStyle = "#8b97ad"; ctx.font = "500 18px system-ui, sans-serif";
    ctx.fillText("Read-only community dashboard · not financial advice", 52, H - 34);
    ctx.textAlign = "right"; ctx.fillText("sidtheslothx42.github.io/terra-classic-dashboard", Wd - 52, H - 34);
    return cv;
  }
  let blobUrl = null;
  const toBlob = (cv) => new Promise((res) => cv.toBlob(res, "image/png"));
  const status = (m) => { const el = $("shareStatus"); if (el) el.textContent = m; };
  function tweetUrl() {
    const s = cardStats();
    const parts = ["$LUNC Terra Classic daily"];
    if (s.lp) parts.push("price " + price(s.lp.price) + (s.lp.change24h != null ? " (" + (s.lp.change24h >= 0 ? "+" : "") + s.lp.change24h.toFixed(2) + "%)" : ""));
    if (s.b24 != null) parts.push("burned " + compact(s.b24) + " last day");
    if (s.b7) parts.push(compact(s.b7) + " in 7d");
    if (s.supply) parts.push("supply " + compact(s.supply));
    return "https://twitter.com/intent/tweet?text=" + encodeURIComponent(parts.join(" · ")) + "&url=" + encodeURIComponent(SITE);
  }
  async function openShare() {
    const dlg = $("shareDialog");
    if (!dlg) return;
    dlg.hidden = false;
    status("Drawing…");
    try {
      const cv = await drawCard();
      const blob = await toBlob(cv);
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      blobUrl = blob ? URL.createObjectURL(blob) : null;
      const dl = $("shareDownload");
      if (blobUrl) { dl.href = blobUrl; dl.download = "terra-classic-" + new Date().toISOString().slice(0, 10) + ".png"; dl.hidden = false; }
      $("shareTweet").href = tweetUrl();
      status(blob ? "PNG ready. Download it, then attach it to your post on X." : "Could not create the image.");
    } catch (e) { status("Could not create the image."); console.warn("share", e); }
  }
  async function copyShare() {
    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error("unsupported");
      const blob = await toBlob($("shareCanvas"));
      await navigator.clipboard.write([new window.ClipboardItem({ "image/png": blob })]);
      status("Image copied to the clipboard.");
    } catch (e) { status("Copy is not available in this browser. Use Download instead."); }
  }

  // ---------- oracle vs market (chain tab) ----------
  function oracleMarketCard() {
    const E = X.eco;
    if (!E || !E.oracle) return "";
    const O = E.oracle;
    const rows = O.rates.filter((r) => r.market != null).map((r) => {
      const d = r.diff;
      const cls = d == null ? "" : Math.abs(d) < 0.02 ? "good" : Math.abs(d) < 0.05 ? "warn" : "bad";
      const f = (v) => (v == null ? "—" : v >= 1 ? v.toFixed(4) : v.toPrecision(5));
      return '<tr><td class="l">' + esc(r.symbol) + "</td><td>" + f(r.oracle) + "</td><td>" + f(r.market) + '</td><td>' + (d == null ? "—" : '<span class="tag ' + cls + '">' + signed(d * 100, (v) => v.toFixed(2) + "%") + "</span>") + "</td></tr>";
    }).join("");
    const c = A.chain();
    const split = c ? A.taxSplit(c.tax) : null;
    const full = A.burnDays().filter((d) => !d.partial).slice(-7);
    const tax7 = full.reduce((s, d) => s + d.taxLunc, 0) / Math.max(1, full.length);
    const oracleDaily = split && split.burn > 0 ? (tax7 / split.burn) * split.oracle : null;
    return '<div class="grid g-2-1"><div class="card"><h3>Oracle rates vs market <span class="right">foreign units per 1 LUNC · FX from open.er-api.com</span></h3><div class="table-wrap" style="max-height:420px"><table class="vals"><thead><tr><th class="l">Currency</th><th>Oracle</th><th>Market</th><th>Oracle vs market</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
      '<div class="note">Market = LUNC/USD price × USD exchange rate of the currency. Snapshot ' + F.utc(E.generatedAt) + ".</div></div>" +
      '<div class="card"><h3>Oracle pool value and inflow</h3><div class="params" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
        param("Pool value", usd(O.poolUsd), O.pool.length + " denoms") +
        param("LUNC", compact((O.pool.find((x) => x.denom === "uluna") || {}).amount)) +
        param("Oracle share of tax", split ? pctv(split.oracle, 1) : "—", "after split") +
        param("Est. daily inflow", oracleDaily != null ? compact(oracleDaily) + " LUNC" : "—", "7-day avg tax × oracle share") +
      '</div><div class="note">The oracle pool receives its share of the burn tax and funds oracle rewards.</div></div></div>';
  }


  // ---------- holders ----------
  async function loadHolders() {
    if (X.holders || X.holdersLoading) return;
    X.holdersLoading = true;
    X.holders = await A.local("data/holders.json").catch(() => null);
    X.holdersLoading = false;
    renderHolders();
  }
  function renderHolders() {
    const el = $("tab-holders");
    if (!el) return;
    if (!X.holders) { loadHolders(); el.innerHTML = '<div class="card"><div class="muted small">Loading holders…</div></div>'; return; }
    const den = X.holdDenom === "uusd" ? "uusd" : "uluna";
    const H = X.holders.denoms && X.holders.denoms[den];
    const toggle = seg("holdDenom", [["uluna", "LUNC"], ["uusd", "USTC"]], den);
    if (!H || H.count == null) {
      el.innerHTML = '<div class="card"><h3>Holders <span class="right">' + toggle + '</span></h3><div class="muted small">Holder scan in progress' + (H && H.progress ? " · " + F.num(H.progress.holdersSoFar) + " addresses so far" : "") + ".</div></div>";
      return;
    }
    const sym = H.symbol;
    const hist = (H.history || []).map((h) => [Date.parse(h.d + "T00:00:00Z"), h.count]);
    const maxB = Math.max(...H.buckets.map((b) => b.n), 1);
    const buckets = H.buckets.map((b) => '<div class="lb-row" style="display:grid;grid-template-columns:110px 1fr 90px 90px;gap:8px;align-items:center;font-size:12.5px;margin:4px 0"><span>' + esc(b.label) + " " + sym + '</span><div class="lb-bar"><i style="width:' + ((b.n / maxB) * 100).toFixed(1) + '%;background:' + COL.lunc + '"></i></div><span style="text-align:right">' + F.num(b.n) + '</span><span style="text-align:right" class="muted">' + compact(b.amount) + "</span></div>").join("");
    const rows = H.top.map((t) => '<tr><td>' + t.rank + '</td><td class="l"><a class="addr" href="' + FINDER_ACC + esc(t.addr) + '" target="_blank" rel="noopener">' + esc(shortAddr(t.addr)) + '</a> <button type="button" class="copybtn" data-copy="' + esc(t.addr) + '" title="Copy address">⧉</button> <a class="muted small" href="https://www.mintscan.io/terra-classic/address/' + esc(t.addr) + '" target="_blank" rel="noopener">Mintscan</a>' + (t.label ? ' <span class="tag ' + (t.kind === "module" ? "blue" : t.kind === "exchange" ? "warn" : "") + '">' + esc(t.label) + "</span>" : "") + "</td><td>" + compact(t.amount) + "</td><td>" + pctv(t.share, 2) + "</td></tr>").join("");
    el.innerHTML = '<div class="heroes">' +
      hero(sym + " holders", F.num(H.count), "addresses with a balance", "blue") +
      hero("Top 10 share", pctv(H.top10Share, 1), "of supply, incl. module accounts", "warn") +
      hero("Top 10 excl. modules", pctv(H.top10ShareExModules, 1), "of supply", "") +
      hero("Top 100 share", pctv(H.top100Share, 2), "of supply", "") +
      hero("Scan finished", F.utc(H.scannedAt, { dateOnly: true }), "UTC", "") +
      "</div>" +
      '<div class="grid g-2"><div class="card"><h3>Holder count trend <span class="right">' + toggle + "</span></h3>" + (hist.length > 1 ? lineSvg(hist, 520, 200, COL.lunc, (v) => F.num(Math.round(v))) : '<div class="note">Daily holder counts are recorded from ' + esc((hist[0] && new Date(hist[0][0]).toISOString().slice(0, 10)) || "today") + " UTC; the trend appears once there are two daily scans.</div>") + "</div>" +
      '<div class="card"><h3>Holders by balance <span class="right">addresses · ' + sym + " held</span></h3>" + buckets + "</div></div>" +
      '<div class="card" style="margin-top:14px"><h3>Top 100 ' + sym + ' holders <span class="right">Finder · Mintscan</span></h3><div class="table-wrap"><table class="vals"><thead><tr><th>#</th><th class="l">Address</th><th>' + sym + "</th><th>Share</th></tr></thead><tbody>" + rows + "</tbody></table></div>" +
      '<div class="note">' + esc(X.holders.note || "") + " Module accounts and contracts are tagged from on-chain identity. Exchange wallets are labelled only when a public source confirms them.</div></div>";
    A.bindTips(el);
  }


  // ---------- exchange flows ----------
  async function loadExchange() {
    if (X.exch || X.exchLoading) return;
    X.exchLoading = true;
    X.exch = await A.local("data/exchange-flows.json").catch(() => null);
    X.exchLoading = false;
    if (X.exch) { renderActivity(); if (window.TC_EXTRA) render(); }
  }
  function signedLunc(v) { return (v > 0 ? "+" : v < 0 ? "−" : "") + compact(Math.abs(v)); }
  function exchangeCard() {
    const F0 = X.exch;
    if (!F0) { loadExchange(); return ""; }
    const wn = (w, label) => hero("Net LUNC · " + label, signedLunc(w.luncNet) + " <small>LUNC</small>", "in " + compact(w.luncIn) + " · out " + compact(w.luncOut), w.luncNet > 0 ? "good" : w.luncNet < 0 ? "red" : "");
    const days = F0.daily || [];
    const items = days.map((d) => ({ x: dayLabel(d.d), value: d.luncIn - d.luncOut, tip: d.d + " UTC · in " + compact(d.luncIn) + " · out " + compact(d.luncOut) + " · net " + signedLunc(d.luncIn - d.luncOut) + " LUNC", segs: [{ value: Math.abs(d.luncIn - d.luncOut), color: d.luncIn - d.luncOut >= 0 ? COL.good : COL.bad }] }));
    const bal = Object.fromEntries((F0.balances || []).map((b) => [b.addr, b]));
    const wallets = F0.exchanges.map((x) => { const p = F0.windows.d7.perWallet.find((y) => y.addr === x.addr) || {}; const b = bal[x.addr] || {}; return '<tr><td class="l"><a class="addr" href="' + FINDER_ACC + x.addr + '" target="_blank" rel="noopener">' + esc(shortAddr(x.addr)) + "</a> <b>" + esc(x.name) + "</b> · " + esc(x.role) + '</td><td>' + compact(b.lunc || 0) + "</td><td>" + compact(b.ustc || 0) + "</td><td>" + signedLunc((p.luncIn || 0) - (p.luncOut || 0)) + '</td><td class="l"><a href="' + esc(x.sourceUrl) + '" target="_blank" rel="noopener">' + esc(x.source) + " ↗</a></td></tr>"; }).join("");
    const large = (F0.large || []).slice(0, 15).map((e) => '<div class="feed-row mv"><span class="muted small">' + F.utc(e.t) + '</span><span class="tag ' + (e.dir === "in" ? "good" : "warn") + '">' + (e.dir === "in" ? "Inflow" : "Outflow") + '</span><span class="body">' + (e.lunc ? compact(e.lunc) + " LUNC" : "") + (e.ustc ? " " + compact(e.ustc) + " USTC" : "") + (e.dir === "in" ? " into " : " out of ") + "Binance · " + (e.burn ? "burn module" : '<a class="addr" href="' + FINDER_ACC + esc(e.cp) + '" target="_blank" rel="noopener">' + esc(shortAddr(e.cp)) + "</a>") + ' · <a href="' + FINDER_TX + e.hash + '" target="_blank" rel="noopener">tx ↗</a></span></div>').join("");
    const w7 = F0.windows.d7;
    return '<div class="card" style="margin-top:14px"><h3>Exchange flows · Binance <span class="right">LUNC and USTC · UTC</span></h3>' +
      '<div class="heroes">' + wn(F0.windows.h24, "24h") + wn(w7, "7d") + wn(F0.windows.d30, "30d") +
      hero("Net USTC · 7d", signedLunc(w7.ustcNet) + " <small>USTC</small>", "in " + compact(w7.ustcIn) + " · out " + compact(w7.ustcOut), "") + "</div>" +
      '<h3 style="margin-top:10px">Daily net LUNC flow <span class="right">green = net inflow to Binance · red = net outflow</span></h3>' + (items.length ? barsChart(items) : "") +
      '<div class="table-wrap" style="margin-top:10px"><table class="vals"><thead><tr><th class="l">Wallet</th><th>LUNC balance</th><th>USTC balance</th><th>7d net LUNC</th><th class="l">Source</th></tr></thead><tbody>' + wallets + "</tbody></table></div>" +
      (large ? '<h3 style="margin-top:10px">Large transfers</h3><div class="feed moves">' + large + "</div>" : "") +
      '<div class="note">' + esc(F0.note) + " Only wallets confirmed by the cited public sources are included.</div></div>";
  }


  function liquidityCards(liq) {
    if (!liq || !liq.tokens) return '<div class="card"><h3>Top tokens by liquidity</h3><div class="muted small">Unavailable.</div></div>';
    const dexTxt = (t) => Object.entries(t.dexes || {}).filter(([, v]) => v > 0).map(([k]) => k).join(", ") || Object.keys(t.dexes || {}).join(", ");
    const list = (rows, color) => {
      const max = Math.max(...rows.map((x) => x.usd), 1);
      return '<div class="pool-list">' + rows.map((t) => '<div class="pool-row"><span class="nm">' + esc(t.symbol) + '</span><div class="track"><i style="width:' + ((t.usd / max) * 100).toFixed(1) + '%;background:' + color + '"></i></div><span class="amt">' + usd(t.usd) + " · " + t.pools + " pools · " + esc(dexTxt(t)) + "</span></div>").join("") + "</div>";
    };
    const feat = liq.featured || [];
    const cw = (liq.cw20 || []).filter((t) => !feat.some((f) => "cw20:" + f.addr === t.denom));
    const cwRows = feat.concat(cw.sort((a, b) => b.usd - a.usd).slice(0, 15)).sort((a, b) => b.usd - a.usd);
    const nat = (liq.native || []).filter((t) => t.usd > 0).slice(0, 10);
    const dexes = Object.entries(liq.dexes || {}).map(([k, v]) => k + " " + v).join(" · ");
    return '<div class="grid g-2" style="margin-top:14px"><div class="card"><h3>CW20 community tokens by liquidity <span class="right">both sides valued at current prices</span></h3>' + list(cwRows, COL.community) +
      '<div class="note">JURIS and DO are always listed. Token symbols are read from each CW20 contract (token_info). Pools merged across ' + esc(dexes) + " pairs. Garuda lists only 10 pairs through its factory query.</div></div>" +
      '<div class="card"><h3>Native and bridged tokens by liquidity <span class="right">LUNC, USTC, stablecoins, IBC</span></h3>' + list(nat, COL.lunc) +
      '<div class="note">' + liq.pairs + " pairs scanned on Terraswap, Terraport and Garuda. Loop and Astroport Classic were not added: no verified factory was checked.</div></div></div>";
  }

  // ---------- render hook ----------
  function append(tabId, html) {
    const el = $(tabId);
    if (!el || !html) return;
    const holder = document.createElement("div");
    holder.className = "extra-block";
    holder.innerHTML = html;
    el.appendChild(holder);
    A.bindTips(holder);
  }
  function render() {
    if (!X.loaded) return;
    append("tab-overview", '<div class="grid g-2-1">' + projectionCard(true) + overviewMoves() + "</div>");
    append("tab-burns", projectionCard(false) + leaderboardCard() + directBurnsCard());
    append("tab-supply", unbondingCard());
    append("tab-chain", oracleMarketCard());
    renderStaking(); renderTreasury(); renderDefi(); renderActivity(); renderHolders(); renderAlerts();
    checkAlerts();
  }
  function overviewMoves() {
    const moves = bigMoves().slice(0, 5);
    return '<div class="card"><h3>Big moves <span class="right"><a href="#alerts">All →</a></span></h3>' + (moves.length ? '<div class="feed moves">' + moves.map((m) => '<div class="feed-row mv ' + m.level + '"><span class="t">' + F.utc(m.t, { dateOnly: true }) + '</span><span class="tag ' + (m.level === "neutral" ? "" : m.level) + '">' + esc(m.title) + '</span><span class="body">' + esc(m.body) + "</span></div>").join("") + "</div>" : '<div class="muted small">No big moves detected.</div>') + "</div>";
  }

  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-xseg] button");
    if (!b) return;
    const name = b.parentElement.getAttribute("data-xseg"), v = b.getAttribute("data-v");
    if (name === "boardWin") X.boardWin = v;
    if (name === "boardMode") X.boardMode = v;
    if (name === "redelWin") X.redelWin = v;
    if (name === "alertFilter") X.alertFilter = v;
    if (name === "ibcWin") X.ibcWin = v;
    if (name === "holdDenom") X.holdDenom = v;
    render();
  });

  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-copy]");
    if (!b) return;
    try { await navigator.clipboard.writeText(b.getAttribute("data-copy")); b.textContent = "✓"; setTimeout(() => { b.textContent = "⧉"; }, 1200); } catch (e) {}
  });
  function start() {
    const btn = $("shareBtn");
    if (btn) btn.addEventListener("click", openShare);
    const cl = $("shareClose");
    if (cl) cl.addEventListener("click", () => { $("shareDialog").hidden = true; });
    const cp = $("shareCopy");
    if (cp) cp.addEventListener("click", copyShare);
    const dlg = $("shareDialog");
    if (dlg) dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.hidden = true; });
    load().then(() => { if (window.TC_APP) render(); });
    setInterval(() => load().then(render), 15 * 60000);
  }
  window.TC_EXTRA = { render, drawCard, bigMoves, projections, cardStats };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
