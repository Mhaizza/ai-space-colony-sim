// D-199-R4 (review R3-D) — SYNTHETIC fixtures for the Gate C2 classifier (c2-classifier.ts, unchanged).
// = the 31 cases of c2-classifier-fixtures.script.ts (D-199-R3), copied verbatim, plus 4 new cases.
// Every case is hand-built event/pair data, NOT a simulation run. Constants are the real tuning
// values (read-only import); no tuning, seed or prototype file is changed.
// The script records its own start/end time and writes two NEW files next to itself, refusing to
// overwrite either (flag "wx"):
//   r4-classifier-fixtures-synthetic.jsonl  one JSON line per case + a summary line
//   run-log-r4.txt                          command, start/end, result
// It also checks that the 31 old cases print byte-identical lines to r3-classifier-fixtures-synthetic.jsonl
// (read only). Exits 1 if any case fails or any old line differs.
// Run from wt-design-199/prototype (PowerShell):
//   $env:BUN_RUNTIME_TRANSPILER_CACHE_PATH='0'; bun ../_evidence-199/c2-classifier-fixtures-r4.script.ts fixtures
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFLICT_TUNING, RELATIONSHIP_TUNING } from "../prototype/src/config/tuning.ts";
import { createClassifier, type ClassifierEvent, type ClassifierPair } from "./c2-classifier.ts";

if (process.argv.findIndex((a) => a === "fixtures") < 0) throw new Error("usage: fixtures");

const ictNow = () => new Date().toLocaleString("sv-SE", { timeZone: "Asia/Bangkok" });
const startedUtc = new Date().toISOString();
const startedIct = ictNow();

const DIR = import.meta.dir;
const OUT = join(DIR, "r4-classifier-fixtures-synthetic.jsonl");
const LOG = join(DIR, "run-log-r4.txt");
const R3 = join(DIR, "r3-classifier-fixtures-synthetic.jsonl");
for (const f of [OUT, LOG]) if (existsSync(f)) throw new Error(`refusing to overwrite ${f}`);

const W = CONFLICT_TUNING.confrontationRefractoryTicks;
const M4_WINDOW = RELATIONSHIP_TUNING.coolOffDelayTicks + 60 / RELATIONSHIP_TUNING.coolOffPerTick;
const C = { W, M4_WINDOW, HOSTILE: -40, EPS: 1e-9 };

const conf = (a: string, b: string): ClassifierEvent => ({ kind: "confrontationOccurred", colonistAId: a, colonistBId: b });
const offer = (id: number, i: string, r: string): ClassifierEvent => ({ kind: "socialOfferCreated", offerId: id, initiatorId: i, responderId: r });
const declined = (id: number, reason: string): ClassifierEvent => ({ kind: "socialOfferResolved", offerId: id, status: "declined", reason });
const resolved = (id: number, status: "expired" | "cancelled", reason: string): ClassifierEvent => ({ kind: "socialOfferResolved", offerId: id, status, reason });
const rec = (a: string, b: string, x: number, y: number, anchor: number | null = null): ClassifierPair =>
  ({ pair: [a, b], minTowardMaxAffinity: x, maxTowardMinAffinity: y, anchor });

type Step = [t: number, events: ClassifierEvent[], recs: ClassifierPair[]];
interface Case { id: string; kind: "positive" | "negative" | "boundary"; metric: string; note: string; steps: Step[]; expect: Record<string, number> }

