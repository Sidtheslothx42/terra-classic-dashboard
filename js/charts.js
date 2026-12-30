// Small canvas/SVG chart helpers: zoomable time-series line chart, sparklines, donut.
(function (root) {
  "use strict";
  const F = root.TG_FMT;

  function spark(values, w, h, color) {
    if (!values || values.length < 2) return "";
    const min = Math.min(...values), max = Math.max(...values);
    const span = max - min || 1;
    const pts = values.map((v, i) => ((i / (values.length - 1)) * (w - 2) + 1).toFixed(1) + "," + (h - 2 - ((v - min) / span) * (h - 4)).toFixed(1));
    return '<svg class="spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '" aria-hidden="true"><polyline fill="none" stroke="' + color + '" stroke-width="1.5" points="' + pts.join(" ") + '"/></svg>';
  }

  function donut(parts, size, thickness, centerTop, centerBottom) {
    const total = parts.reduce((s, p) => s + p.value, 0) || 1;
    const r = size / 2 - thickness / 2 - 1;
    const c = size / 2;
    const C = 2 * Math.PI * r;
    let off = 0;
    let s = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + " " + size + '" role="img">';
    s += '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="#1a1a1e" stroke-width="' + thickness + '"/>';
    for (const p of parts) {
      const len = (p.value / total) * C;
      s += '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="' + p.color + '" stroke-width="' + thickness + '" stroke-dasharray="' + len.toFixed(2) + " " + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 ' + c + " " + c + ')"><title>' + F.esc(p.label) + "</title></circle>";
      off += len;
    }
    if (centerTop) s += '<text x="' + c + '" y="' + (c - 2) + '" text-anchor="middle" fill="#fff" font-size="18" font-weight="750">' + F.esc(centerTop) + "</text>";
    if (centerBottom) s += '<text x="' + c + '" y="' + (c + 16) + '" text-anchor="middle" fill="#a3a8b3" font-size="11">' + F.esc(centerBottom) + "</text>";
    return s + "</svg>";
  }

  // Zoomable line chart. series: [{name, color, points: [[t, v]], axis: 'l'|'r', fill}]
  function timeChart(canvas, opts) {
    const ctx = canvas.getContext("2d");
    const state = { view: null, hover: null, drag: null, pointers: new Map(), pinch: null };
    const allT = () => { let a = Infinity, b = -Infinity; for (const s of opts.series) for (const p of s.points) { if (p[0] < a) a = p[0]; if (p[0] > b) b = p[0]; } return [a, b]; };

    function dims() {
      const w = canvas.clientWidth || 600;
      const h = opts.height || 320;
      const dpr = Math.min(root.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.height = h + "px"; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h };
    }

    function view() {
      const [a, b] = allT();
      if (!state.view) return [a, b];
      return state.view;
    }

    function setView(min, max) {
      const [a, b] = allT();
      const minSpan = Math.max((b - a) / 500, 3600e3);
      if (max - min < minSpan) { const c = (min + max) / 2; min = c - minSpan / 2; max = c + minSpan / 2; }
      if (max - min >= b - a) { state.view = null; return; }
      if (min < a) { max += a - min; min = a; }
      if (max > b) { min -= max - b; max = b; }
      state.view = [Math.max(min, a), Math.min(max, b)];
    }

    function draw() {
      const { w, h } = dims();
      ctx.clearRect(0, 0, w, h);
      const hasR = opts.series.some((s) => s.axis === "r");
      const padL = 62, padR = hasR ? 58 : 14, padT = 12, padB = 26;
      const [t0, t1] = view();
      const X = (t) => padL + ((t - t0) / (t1 - t0 || 1)) * (w - padL - padR);
      const ranges = {};
      for (const ax of ["l", "r"]) {
        let lo = Infinity, hi = -Infinity;
        for (const s of opts.series) if ((s.axis || "l") === ax) for (const p of s.points) if (p[0] >= t0 && p[0] <= t1) { if (p[1] < lo) lo = p[1]; if (p[1] > hi) hi = p[1]; }
        if (!isFinite(lo)) { lo = 0; hi = 1; }
        const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.05 || 1;
        if (opts.bars) lo = 0; else lo -= pad;
        hi += pad;
        ranges[ax] = [lo, hi];
      }
      const Y = (v, ax) => { const [lo, hi] = ranges[ax || "l"]; return padT + (1 - (v - lo) / (hi - lo || 1)) * (h - padT - padB); };
      ctx.font = "11px Inter, system-ui, sans-serif";
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const [lo, hi] = ranges.l;
        const v = lo + ((hi - lo) * i) / 4;
        const y = Y(v, "l");
        ctx.strokeStyle = "#1f1f24";
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
        ctx.fillStyle = "#8d93a0"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
        ctx.fillText((opts.fmtL || String)(v), padL - 6, y);
        if (hasR) {
          const [rlo, rhi] = ranges.r;
          ctx.textAlign = "left";
          ctx.fillText((opts.fmtR || String)(rlo + ((rhi - rlo) * i) / 4), w - padR + 6, y);
        }
      }
      const ticks = w < 500 ? 3 : 6;
      ctx.fillStyle = "#8d93a0"; ctx.textBaseline = "top";
      for (let i = 0; i <= ticks; i++) {
        const t = t0 + ((t1 - t0) * i) / ticks;
        const x = X(t);
        const d = new Date(t);
        const span = t1 - t0;
        const lab = span > 120 * 86400e3 ? d.getUTCDate() + " " + F.monthLabel(d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0"))
          : span > 3 * 86400e3 ? d.getUTCDate() + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]
          : String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
        ctx.textAlign = i === 0 ? "left" : i === ticks ? "right" : "center";
        ctx.fillText(lab, x, h - padB + 7);
      }
      ctx.save();
      ctx.beginPath(); ctx.rect(padL, 0, w - padL - padR, h); ctx.clip();
      for (const s of opts.series) {
        const pts = s.points;
        if (!pts.length) continue;
        if (s.type === "bar") {
          const bw = Math.max(1, ((w - padL - padR) / Math.max(pts.length, 1)) * 0.7);
          ctx.fillStyle = s.color;
          for (const p of pts) { if (p[0] < t0 - 86400e3 || p[0] > t1 + 86400e3) continue; const y = Y(p[1], s.axis); ctx.fillRect(X(p[0]) - bw / 2, y, bw, Y(0, s.axis) - y); }
          continue;
        }
        ctx.beginPath();
        let started = false;
        for (const p of pts) { const x = X(p[0]), y = Y(p[1], s.axis); if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y); }
        if (s.fill) {
          const last = pts[pts.length - 1], first = pts[0];
          ctx.lineTo(X(last[0]), Y(ranges[s.axis || "l"][0], s.axis));
          ctx.lineTo(X(first[0]), Y(ranges[s.axis || "l"][0], s.axis));
          ctx.closePath();
          const g = ctx.createLinearGradient(0, padT, 0, h - padB);
          g.addColorStop(0, s.fill); g.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = g; ctx.fill();
          ctx.beginPath(); started = false;
          for (const p of pts) { const x = X(p[0]), y = Y(p[1], s.axis); if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y); }
        }
        ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 1.8; ctx.stroke();
      }
      if (state.hover != null) {
        const x = X(state.hover.t);
        ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, h - padB); ctx.stroke(); ctx.setLineDash([]);
        for (const s of opts.series) if (s.type !== "bar" && state.hover.vals[s.name] != null) {
          ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(x, Y(state.hover.vals[s.name], s.axis), 3.5, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
      state.geom = { padL, padR, w, t0, t1 };
    }

    function nearest(series, t) {
      const pts = series.points;
      if (!pts.length) return null;
      let lo = 0, hi = pts.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m][0] < t) lo = m; else hi = m; }
      return Math.abs(pts[lo][0] - t) < Math.abs(pts[hi][0] - t) ? pts[lo] : pts[hi];
    }

    function onMove(ev) {
      const g = state.geom; if (!g) return;
      const r = canvas.getBoundingClientRect();
      const x = ev.clientX - r.left;
      if (state.drag) {
        const dt = ((state.drag.x - x) / (g.w - g.padL - g.padR)) * (state.drag.t1 - state.drag.t0);
        setView(state.drag.t0 + dt, state.drag.t1 + dt);
        draw();
        return;
      }
      const t = g.t0 + ((x - g.padL) / (g.w - g.padL - g.padR)) * (g.t1 - g.t0);
      const main = opts.series.find((s) => s.points.length);
      if (!main) return;
      const np = nearest(main, t);
      const vals = {};
      for (const s of opts.series) { const p = nearest(s, np[0]); vals[s.name] = p ? p[1] : null; }
      state.hover = { t: np[0], vals };
      draw();
      if (opts.tip) opts.tip(ev, state.hover);
    }

    canvas.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      const g = state.geom; if (!g) return;
      const r = canvas.getBoundingClientRect();
      const x = ev.clientX - r.left;
      const frac = Math.min(1, Math.max(0, (x - g.padL) / (g.w - g.padL - g.padR)));
      const [t0, t1] = view();
      const k = ev.deltaY > 0 ? 1.18 : 1 / 1.18;
      const span = (t1 - t0) * k;
      const c = t0 + frac * (t1 - t0);
      setView(c - frac * span, c + (1 - frac) * span);
      draw();
      if (opts.onView) opts.onView(state.view);
    }, { passive: false });
    canvas.addEventListener("pointerdown", (ev) => {
      state.pointers.set(ev.pointerId, ev.clientX);
      canvas.setPointerCapture(ev.pointerId);
      const [t0, t1] = view();
      state.drag = { x: ev.clientX, t0, t1 };
      if (state.pointers.size === 2) {
        const xs = [...state.pointers.values()];
        state.pinch = { d: Math.abs(xs[0] - xs[1]), t0, t1 };
        state.drag = null;
      }
    });
    canvas.addEventListener("pointermove", (ev) => {
      if (state.pointers.has(ev.pointerId)) state.pointers.set(ev.pointerId, ev.clientX);
      if (state.pinch && state.pointers.size === 2) {
        const xs = [...state.pointers.values()];
        const d = Math.abs(xs[0] - xs[1]) || 1;
        const k = state.pinch.d / d;
        const c = (state.pinch.t0 + state.pinch.t1) / 2;
        const span = (state.pinch.t1 - state.pinch.t0) * k;
        setView(c - span / 2, c + span / 2);
        draw();
        return;
      }
      onMove(ev);
    });
    const end = (ev) => { state.pointers.delete(ev.pointerId); state.drag = null; if (state.pointers.size < 2) state.pinch = null; if (opts.onView) opts.onView(state.view); };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("pointerleave", () => { state.hover = null; draw(); if (opts.tip) opts.tip(null); });
    canvas.addEventListener("dblclick", () => { state.view = null; draw(); if (opts.onView) opts.onView(null); });
    root.addEventListener("resize", draw);

    draw();
    return {
      draw,
      reset() { state.view = null; draw(); },
      setRange(ms) {
        if (!ms) { state.view = null; draw(); return; }
        const [, b] = allT();
        setView(b - ms, b); draw();
      },
      get view() { return state.view; },
    };
  }

  root.TC_CHARTS = { spark, donut, timeChart };
})(typeof globalThis !== "undefined" ? globalThis : this);
