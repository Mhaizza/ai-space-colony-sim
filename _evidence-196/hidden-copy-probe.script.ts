// #196 R3 hidden-copy probe (design evidence only; changes no file under prototype/ and writes no file).
// Run from prototype/ as:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-196/hidden-copy-probe.script.ts probe <colonists> <days> <seed> <round>
// Prints one JSON line to stdout.
//
// What it shows (N1): three versions of the PROPOSED run-owned append (scan-fixtures/logs.owned-*.fixture.ts) are fed the
// real per-step events of the real tick() at 74965bf, each with its own run-owned arrays:
//   clean        push only (F3-b' as proposed)
//   hiddenSlice  plus a discarded eventLog.slice() every step
//   hiddenLoop   plus a discarded index-loop copy every step
// Per step it applies:
//   m1  identity/length: the owned array is the same object as before the step and grew by exactly the step's records.
//       Both hidden versions PASS m1, which is the point: identity alone does not see a discarded copy.
//   m4  runtime copy counter: copy-like Array/Object built-ins are wrapped in memory (never in src) and, only while a
//       fixture call is armed, count the elements of arrays with length >= THRESHOLD that they read. It is self-
//       calibrated below. A hand-written index loop calls no built-in, so m4 does NOT see hiddenLoop.
//   F1  timing of the fixture call only (performance.now around it), per day; R = mean(last two days) / mean(days 2-3),
//       day 1 excluded, same rule as design §5. The tick() itself is not timed (at base it still copies via concat).
// At the end every owned array is compared record by record with the real state's logs (seq, tick, event ===).
import { tick } from "../prototype/src/simulation/tick.ts";
import { createColonyState } from "../prototype/src/testing/colonyFixture.ts";
import { BASE_TICKS_PER_STEP, TICKS_PER_DAY } from "../prototype/src/config/constants.ts";
import * as clean from "./scan-fixtures/logs.owned-clean.fixture.ts";
import * as hiddenSlice from "./scan-fixtures/logs.owned-hidden-slice.fixture.ts";
import * as hiddenLoop from "./scan-fixtures/logs.owned-hidden-loop.fixture.ts";

const BASE = "74965bf52500613fb3e772b355b9851e0d3eae1f";
const THRESHOLD = 1000;
const argv = process.argv;
const mi = argv.findIndex((a) => a === "probe");
if (mi < 0) throw new Error("mode must be probe");
const [colonists, days, seed, round] = argv.slice(mi + 1, mi + 5).map(Number);

// ---- m4: in-memory wrappers, armed only around a fixture call --------------------------------------------------
let armed = false;
const seen: Record<string, number> = {};
const note = (op: string, n: unknown) => { if (armed && typeof n === "number" && n >= THRESHOLD) seen[op] = (seen[op] ?? 0) + n; };
const AP = Array.prototype as unknown as Record<string | symbol, (...a: unknown[]) => unknown>;
for (const op of ["slice", "concat", "map", "filter", "flatMap", "flat", "toSpliced", "toSorted", "toReversed", "with",
  "reduce", "reduceRight", "forEach", "splice", "every", "some", "join", "indexOf", "includes"]) {
  const orig = AP[op];
  if (typeof orig !== "function") continue;
  AP[op] = function (this: unknown[], ...a: unknown[]) {
    if (armed) {
      note(op, this?.length);
      if (op === "concat") for (const x of a) if (Array.isArray(x)) note(op, x.length);
    }
    return Reflect.apply(orig, this, a);
  };
}
{
  const origIter = AP[Symbol.iterator];
  AP[Symbol.iterator] = function (this: unknown[]) { if (armed) note("Symbol.iterator", this?.length); return Reflect.apply(origIter, this, []); };
  const origFrom = Array.from;
  (Array as unknown as { from: unknown }).from = function (src: unknown, ...rest: unknown[]) {
    if (armed && src && typeof (src as { length?: unknown }).length === "number") note("Array.from", (src as unknown[]).length);
    return Reflect.apply(origFrom, Array, [src, ...rest]);
  };
  const origAssign = Object.assign;
  Object.assign = function (t: object, ...s: unknown[]) { if (armed) for (const x of s) if (Array.isArray(x)) note("Object.assign", x.length); return Reflect.apply(origAssign, Object, [t, ...s]); } as typeof Object.assign;
  const origClone = globalThis.structuredClone;
  globalThis.structuredClone = function (v: unknown, o?: unknown) { if (armed && Array.isArray(v)) note("structuredClone", v.length); return Reflect.apply(origClone, globalThis, [v, o]); } as typeof structuredClone;
}

// Self-calibration: each copy form on a 5,000-element array, armed. "seen" = elements m4 counted.
const calib: Record<string, number> = {};
{
  const a = Array.from({ length: 5000 }, (_, i) => i);
  const forms: Record<string, () => unknown> = {
    slice: () => a.slice(), concat: () => a.concat([]), map: () => a.map((x) => x), filter: () => a.filter(() => true),
    spread: () => [...a], forOf: () => { let s = 0; for (const x of a) s += x; return s; }, ArrayFrom: () => Array.from(a),
    ObjectAssign: () => Object.assign([], a), structuredClone: () => structuredClone(a), toSorted: () => a.toSorted(),
    toReversed: () => a.toReversed(), toSpliced: () => a.toSpliced(0, 0), with: () => a.with(0, 0), reduce: () => a.reduce((s, x) => s + x, 0),
    forEach: () => a.forEach(() => {}), prototypeSliceCall: () => Array.prototype.slice.call(a),
    indexLoop: () => { const b = new Array(a.length); for (let i = 0; i < a.length; i++) b[i] = a[i]; return b; },
  };
  for (const [k, f] of Object.entries(forms)) {
    for (const key of Object.keys(seen)) delete seen[key];
    armed = true; f(); armed = false;
    calib[k] = Object.values(seen).reduce((s, x) => s + x, 0);
  }
  for (const key of Object.keys(seen)) delete seen[key];
}