const A = 50; // M4 anchor used by the M4 cases
const oldCases: Case[] = [
  // ---- M2: repeat Confrontation on the same pair within the refractory window W ----
  { id: "M2-pos-W-1", kind: "positive", metric: "M2", note: "second Confrontation at prev + W - 1", steps: [[100, [conf("a", "b")], []], [100 + W - 1, [conf("a", "b")], []]], expect: { M2_sameP_within_W: 1, firstOnPair: 1 } },
  { id: "M2-pos-reversed-ids", kind: "positive", metric: "M2", note: "B,A then A,B is the same pair key", steps: [[100, [conf("b", "a")], []], [101, [conf("a", "b")], []]], expect: { M2_sameP_within_W: 1, firstOnPair: 1 } },
  { id: "M2-bnd-W", kind: "boundary", metric: "M2", note: "second Confrontation at prev + W is outside the window", steps: [[100, [conf("a", "b")], []], [100 + W, [conf("a", "b")], []]], expect: { M2_sameP_within_W: 0, M4b1: 1 } },
  { id: "M2-neg-first", kind: "negative", metric: "M2", note: "the first Confrontation on a pair is neither M2 nor M4b", steps: [[100, [conf("a", "b")], []]], expect: { M2_sameP_within_W: 0, firstOnPair: 1, M4b1: 0, M4b2: 0 } },
  { id: "M2-neg-other-pair", kind: "negative", metric: "M2", note: "a|b then a|c within W is two first Confrontations", steps: [[100, [conf("a", "b")], []], [101, [conf("a", "c")], []]], expect: { M2_sameP_within_W: 0, firstOnPair: 2 } },

  // ---- M4b-1 / M4b-2: repeat Confrontation without / with recovery (both directions >= -40) between ----
  { id: "M4b2-pos-recovered-between", kind: "positive", metric: "M4b-2", note: "both dirs >= -40 at an end-of-tick scan between the two Confrontations",
    steps: [[10, [conf("a", "b")], [rec("a", "b", -50, -50)]], [20, [], [rec("a", "b", -30, -30)]], [30, [conf("a", "b")], [rec("a", "b", -50, -50)]]], expect: { M4b2: 1, M4b1: 0 } },
  { id: "M4b2-bnd-recovered-end-of-prev-conf-tick", kind: "boundary", metric: "M4b-2", note: "the scan at the end of the previous Confrontation's own tick counts as recovery",
    steps: [[10, [conf("a", "b")], [rec("a", "b", 0, 0)]], [20, [conf("a", "b")], [rec("a", "b", -50, -50)]]], expect: { M4b2: 1, M4b1: 0 } },
  { id: "M4b2-bnd-exactly-minus40", kind: "boundary", metric: "M4b-2", note: "-40 is not hostile, so [-40,-40] counts as recovery",
    steps: [[10, [conf("a", "b")], [rec("a", "b", -50, -50)]], [20, [], [rec("a", "b", -40, -40)]], [30, [conf("a", "b")], []]], expect: { M4b2: 1, M4b1: 0 } },
  { id: "M4b1-pos-no-recovery", kind: "positive", metric: "M4b-1", note: "pair stays hostile between the Confrontations",
    steps: [[10, [conf("a", "b")], [rec("a", "b", -50, -50)]], [20, [], [rec("a", "b", -50, -45)]], [30, [conf("a", "b")], [rec("a", "b", -60, -50)]]], expect: { M4b1: 1, M4b2: 0 } },
  { id: "M4b1-bnd-recovery-only-at-current-conf-tick", kind: "boundary", metric: "M4b-1", note: "recovery seen only in the scan of the current Confrontation's tick is after the event, so M4b-1",
    steps: [[10, [conf("a", "b")], [rec("a", "b", -50, -50)]], [20, [conf("a", "b")], [rec("a", "b", 0, 0)]]], expect: { M4b1: 1, M4b2: 0 } },
  { id: "M4b1-bnd-one-direction-recovered", kind: "boundary", metric: "M4b-1", note: "only one direction >= -40 is not recovery",
    steps: [[10, [conf("a", "b")], [rec("a", "b", -50, -50)]], [20, [], [rec("a", "b", -30, -50)]], [30, [conf("a", "b")], []]], expect: { M4b1: 1, M4b2: 0 } },
  { id: "M4b1-bnd-minus40-minus-tiny", kind: "boundary", metric: "M4b-1", note: "-40 - 1e-12 is hostile (strict <), so no recovery",
    steps: [[10, [conf("a", "b")], [rec("a", "b", -50, -50)]], [20, [], [rec("a", "b", -40 - 1e-12, -40)]], [30, [conf("a", "b")], []]], expect: { M4b1: 1, M4b2: 0 } },
  { id: "M4b1-pos-declines-counted", kind: "positive", metric: "M4b-1", note: "friction declines between Confrontations are counted in declinesSincePrev; responderNotInRoster is not",
    steps: [[10, [conf("a", "b")], [rec("a", "b", -50, -50)]], [11, [offer(1, "a", "b"), offer(2, "b", "a"), offer(3, "a", "b")], []],
      [12, [declined(1, "relationshipGate"), declined(2, "acceptanceDraw"), declined(3, "responderNotInRoster")], []], [30, [conf("a", "b")], []]],
    expect: { M4b1: 1, M4b2: 0, "M4b1_detail[0].declinesSincePrev": 2 } },
  { id: "M4b-neg-recovery-reset-by-conf", kind: "negative", metric: "M4b-2", note: "recovery before the previous Confrontation does not carry past it",
    steps: [[5, [], [rec("a", "b", 0, 0)]], [10, [conf("a", "b")], [rec("a", "b", -50, -50)]], [20, [conf("a", "b")], [rec("a", "b", -50, -50)]]], expect: { M4b2: 0, M4b1: 1 } },

  // ---- M3: a direction enters hostile with no negative event since it was last >= -40 ----
  { id: "M3-pos-no-neg", kind: "positive", metric: "M3", note: "entry with no negative event in (lastAboveTick, t]",
    steps: [[5, [], [rec("a", "b", 0, 0)]], [6, [], [rec("a", "b", -50, 0)]]], expect: { M3_hostileEntries: 1, M3_entriesWithoutNegEvent: 1 } },
  { id: "M3-neg-conf-same-tick", kind: "negative", metric: "M3", note: "a Confrontation at the entry tick explains the entry",
    steps: [[5, [], [rec("a", "b", 0, 0)]], [6, [conf("a", "b")], [rec("a", "b", -50, 0)]]], expect: { M3_hostileEntries: 1, M3_entriesWithoutNegEvent: 0 } },
  { id: "M3-neg-friction-decline", kind: "negative", metric: "M3", note: "a friction decline in (lastAboveTick, t] explains the entry",
    steps: [[5, [offer(9, "b", "a")], [rec("a", "b", 0, 0)]], [6, [declined(9, "relationshipGate")], [rec("a", "b", 0, -50)]]], expect: { M3_hostileEntries: 1, M3_entriesWithoutNegEvent: 0 } },
  { id: "M3-bnd-neg-at-lastAboveTick", kind: "boundary", metric: "M3", note: "a negative event exactly at lastAboveTick is outside (lastAboveTick, t]",
    steps: [[5, [conf("a", "b")], [rec("a", "b", 0, 0)]], [6, [], [rec("a", "b", -50, 0)]]], expect: { M3_hostileEntries: 1, M3_entriesWithoutNegEvent: 1 } },
  { id: "M3-bnd-roster-decline-not-negative", kind: "boundary", metric: "M3", note: "a responderNotInRoster decline is not a negative event",
    steps: [[5, [offer(9, "a", "b")], [rec("a", "b", 0, 0)]], [6, [declined(9, "responderNotInRoster")], [rec("a", "b", -50, 0)]]], expect: { M3_hostileEntries: 1, M3_entriesWithoutNegEvent: 1 } },
  { id: "M3-bnd-new-pair-already-hostile", kind: "boundary", metric: "M3", note: "a pair first seen below -40 counts as an entry (previous affinity treated as 0)",
    steps: [[1, [], [rec("a", "b", -50, 0)]]], expect: { M3_hostileEntries: 1, M3_entriesWithoutNegEvent: 1 } },
  { id: "M3-bnd-exactly-minus40", kind: "boundary", metric: "M3", note: "reaching exactly -40 is not an entry",
    steps: [[5, [], [rec("a", "b", 0, 0)]], [6, [], [rec("a", "b", -40, -40)]]], expect: { M3_hostileEntries: 0 } },
  { id: "M3-neg-stays-hostile", kind: "negative", metric: "M3", note: "staying below -40 is one entry, not one per tick",
    steps: [[5, [], [rec("a", "b", 0, 0)]], [6, [], [rec("a", "b", -50, 0)]], [7, [], [rec("a", "b", -55, 0)]], [8, [], [rec("a", "b", -60, 0)]]], expect: { M3_hostileEntries: 1 } },

  // ---- M4: still hostile after the full cool-off window with no negative event since the anchor ----
  { id: "M4-bnd-window-minus-1", kind: "boundary", metric: "M4", note: "t - anchor = M4_WINDOW - 1 is not examined",
    steps: [[A + M4_WINDOW - 1, [], [rec("a", "b", -50, 0, A)]]], expect: { M4_pairDirTicksPastWindowNoNegEvent: 0, M4_violations: 0 } },
  { id: "M4-pos-window", kind: "positive", metric: "M4", note: "t - anchor = M4_WINDOW, affinity -50: examined and a violation",
    steps: [[A + M4_WINDOW, [], [rec("a", "b", -50, 0, A)]]], expect: { M4_pairDirTicksPastWindowNoNegEvent: 1, M4_violations: 1 } },
  { id: "M4-pos-both-dirs", kind: "positive", metric: "M4", note: "both directions hostile are examined separately",
    steps: [[A + M4_WINDOW, [], [rec("a", "b", -50, -45, A)]]], expect: { M4_pairDirTicksPastWindowNoNegEvent: 2, M4_violations: 2 } },
  { id: "M4-bnd-within-eps", kind: "boundary", metric: "M4", note: "-40 - 1e-10 is hostile (examined) but within EPS (not a violation)",
    steps: [[A + M4_WINDOW, [], [rec("a", "b", -40 - 1e-10, 0, A)]]], expect: { M4_pairDirTicksPastWindowNoNegEvent: 1, M4_violations: 0 } },
  { id: "M4-bnd-beyond-eps", kind: "boundary", metric: "M4", note: "-40 - 1e-8 is a violation",
    steps: [[A + M4_WINDOW, [], [rec("a", "b", -40 - 1e-8, 0, A)]]], expect: { M4_pairDirTicksPastWindowNoNegEvent: 1, M4_violations: 1 } },
  { id: "M4-neg-exactly-minus40", kind: "negative", metric: "M4", note: "-40 is not hostile, not examined",
    steps: [[A + M4_WINDOW, [], [rec("a", "b", -40, 0, A)]]], expect: { M4_pairDirTicksPastWindowNoNegEvent: 0, M4_violations: 0 } },
  { id: "M4-neg-event-after-anchor", kind: "negative", metric: "M4", note: "a Confrontation in (anchor, t] stops the examination",
    steps: [[A + 10, [conf("a", "b")], [rec("a", "b", -50, 0, A)]], [A + M4_WINDOW, [], [rec("a", "b", -50, 0, A)]]], expect: { M4_pairDirTicksPastWindowNoNegEvent: 0, M4_violations: 0 } },
  { id: "M4-bnd-event-at-anchor", kind: "boundary", metric: "M4", note: "a Confrontation exactly at the anchor tick is outside (anchor, t]",
    steps: [[A, [conf("a", "b")], [rec("a", "b", -50, 0, A)]], [A + M4_WINDOW, [], [rec("a", "b", -50, 0, A)]]], expect: { M4_pairDirTicksPastWindowNoNegEvent: 1, M4_violations: 1 } },
  { id: "M4-neg-null-anchor", kind: "negative", metric: "M4", note: "a record with no anchor is skipped",
    steps: [[A + M4_WINDOW, [], [rec("a", "b", -50, 0, null)]]], expect: { M4_pairDirTicksPastWindowNoNegEvent: 0, M4_violations: 0 } },
];

