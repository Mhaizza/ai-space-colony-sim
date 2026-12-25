// #196 R4 day-level hidden-copy probe (design evidence only; changes no file under prototype/ and writes no file).
// Run from prototype/ as:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-196/hidden-copy-day-probe.script.ts dayprobe <colonists> <days> <seed> <round>
// Prints one JSON line to stdout.
//
// Why (R3-2): the R3 probe (hidden-copy-probe.script.ts) timed ONLY the fixture append call, so its R = 5.3-6.2 is an
// append-only ratio, not the F1 whole-day ratio of design §5. This probe times the whole step as well:
//   tickMs      the real tick() at 74965bf, summed per day (performance.now around each call).
//   baseCopyMs  the part of tickMs spent in the base copy-on-append: Array.prototype.concat calls whose `this` is the
//               pre-step state.eventLog or state.decisionLog (logs.ts:121-122). Found by an in-memory wrapper on
//               Array.prototype.concat (never in src); the wrapper times only those calls.
//   appendMs[v] the fixture append call of variant v (clean / hiddenSlice / hiddenLoop, the R3 fixtures, unchanged).
// Per day and variant it reports two whole-day series:
//   dayRaw[v] = tickMs + appendMs[v]               base tick still copies the log once per step (dilutes the ratio)
//   dayEst[v] = tickMs - baseCopyMs + appendMs[v]  ESTIMATE of a B-run day (run-owned append, no base copy)
// and R = mean(last two days) / mean(days 2-3), day 1 excluded, as design §5, for appendMs, dayRaw, dayEst and for
// tickMs - baseCopyMs (the estimated day without any append).
// Limits: dayEst is an estimate from a subtraction, not a B-run (no B-run code exists; not approved). GC caused by the
// base concat may land outside the timed concat and stay in tickMs. The concat wrapper adds a small cost to every concat
// in tick(). Only the arrays of three variants are kept alive at once, which adds memory a real B-run would not have.
import { tick } from "../prototype/src/simulation/tick.ts";
import { createColonyState } from "../prototype/src/testing/colonyFixture.ts";
import { BASE_TICKS_PER_STEP, TICKS_PER_DAY } from "../prototype/src/config/constants.ts";
import * as clean from "./scan-fixtures/logs.owned-clean.fixture.ts";
import * as hiddenSlice from "./scan-fixtures/logs.owned-hidden-slice.fixture.ts";
import * as hiddenLoop from "./scan-fixtures/logs.owned-hidden-loop.fixture.ts";

const BASE = "74965bf52500613fb3e772b355b9851e0d3eae1f";
const argv = process.argv;
const mi = argv.findIndex((a) => a === "dayprobe");
if (mi < 0) throw new Error("mode must be dayprobe");
const [colonists, days, seed, round] = argv.slice(mi + 1, mi + 5).map(Number);
if (![colonists, days, seed, round].every((x) => Number.isInteger(x) && x > 0) || days < 4) throw new Error("bad args");

// ---- in-memory concat wrapper: times the base copy-on-append inside tick() -------------------------------------
let watchE: unknown = null, watchD: unknown = null;
let copyMs = 0, copyCalls = 0;
const AP = Array.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
const origConcat = AP.concat;
AP.concat = function (this: unknown[], ...a: unknown[]) {
  if (this === watchE || this === watchD) {
    const t0 = performance.now();
    const r = Reflect.apply(origConcat, this, a);
    copyMs += performance.now() - t0;
    copyCalls++;
    return r;
  }
  return Reflect.apply(origConcat, this, a);
};

type Rec = { seq: number; tick: number; event: unknown; outcome?: unknown };
type Variant = { name: string; fn: (e: Rec[], d: Rec[], t: number, ev: readonly unknown[]) => void; e: Rec[]; d: Rec[] };
const variants: Variant[] = [
  { name: "clean", fn: clean.appendTickRecordsOwned as Variant["fn"], e: [], d: [] },
  { name: "hiddenSlice", fn: hiddenSlice.appendTickRecordsOwned as Variant["fn"], e: [], d: [] },
  { name: "hiddenLoop", fn: hiddenLoop.appendTickRecordsOwned as Variant["fn"], e: [], d: [] },
];
let state = createColonyState(seed, colonists);
for (const v of variants) { v.e = state.eventLog.slice() as Rec[]; v.d = state.decisionLog.slice() as Rec[]; }
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const perDay: { day: number; eventLog: number; events: number; steps: number; stepsNoEvents: number; copyCalls: number;
  tickMs: number; baseCopyMs: number; appendMs: Record<string, number> }[] = [];
for (let day = 1; day <= days; day++) {
  const app: Record<string, number> = { clean: 0, hiddenSlice: 0, hiddenLoop: 0 };
  let tickMs = 0, events = 0, steps = 0, stepsNoEvents = 0;
  copyMs = 0; copyCalls = 0;
  for (let i = 0; i < TICKS_PER_DAY / BASE_TICKS_PER_STEP; i++) {
    const prevLen = state.eventLog.length;
    watchE = state.eventLog; watchD = state.decisionLog;
    const t0 = performance.now();
    const r = tick(state, BASE_TICKS_PER_STEP);
    tickMs += performance.now() - t0;
    watchE = null; watchD = null;
    state = r.state;
    steps++;
    events += r.events.length;
    if (r.events.length === 0) stepsNoEvents++;
    const tk = r.events.length > 0 ? state.eventLog[prevLen].tick : state.clock.tick;
    for (const v of variants) {
      const a0 = performance.now();
      v.fn(v.e, v.d, tk, r.events);
      app[v.name] += performance.now() - a0;
    }
  }
  perDay.push({ day, eventLog: state.eventLog.length, events, steps, stepsNoEvents, copyCalls,
    tickMs: r3(tickMs), baseCopyMs: r3(copyMs), appendMs: Object.fromEntries(Object.entries(app).map(([k, x]) => [k, r3(x)])) });
}
let equal = true;
for (const v of variants) {
  equal &&= v.e.length === state.eventLog.length && v.d.length === state.decisionLog.length;
  for (let i = 0; equal && i < v.e.length; i++) equal = v.e[i].event === state.eventLog[i].event && v.e[i].seq === state.eventLog[i].seq;
}
const mean = (a: number[]) => a.reduce((s, y) => s + y, 0) / a.length;
const ratio = (x: number[]) => r3(mean(x.slice(-2)) / mean(x.slice(1, 3)));
const R: Record<string, Record<string, number>> = { append: {}, dayRaw: {}, dayEst: {} };
for (const v of variants) {
  R.append[v.name] = ratio(perDay.map((p) => p.appendMs[v.name]));
  R.dayRaw[v.name] = ratio(perDay.map((p) => p.tickMs + p.appendMs[v.name]));
  R.dayEst[v.name] = ratio(perDay.map((p) => p.tickMs - p.baseCopyMs + p.appendMs[v.name]));
}
const R_tickMinusCopy = ratio(perDay.map((p) => p.tickMs - p.baseCopyMs));
const R_tick = ratio(perDay.map((p) => p.tickMs));
console.log(JSON.stringify({ base: BASE, runtime: "bun " + Bun.version, probe: "hidden-copy day-level (R4)", colonists, days, seed, round,
  equalToRealLogs: equal, R, R_tick, R_tickMinusCopy, perDay }));