// ---- drive the real tick() and the three fixtures ------------------------------------------------------------
type Rec = { seq: number; tick: number; event: unknown; outcome?: unknown };
type Variant = { name: string; fn: (e: Rec[], d: Rec[], t: number, ev: readonly unknown[]) => void; e: Rec[]; d: Rec[] };
const variants: Variant[] = [
  { name: "clean", fn: clean.appendTickRecordsOwned as Variant["fn"], e: [], d: [] },
  { name: "hiddenSlice", fn: hiddenSlice.appendTickRecordsOwned as Variant["fn"], e: [], d: [] },
  { name: "hiddenLoop", fn: hiddenLoop.appendTickRecordsOwned as Variant["fn"], e: [], d: [] },
];
let state = createColonyState(seed, colonists);
// B-run step 1 (F3-a): the owned arrays start as copies of the initial logs (empty for a fresh colony).
for (const v of variants) { v.e = state.eventLog.slice() as Rec[]; v.d = state.decisionLog.slice() as Rec[]; }
const ident = variants.map((v) => ({ e: v.e, d: v.d }));
const perDay: Record<string, unknown>[] = [];
const m1Fail: Record<string, number> = { clean: 0, hiddenSlice: 0, hiddenLoop: 0 };
for (let day = 1; day <= days; day++) {
  const ms: Record<string, number> = { clean: 0, hiddenSlice: 0, hiddenLoop: 0 };
  const m4: Record<string, Record<string, number>> = { clean: {}, hiddenSlice: {}, hiddenLoop: {} };
  let events = 0;
  for (let i = 0; i < TICKS_PER_DAY / BASE_TICKS_PER_STEP; i++) {
    const prevLen = state.eventLog.length;
    const r = tick(state, BASE_TICKS_PER_STEP);
    state = r.state;
    events += r.events.length;
    const tk = r.events.length > 0 ? state.eventLog[prevLen].tick : state.clock.tick;
    const nDec = r.events.filter((x) => (x as { kind: string }).kind === "decision").length;
    for (let k = 0; k < variants.length; k++) {
      const v = variants[k];
      const le = v.e.length, ld = v.d.length;
      for (const key of Object.keys(seen)) delete seen[key];
      armed = true;
      const t0 = performance.now();
      v.fn(v.e, v.d, tk, r.events);
      const t1 = performance.now();
      armed = false;
      ms[v.name] += t1 - t0;
      for (const [op, n] of Object.entries(seen)) m4[v.name][op] = (m4[v.name][op] ?? 0) + n;
      // m1 identity/length
      if (v.e !== ident[k].e || v.d !== ident[k].d || v.e.length !== le + r.events.length || v.d.length !== ld + nDec) m1Fail[v.name]++;
    }
  }
  perDay.push({ day, eventLog: state.eventLog.length, decisionLog: state.decisionLog.length, events,
    ms: Object.fromEntries(Object.entries(ms).map(([k, x]) => [k, Math.round(x * 1000) / 1000])),
    m4Elements: Object.fromEntries(Object.entries(m4).map(([k, o]) => [k, Object.values(o).reduce((s, x) => s + x, 0)])),
    m4ByOp: m4 });
}
// Record-by-record equality with the real logs (outside timing, unarmed).
const equal: Record<string, boolean> = {};
for (const v of variants) {
  let ok = v.e.length === state.eventLog.length && v.d.length === state.decisionLog.length;
  for (let i = 0; ok && i < v.e.length; i++) { const a = v.e[i], b = state.eventLog[i]; ok = a.seq === b.seq && a.tick === b.tick && a.event === b.event; }
  for (let i = 0; ok && i < v.d.length; i++) { const a = v.d[i], b = state.decisionLog[i]; ok = a.seq === b.seq && a.tick === b.tick && a.outcome === b.outcome; }
  equal[v.name] = ok;
}
const R: Record<string, number> = {};
const maxMinDays2: Record<string, number> = {};
for (const v of variants) {
  const x = perDay.map((p) => (p.ms as Record<string, number>)[v.name]);
  const mean = (a: number[]) => a.reduce((s, y) => s + y, 0) / a.length;
  R[v.name] = Math.round((mean(x.slice(-2)) / mean(x.slice(1, 3))) * 1000) / 1000;
  const d2 = x.slice(1);
  maxMinDays2[v.name] = Math.round((Math.max(...d2) / Math.min(...d2)) * 1000) / 1000;
}
console.log(JSON.stringify({ base: BASE, runtime: "bun " + Bun.version, probe: "hidden-copy m1/m4/F1", colonists, days, seed, round,
  threshold: THRESHOLD, calibration: calib, m1Fail, equalToRealLogs: equal, R, maxMinDays2, perDay }));
