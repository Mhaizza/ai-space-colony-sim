// D-199-IMPLEMENT — baseline (base-v2-*) vs changed (new-*) side by side. Reads raw files only; prints one JSON
// document; writes nothing. "changed" (value differs) and "pass" (gate criterion) are separate fields.
// Run from <wt>/prototype: bun ../_evidence-199-impl/compare.script.ts
import { readFileSync } from "node:fs";

const read = (name: string): any => JSON.parse(readFileSync(new URL(`./${name}.jsonl`, import.meta.url), "utf8"));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sizes = [3, 8];
const seeds = [1, 2, 3, 17];
const configs = sizes.flatMap((c) => seeds.map((s) => ({ c, s, id: `c${c}-s${s}` })));
const runs = configs.map((k) => ({
  ...k, base: read(`base-v2-${k.id}`), next: read(`new-${k.id}`), rep: read(`rep-${k.id}`), det: read(`det-${k.id}`),
}));

// ---- repeat run in a separate process ----
const repeat = runs.map((r) => ({
  config: r.id, baseSha256: r.base.saveSha256, newSha256: r.next.saveSha256, repeatSha256: r.rep.saveSha256,
  repeatIdentical: r.next.saveSha256 === r.rep.saveSha256 && same({ ...r.next, wallMs: 0 }, { ...r.rep, wallMs: 0 }),
  saveChangedFromBase: r.base.saveSha256 !== r.next.saveSha256,
}));
const determinism = runs.map((r) => ({
  config: r.id, doubleRun: r.det.doubleRunIdentical, roundTrip: r.det.saveRoundTripStable, replay: r.det.replay.kind,
  rosterOrder: r.det.rosterOrderIndependent, resumeDay7: r.det.saveLoadContinuationIdentical, finalSaveBytes: r.det.finalSaveBytes,
  pass: r.det.doubleRunIdentical && r.det.saveRoundTripStable && r.det.replay.kind === "match" && r.det.rosterOrderIndependent && r.det.saveLoadContinuationIdentical,
}));

// ---- Gate C2 harness rows ----
const harnessRow = (name: string, kind: string, value: (x: any) => number | boolean, pass: ((v: any) => boolean) | null) => {
  const perConfig = runs.map((r) => ({ config: r.id, base: value(r.base), new: value(r.next), changed: value(r.base) !== value(r.next) }));
  return { row: name, evidence: kind, perConfig, result: pass === null ? "reported" : perConfig.every((p) => pass(p.new)) ? "PASS" : "FAIL" };
};
const m6 = (key: "base" | "next") => runs.filter((r) => r.c === 8).reduce((sum, r) => sum + r[key].C2.M6_confrontations, 0);
const gates = [
  harnessRow("M1 mean confrontations/colonist/day, days 3-14, <= 0.25", "natural", (x) => x.C2.M1_days3to14, (v) => v <= 0.25),
  harnessRow("M1a max confrontations/colonist on one day <= 1", "natural", (x) => x.C2.M1a_maxDay, (v) => v <= 1),
  harnessRow("M2 same pair again within W: never", "natural (+ targeted conflictDetection.test.ts)", (x) => x.C2.M2_harness_sameP_within_W, (v) => v === 0),
  harnessRow("M3 Hostile entries without a negative event: never", "natural", (x) => x.C2.M3_entriesWithoutNegEvent, (v) => v === 0),
  harnessRow("M3 Hostile entries (count)", "natural", (x) => x.C2.M3_hostileEntries, null),
  harnessRow("M4 harness supplement violations", "natural supplement (gate: targeted coolOff.test.ts; synthetic classifier fixtures)", (x) => x.C2.M4_harness_violations, (v) => v === 0),
  harnessRow("M4 qualifying pair-direction ticks", "natural supplement", (x) => x.C2.M4_harness_pairDirTicksPastWindowNoNegEvent, null),
  harnessRow("M4b-1 (expected 0)", "natural", (x) => x.C2.M4b1, (v) => v === 0),
  harnessRow("M4b-2 (reported)", "natural", (x) => x.C2.M4b2, null),
  harnessRow("M5 pairs at -100 on day 14 = 0", "natural", (x) => x.C2.M5_pairsAtMinus100, (v) => v === 0),
  { ...harnessRow("M6 >= 1 confrontation across 4 seeds at 8 colonists", "natural", (x) => x.C2.M6_confrontations, null), sum8: { base: m6("base"), new: m6("next") }, result: m6("next") >= 1 ? "PASS" : "FAIL" },
  { row: "M7 determinism", evidence: "checkColonyDeterminism x8 + repeat process x8", result: determinism.every((d) => d.pass) && repeat.every((d) => d.repeatIdentical) ? "PASS" : "FAIL" },
  harnessRow("M9 14 days without throw", "natural", (x) => x.C2.M9_ran14DaysWithoutThrow, (v) => v === true),
  harnessRow("hostile directions at end (context, no gate)", "natural", (x) => x.C2.hostileDirectionsEnd, null),
];