// ---- D-199-R4 new cases (review R3-D); reasons are the real ones from prototype/src/simulation/tick.ts ----
const newCases: Case[] = [
  // (1) a FRICTION DECLINE (not a Confrontation) in (anchor, t] stops the M4 examination
  { id: "R4-M4-neg-friction-decline-after-anchor", kind: "negative", metric: "M4", note: "a friction decline (relationshipGate) in (anchor, t] stops the M4 examination, like a Confrontation does",
    steps: [[A + 10, [offer(1, "a", "b")], [rec("a", "b", -50, 0, A)]], [A + 11, [declined(1, "relationshipGate")], [rec("a", "b", -50, 0, A)]],
      [A + M4_WINDOW, [], [rec("a", "b", -50, 0, A)]]],
    expect: { M4_pairDirTicksPastWindowNoNegEvent: 0, M4_violations: 0 } },
  // (2) responderNotInterruptible (tick.ts:1114,1124 declineWithFriction) is a friction decline: negative event for M3 and counted for M4b-1
  { id: "R4-M3-M4b1-responderNotInterruptible-is-friction", kind: "negative", metric: "M3+M4b-1", note: "a responderNotInterruptible decline explains an M3 entry and is counted in declinesSincePrev",
    steps: [[5, [offer(9, "a", "b")], [rec("a", "b", 0, 0)]], [6, [declined(9, "responderNotInterruptible")], [rec("a", "b", -50, 0)]],
      [7, [conf("a", "b")], [rec("a", "b", -50, 0)]], [8, [offer(10, "b", "a")], []], [9, [declined(10, "responderNotInterruptible")], []], [10, [conf("a", "b")], []]],
    expect: { M3_hostileEntries: 1, M3_entriesWithoutNegEvent: 0, M4b1: 1, M4b2: 0, "M4b1_detail[0].declinesSincePrev": 1 } },
  // (3) expired (tick.ts:1071 "timeout") and cancelled (tick.ts:1081 "initiatorUnavailable") are not negative events
  { id: "R4-M3-M4-bnd-expired-cancelled-not-negative", kind: "boundary", metric: "M3+M4", note: "expired and cancelled offers neither explain an M3 entry nor stop the M4 examination",
    steps: [[5, [offer(1, "a", "b"), offer(2, "b", "a")], [rec("a", "b", 0, 0)]],
      [6, [resolved(1, "expired", "timeout"), resolved(2, "cancelled", "initiatorUnavailable")], [rec("a", "b", -50, -50)]],
      [6 + M4_WINDOW, [], [rec("a", "b", -50, -50, 6)]]],
    expect: { M3_hostileEntries: 2, M3_entriesWithoutNegEvent: 2, M4_pairDirTicksPastWindowNoNegEvent: 2, M4_violations: 2 } },
  // (4) one repeat Confrontation that is both M2 (within W) and M4b-2 (recovered in between)
  { id: "R4-M2-M4b2-pos-same-event", kind: "positive", metric: "M2+M4b-2", note: "a repeat Confrontation within W after recovery is counted as M2 and as M4b-2 (the two are not exclusive)",
    steps: [[10, [conf("a", "b")], [rec("a", "b", -50, -50)]], [20, [], [rec("a", "b", -30, -30)]], [30, [conf("a", "b")], []]],
    expect: { confrontations: 2, firstOnPair: 1, M2_sameP_within_W: 1, M4b2: 1, M4b1: 0, "M2_detail[0].tick": 30, "M4b2_detail[0].tick": 30 } },
];

