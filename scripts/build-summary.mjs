// Writes data/overview-extra.json: the small slice of burn, staking and ecosystem data the Overview tab needs,
// so the first load does not download the full staking-flows, burners, ecosystem and validator-names files.
import fs from "fs";
const DATA = new URL("../data/", import.meta.url);
const read = (n, fb) => { try { return JSON.parse(fs.readFileSync(new URL(n, DATA), "utf8")); } catch (e) { return fb; } };
const b = read("burners.json", null);
const f = read("staking-flows.json", null);
const e = read("ecosystem.json", null);
const names = read("validator-names.json", {});
const flows = f ? {
  generatedAt: f.generatedAt, source: f.source, note: f.note, reconcile: f.reconcile,
  unbonding: (f.unbonding || []).map((u) => [Math.round(u.a), u.c.slice(0, 16)]),
  undelegations: (f.undelegations || []).filter((u) => u.a >= 20e6),
  redelegations: (f.redelegations || []).filter((u) => u.a >= 20e6),
  cancels: f.cancels,
} : null;
const used = new Set();
if (flows) for (const u of [...flows.undelegations, ...flows.redelegations]) { if (u.v) used.add(u.v); if (u.s) used.add(u.s); }
const nm = {};
for (const k of used) if (names[k]) nm[k] = names[k];
const out = {
  generatedAt: new Date().toISOString(),
  burners: b ? { indexStart: b.indexStart, directBurns: b.directBurns || [] } : null,
  flows,
  eco: e ? { treasury: { spends: (e.treasury && e.treasury.spends) || [] } } : null,
  names: nm,
};
fs.writeFileSync(new URL("overview-extra.json", DATA), JSON.stringify(out));
console.log("overview-extra.json", fs.statSync(new URL("overview-extra.json", DATA)).size, "bytes");
