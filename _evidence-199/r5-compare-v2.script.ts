// D-199-POST196-BASELINE — compare the point-1 re-measure on f9d11bc (main after #196) with the
// 74965bf baseline (design/critical-need-resume.md §5.4). Reads files only; writes nothing; prints one
// JSON document to stdout; exits 1 on any difference or any unmet criterion.
// Comparisons (canonical JSON, key order ignored):
//   harness  r5-c2-harness-f9d11bc.jsonl vs r3-c2-harness-74965bf.jsonl: every field except wallMs and base.
//   harness  r5-c2-harness-f9d11bc.jsonl vs c2-harness-74965bf.jsonl (R2): every field present in both,
//            except wallMs and base (R3-only fields "harness" and C2.M2_detail are listed, not compared).
//   harness  saveSha256 vs baseline-74965bf.jsonl (Appendix A run, §5.2).
//   determinism r5-determinism-f9d11bc.jsonl vs determinism-74965bf.jsonl: every field except wallMs and base.
// Criteria (§5.4, thresholds unchanged): M1 <= 0.25, M1a <= 1, M2 harness 0, M3 entries without negative
// event 0, M4 harness violations 0, M4b-1 / M4b-2 reported, M5 0, M6 >= 1 summed over the 4 seeds at
// 8 colonists, M7 five checks true, M9 seed 2 at 3 colonists 14 days no throw; offers expired reported.
// Run from wt-design-199/prototype:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-199/r5-compare.script.ts compare
import { readFileSync } from "node:fs";
import { join } from "node:path";

