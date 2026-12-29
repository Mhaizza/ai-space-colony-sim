// D-199-IMPLEMENT-R2 — checks the 16 per-colonist observer runs against the earlier measurement runs and prints
// one JSON document. Reads raw files only; writes nothing.
// Run from <wt>/prototype: bun ../_evidence-199-impl/observer-per-colonist-summary.script.ts
import { readFileSync } from "node:fs";

const read = (name: string): any => {
  const lines = readFileSync(new URL(`./${name}.jsonl`, import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("{"));
  if (lines.length !== 1) throw new Error(`${name}: expected one JSON line, got ${lines.length}`);
  return JSON.parse(lines[0]);
};
const canon = (v: any): any =>
  Array.isArray(v) ? v.map(canon)
    : v !== null && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]))
      : v;
const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const merge = (recs: Record<string, number>[]) => {
  const out: Record<string, number> = {};
  for (const r of recs) for (const [k, v] of Object.entries(r)) out[k] = (out[k] ?? 0) + v;
  return out;
};
const total = (r: Record<string, number>) => Object.values(r).reduce((s, v) => s + v, 0);
const sum = (xs: number[]) => xs.reduce((s, v) => s + v, 0);
const maxOrNull = (xs: (number | null)[]) => {
  const n = xs.filter((x): x is number => x !== null);
  return n.length === 0 ? null : Math.max(...n);
};

const mergeHolds = (per: any[], need: "hunger" | "rest") => {
  const rows = per.map((p, index) => ({ ...p.holds[need], index }));
  // The colony-wide list was in chronological order, colonists in roster order within a tick; first maximum wins.
  const longest = rows.filter((r) => r.longest !== null)
    .sort((a, b) => b.longest.length - a.longest.length || a.longest.end - b.longest.end || a.index - b.index)[0]?.longest ?? null;
  return {
    closed: sum(rows.map((r) => r.closed)), reasons: merge(rows.map((r) => r.reasons)),
    maxLength: maxOrNull(rows.map((r) => r.maxLength)), longest, maxBound: maxOrNull(rows.map((r) => r.maxBound)),
    overBound: sum(rows.map((r) => r.overBound)), worstLengthMinusBound: maxOrNull(rows.map((r) => r.worstLengthMinusBound)),
    openAtEnd: rows.flatMap((r) => r.openAtEnd),
  };
};

const configs = [3, 8].flatMap((c) => [1, 2, 3, 17].map((s) => `c${c}-s${s}`));
const runs = configs.flatMap((config) => (["base", "new"] as const).map((side) => {
  const obs = read(`obs-${side}-${config}`);
  const ref = read(side === "base" ? `base-v2-${config}` : `new-${config}`);
  const per = obs.perColonist as any[];
  const agg = {
    observer: {
      adoptions: sum(per.map((p) => p.adoptions)),
      backToBack: merge(per.map((p) => p.backToBack)),
      criticalLeftSlotWhileActive: merge(per.map((p) => p.criticalLeftSlotWhileActive)),
      criticalInterruptedByTrigger2: merge(per.map((p) => p.criticalInterruptedByTrigger2)),
    },
    holds: { hunger: mergeHolds(per, "hunger"), rest: mergeHolds(per, "rest") },
  };
  const checks = {
    saveSha256Equal: obs.saveSha256.length === 64 && obs.saveSha256 === ref.saveSha256,
    observerTotalsEqual: same(agg.observer, ref.observer),
    holdsTotalsEqual: same(agg.holds, ref.holds),
    ran14DaysWithoutThrow: obs.crashed === null && obs.finalTick === ref.finalTick,
  };
  return {
    config, side, saveSha256: obs.saveSha256, referenceSaveSha256: ref.saveSha256, checks,
    commitDecisions: obs.commitDecisions, adoptions: agg.observer.adoptions,
    commitsMinusAdoptions: obs.commitDecisions - agg.observer.adoptions, offersCancelledInReference: ref.offers.cancelled,
    perColonist: per.map((p) => ({
      colonist: p.colonist, adoptions: p.adoptions, backToBack: p.backToBack,
      criticalLeftSlotWhileActive: p.criticalLeftSlotWhileActive, trigger2: p.criticalInterruptedByTrigger2,
      hunger: { closed: p.holds.hunger.closed, reasons: p.holds.hunger.reasons, maxLength: p.holds.hunger.maxLength, overBound: p.holds.hunger.overBound, openAtEnd: p.holds.hunger.openAtEnd.length },
      rest: { closed: p.holds.rest.closed, reasons: p.holds.rest.reasons, maxLength: p.holds.rest.maxLength, overBound: p.holds.rest.overBound, openAtEnd: p.holds.rest.openAtEnd.length },
      notGate_switchTickAfterAdoptionTotal: total(p.supplementaryNotGate_switchTickAfterAdoption),
      notGate_criticalRestToWork: p.supplementaryNotGate_switchTickAfterAdoption["criticalNeed:rest -> shiftAssignment:work"] ?? 0,
      notGate_criticalHungerToWork: p.supplementaryNotGate_switchTickAfterAdoption["criticalNeed:hunger -> shiftAssignment:work"] ?? 0,
      notGate_slotEmptiedTickAfterAdoptionTotal: total(p.supplementaryNotGate_slotEmptiedTickAfterAdoption),
    })),
  };
}));

console.log(JSON.stringify({
  runs: runs.length,
  allChecksPass: runs.every((r) => Object.values(r.checks).every(Boolean)),
  commitDifferenceEqualsCancelledOffersInAllRuns: runs.every((r) => r.commitsMinusAdoptions === r.offersCancelledInReference),
  results: runs,
}, null, 1));