const pick = (o: Record<string, unknown>, path: string): unknown => {
  const m = path.match(/^(\w+)\[(\d+)\]\.(\w+)$/);
  if (!m) return o[path];
  const arr = o[m[1]] as Record<string, unknown>[] | undefined;
  return arr?.[Number(m[2])]?.[m[3]];
};

const runCase = (c: Case): { line: string; ok: boolean } => {
  const cls = createClassifier(C);
  for (const [t, ev, recs] of c.steps) cls.step(t, ev, recs);
  const res = cls.result() as unknown as Record<string, unknown>;
  const actual: Record<string, unknown> = {};
  let ok = true;
  for (const [k, v] of Object.entries(c.expect)) { actual[k] = pick(res, k); if (actual[k] !== v) ok = false; }
  return { ok, line: JSON.stringify({ data: "synthetic", id: c.id, kind: c.kind, metric: c.metric, pass: ok, expect: c.expect, actual, note: c.note }) };
};

const r3Lines = readFileSync(R3, "utf8").split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l !== "");
const lines: string[] = [];
let failedOld = 0, failedNew = 0, oldLineDiffs = 0;
oldCases.forEach((c, i) => {
  const r = runCase(c);
  if (!r.ok) failedOld++;
  if (r.line !== r3Lines[i]) oldLineDiffs++;
  lines.push(r.line);
});
for (const c of newCases) { const r = runCase(c); if (!r.ok) failedNew++; lines.push(r.line); }