if (process.argv.findIndex((a) => a === "compare") < 0) throw new Error("usage: compare");
const DIR = import.meta.dir;
type J = Record<string, any>;
const load = (f: string): J[] => readFileSync(join(DIR, f), "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(",")}]`
  : v !== null && typeof v === "object" ? `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canon((v as J)[k])}`).join(",")}}`
  : JSON.stringify(v);
const drop = (o: J, keys: string[]): J => { const c = structuredClone(o); for (const k of keys) delete c[k]; return c; };
// field paths that differ (deep), for raw reporting
const diffs = (a: unknown, b: unknown, p = ""): string[] => {
  if (canon(a) === canon(b)) return [];
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const ks = new Set([...Object.keys(a as J), ...Object.keys(b as J)]);
    return [...ks].flatMap((k) => diffs((a as J)[k], (b as J)[k], p ? `${p}.${k}` : k));
  }
  return [p || "(root)"];
};
// keep only keys present in both (deep, objects only)
const common = (a: unknown, b: unknown): [unknown, unknown, string[]] => {
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const A: J = {}, B: J = {}; const only: string[] = [];
    for (const k of new Set([...Object.keys(a as J), ...Object.keys(b as J)])) {
      if (!(k in (a as J)) || !(k in (b as J))) { only.push(k); continue; }
      const [x, y, o] = common((a as J)[k], (b as J)[k]); A[k] = x; B[k] = y; only.push(...o.map((s) => `${k}.${s}`));
    }
    return [A, B, only];
  }
  return [a, b, []];
};
const key = (x: J) => `${x.colonists}c s${x.seed} ${x.days}d`;

const H = load("r5-c2-harness-f9d11bc.jsonl"), H3 = load("r3-c2-harness-74965bf.jsonl"), H2 = load("c2-harness-74965bf.jsonl");
const BL = load("baseline-74965bf.jsonl");
const D = load("r5-determinism-f9d11bc.jsonl"), D0 = load("determinism-74965bf.jsonl");
let bad = 0;
const find = (arr: J[], x: J) => arr.find((y) => y.colonists === x.colonists && y.seed === x.seed && y.days === x.days);

const harness = H.map((x) => {
  const r3 = find(H3, x), r2 = find(H2, x), bl = BL.find((y) => y.colonists === x.colonists && y.seed === x.seed); // v2: baseline-74965bf.jsonl "days" is the per-day array (Appendix A key collision), so match on colonists + seed only
  const d3 = r3 ? diffs(drop(x, ["wallMs", "base"]), drop(r3, ["wallMs", "base"])) : ["missing r3 line"];
  const [a2, b2, only2] = r2 ? common(drop(x, ["wallMs", "base"]), drop(r2, ["wallMs", "base"])) : [null, null, []];
  const d2 = r2 ? diffs(a2, b2) : ["missing r2 line"];
  const shaBaseline = bl ? bl.saveSha256 === x.saveSha256 : null;
  if (d3.length || d2.length || shaBaseline !== true) bad++;
  return { config: key(x), saveSha256: x.saveSha256, equalToR3ExceptWallMsBase: d3.length === 0, diffVsR3: d3,
    equalToR2CommonFields: d2.length === 0, diffVsR2: d2, fieldsNotInBoth_R2: only2, saveSha256EqualsAppendixABaseline: shaBaseline,
    wallMs: [x.wallMs, r3?.wallMs ?? null] };
});
const determinism = D.map((x) => {
  const b = find(D0, x);
  const d = b ? diffs(drop(x, ["wallMs", "base"]), drop(b, ["wallMs", "base"])) : ["missing baseline line"];
  if (d.length) bad++;
  return { config: key(x), equalExceptWallMsBase: d.length === 0, diff: d, finalSaveBytes: x.finalSaveBytes, replay: x.replay, wallMs: [x.wallMs, b?.wallMs ?? null] };
});

const by = (c: number) => H.filter((x) => x.colonists === c).sort((a, b) => [1, 2, 3, 17].indexOf(a.seed) - [1, 2, 3, 17].indexOf(b.seed));
const crit = (c: number) => by(c).map((x) => {
  const dm = D.find((y) => y.colonists === x.colonists && y.seed === x.seed);
  const m7 = !!dm && dm.doubleRunIdentical && dm.saveRoundTripStable && dm.replay?.kind === "match" && dm.rosterOrderIndependent && dm.saveLoadContinuationIdentical;
  return { seed: x.seed, M1: x.C2.M1_days3to14, M1ok: x.C2.M1_days3to14 <= 0.25, M1a: x.C2.M1a_maxDay, M1aok: x.C2.M1a_maxDay <= 1,
    M2_harness: x.C2.M2_harness_sameP_within_W, M3_entries: x.C2.M3_hostileEntries, M3_withoutNegEvent: x.C2.M3_entriesWithoutNegEvent,
    M4_qualifyingTicks: x.C2.M4_harness_pairDirTicksPastWindowNoNegEvent, M4_violations: x.C2.M4_harness_violations,
    M4b_firstOnPair: x.C2.M4b_firstOnPair, M4b1: x.C2.M4b1, M4b2: x.C2.M4b2, M5: x.C2.M5_pairsAtMinus100, M6_confrontations: x.C2.M6_confrontations,
    M7_fiveChecks: m7, M9_noThrow14d: x.C2.M9_ran14DaysWithoutThrow && x.crashed === null && x.finalTick === 20160,
    offers: x.offers };
});
const c3 = crit(3), c8 = crit(8);
const all = [...c3, ...c8];
const M6sum8 = c8.reduce((s, x) => s + x.M6_confrontations, 0);
const status = {
  M1: all.every((x) => x.M1ok), M1a: all.every((x) => x.M1aok), M2_harness: all.every((x) => x.M2_harness === 0),
  M3: all.every((x) => x.M3_withoutNegEvent === 0), M4_harness_violations0: all.every((x) => x.M4_violations === 0),
  M4b1_reported: all.map((x) => x.M4b1), M4b2_reported: all.map((x) => x.M4b2), M5: all.every((x) => x.M5 === 0),
  M6: M6sum8 >= 1, M6_sum8: M6sum8, M7: all.every((x) => x.M7_fiveChecks), M9: c3.find((x) => x.seed === 2)?.M9_noThrow14d === true,
  offersExpired: all.map((x) => x.offers.expired), offersExpiredBehindSuspension: all.map((x) => x.offers.expiredInitiatorSuspendedSameOffer),
};
for (const k of ["M1", "M1a", "M2_harness", "M3", "M4_harness_violations0", "M5", "M6", "M7", "M9"] as const) if (status[k] !== true) bad++;

const tests = Object.fromEntries(["r5-bun-test-170-f9d11bc.txt", "r5-bun-test-c2-targeted-f9d11bc.txt", "r5-bun-test-full-f9d11bc.txt"].map((f) => {
  const t = readFileSync(join(DIR, f), "utf8");
  const n = (re: RegExp) => Number(t.match(re)?.[1] ?? NaN);
  return [f, { pass: n(/(\d+) pass/), skip: n(/(\d+) skip/), fail: n(/(\d+) fail/), filteredOut: n(/(\d+) filtered out/) }];
}));
const fx = load("r5-classifier-fixtures-synthetic.jsonl").at(-1)!;

console.log(JSON.stringify({
  check: "D-199-POST196-BASELINE point 1: f9d11bc vs 74965bf", bun: Bun.version,
  harnessLines: H.length, determinismLines: D.length, harness, determinism,
  criteria: { colonists3: c3, colonists8: c8, status }, tests, syntheticFixturesSummary: fx,
  differencesOrUnmet: bad,
}, null, 1));
if (bad > 0) process.exit(1);