// ---- section 5.2 table. Fed days = days before the food-out (transition) day. ----
const table52 = (x: any) => {
  const transitionDay = x.foodOutTick === null ? null : Math.floor((x.foodOutTick - 1) / 1440) + 1;
  const fed = x.table.filter((d: any) => transitionDay === null || d.day < transitionDay);
  const out = x.table.filter((d: any) => transitionDay !== null && d.day > transitionDay);
  const sum = (days: any[], f: string) => days.reduce((s, d) => s + d[f], 0);
  const rate = (days: any[], f: string) => (days.length === 0 ? null : Number((sum(days, f) / (x.colonists * days.length)).toFixed(2)));
  return {
    foodOutTick: x.foodOutTick, foodOutDay: transitionDay, fedDays: fed.length, foodOutDays: out.length,
    fedPerColonistDay: {
      critRestCommits: rate(fed, "commitCritRest"), critHungerCommits: rate(fed, "commitCritHunger"), workInterruptions: rate(fed, "hpcWork"),
      workResumptions: rate(fed, "resumedWork"), restCompletions: rate(fed, "complRest"), eatCompletions: rate(fed, "complEat"),
    },
    foodOutPerColonistDay: { critRestCommits: rate(out, "commitCritRest"), blockCrit: rate(out, "blockCrit"), workResumptions: rate(out, "resumedWork") },
    total14d: Object.fromEntries(
      ["decisions", "commitCritHunger", "commitCritRest", "commitWork", "hpcWork", "hpcOther", "resumedWork", "resumedOther", "completions", "complEat", "complRest",
        "blockages", "overflows", "blockCrit", "blockCritRunning", "blockCritResume", "blockCritDecision"].map((f) => [f, sum(x.table, f)]),
    ),
  };
};

// ---- per-colonist observer totals, holds (F3), offers ----
const observer = runs.map((r) => ({ config: r.id, base: r.base.observer, new: r.next.observer }));
const holds = runs.map((r) => ({
  config: r.id,
  base: r.base.holds,
  new: r.next.holds,
}));
const f3Pass = runs.every((r) =>
  Object.keys(r.next.observer.criticalLeftSlotWhileActive).length === 0 &&
  [r.next.holds.hunger, r.next.holds.rest].every((h: any) => h.overBound === 0 && Object.keys(h.reasons).every((k) => k === "completion" || k === "blockage" || k === "trigger2")),
);
const offers = runs.map((r) => ({ config: r.id, base: r.base.offers, new: r.next.offers }));

// ---- Q4: work ticks per colonist-shift (480 = full work period). Numbers only. ----
const perColonist = (x: any) => {
  const phaseOf = (s: number) => {
    const start = Math.max(1, s * 1440);
    const end = s * 1440 + 479;
    return x.foodOutTick === null || end < x.foodOutTick ? "fed" : start >= x.foodOutTick ? "foodOut" : "transition";
  };
  return Array.from({ length: x.colonists }, (_, c) =>
    Object.fromEntries(["fed", "foodOut"].map((phase) => {
      const rows = x.workTime.perShiftPerColonist.filter((_: unknown, s: number) => phaseOf(s) === phase).map((row: number[][]) => row[c]);
      const mean = (i: number) => (rows.length === 0 ? null : Number((rows.reduce((t: number, v: number[]) => t + v[i], 0) / rows.length).toFixed(1)));
      return [phase, { shifts: rows.length, work: mean(0), critEat: mean(2), critRest: mean(3) }];
    })),
  );
};
const q4 = runs.map((r) => ({
  config: r.id,
  base: { fed: r.base.workTime.fed, foodOut: r.base.workTime.foodOut, perColonist: perColonist(r.base) },
  new: { fed: r.next.workTime.fed, foodOut: r.next.workTime.foodOut, perColonist: perColonist(r.next) },
}));

const allPass = gates.every((g: any) => g.result !== "FAIL") && f3Pass && determinism.every((d) => d.pass) && repeat.every((d) => d.repeatIdentical);
console.log(JSON.stringify({
  summary: { harnessGatesAndF3AndDeterminismPass: allPass, f3: f3Pass ? "PASS" : "FAIL", M8: "BLOCKED (no node_modules; tsc and Vitest not run)" },
  gates, repeat, determinism,
  table52: runs.map((r) => ({ config: r.id, base: table52(r.base), new: table52(r.next) })),
  observer, holds, offers, q4,
}, null, 1));
if (!allPass) process.exit(1);