const all = [...oldCases, ...newCases];
const byKind = (cs: Case[]) => Object.fromEntries(["positive", "negative", "boundary"].map((k) => [k, cs.filter((c) => c.kind === k).length]));
const endedUtc = new Date().toISOString();
const endedIct = ictNow();
const summary = { data: "synthetic", summary: true, constants: C, cases: all.length, passed: all.length - failedOld - failedNew, failed: failedOld + failedNew,
  old: { cases: oldCases.length, passed: oldCases.length - failedOld, linesIdenticalToR3: oldCases.length - oldLineDiffs, r3CaseLines: r3Lines.length - 1 },
  new: { cases: newCases.length, passed: newCases.length - failedNew, ids: newCases.map((c) => c.id) },
  byKind: byKind(all), byKindOld: byKind(oldCases), byKindNew: byKind(newCases),
  startedUtc, endedUtc, startedIct, endedIct, bun: Bun.version };
lines.push(JSON.stringify(summary));
for (const l of lines) console.log(l);

writeFileSync(OUT, lines.join("\n") + "\n", { flag: "wx" });
const log = [
  "D-199-R4 run log (written by c2-classifier-fixtures-r4.script.ts itself; times from the script's own clock).",
  "Worktree wt-design-199, HEAD 4028a401aa896d4b8f68ce9973150945c8dfc53b (prototype/ = 74965bf, not modified). bun " + Bun.version + ", PowerShell, foreground.",
  "",
  `${startedIct} -> ${endedIct} ICT  (UTC ${startedUtc} -> ${endedUtc})`,
  "  cwd wt-design-199/prototype:  $env:BUN_RUNTIME_TRANSPILER_CACHE_PATH='0'; bun ../_evidence-199/c2-classifier-fixtures-r4.script.ts fixtures",
  `  SYNTHETIC; ${all.length} cases, ${summary.passed} pass, ${summary.failed} fail (positive ${summary.byKind.positive}, negative ${summary.byKind.negative}, boundary ${summary.byKind.boundary}).`,
  `  old ${oldCases.length} cases: ${summary.old.passed} pass; lines byte-identical to r3-classifier-fixtures-synthetic.jsonl: ${summary.old.linesIdenticalToR3}/${oldCases.length}.`,
  `  new ${newCases.length} cases: ${summary.new.passed} pass (${summary.new.ids.join(", ")}).`,
  `  output: r4-classifier-fixtures-synthetic.jsonl (${lines.length} lines). c2-classifier.ts not changed.`,
  "",
].join("\n");
writeFileSync(LOG, log, { flag: "wx" });
if (failedOld + failedNew > 0 || oldLineDiffs > 0) process.exit(1);
