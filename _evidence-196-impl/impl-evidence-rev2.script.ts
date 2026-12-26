// #196 IMPLEMENTATION evidence, fix round D-196-IMPL-R2. Based on impl-evidence.script.ts (kept unchanged), with:
//   - F1 is the RAW ratio (no rounding) and F1Pass compares that raw value with 2.42 (P2-3);
//   - m4's armed windows are described exactly (P2-3) and m4 also reports the baseline check inputs;
//   - compare-rev2 also checks m2 and m4 on all 6 configs, m4's run() save against the baseline SHA-256, and
//     recomputes F1 from the raw per-day wallMs instead of trusting the stored field.
// Reads prototype/src, writes NO file: every mode prints JSON to stdout, and reproduce-rev2.sh writes it once
// (noclobber). Run from prototype/ with BUN_RUNTIME_TRANSPILER_CACHE_PATH=0:
//   bun ../_evidence-196-impl/impl-evidence-rev2.script.ts matrix    <colonists> <days> <seed> <round>
//   bun ../_evidence-196-impl/impl-evidence-rev2.script.ts savebytes <colonists> <days> <seed>
//   bun ../_evidence-196-impl/impl-evidence-rev2.script.ts resume    <seed>          (8 colonists, 10 days; saves at day 3 and 7)
//   bun ../_evidence-196-impl/impl-evidence-rev2.script.ts m2        <colonists> <seed>
//   bun ../_evidence-196-impl/impl-evidence-rev2.script.ts m4        <colonists> <days> <seed>
//   bun ../_evidence-196-impl/impl-evidence-rev2.script.ts compare-rev2 <matrix.jsonl[,..]> <savebytes.jsonl> <resume.jsonl> <m2.jsonl> <m4.jsonl>
//
// matrix    = the #177 harness (runColonyHealth, now = performance.now, no per-day save), same call as the archived
//             baseline-74965bf.script.ts, plus initMs, the run() copy counters (RunCopyStats) and F1:
//             R = mean(wallMs of the last two days) / mean(wallMs of days 2-3), day 1 excluded (design §5). RAW, not rounded.
// savebytes = same run with measureSaveEachDay (H1 boundary serialize ON): counts, per-day saveBytes, serialize calls.
// resume    = straight run vs save at day 3 / day 7 -> deserialize -> runColonyHealth for the remaining days.
// m2        = counting Proxy on the INPUT logs of run(x, 1), run(x, 1440) and run(loaded, 1440): index reads = L0, writes = 0.
// m4        = copy built-ins wrapped in memory; counted only while armed. EXACT armed windows: from the return of
//             onRunStart to the call of the first onStep, and from the return of each onStep/onBoundary to the call of
//             the next onStep/onBoundary/onRunEnd. Covered, for EVERY step including the first: tickOwned, the m1
//             bookkeeping, events.push, the onStep event clone and (at a boundary) relationshipExtrema. NOT covered: the
//             init copy (made before onRunStart; counted by m1/m2), the inside of the observer callbacks, and the H1
//             boundary serialize (measureSaveBytes OFF here; F3-d is measured by savebytes). Only arrays of >= THRESHOLD
//             elements are counted, and a hand-written index loop is NOT seen (calibration indexLoop = 0).
//             Gate: 0 elements counted on the run() path. Control: the public tick() path, armed around each tick()
//             call, MUST count its concat copies.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runColonyHealth } from "../prototype/src/testing/colonyHealth.ts";
import { createColonyState } from "../prototype/src/testing/colonyFixture.ts";
import { serialize, deserialize } from "../prototype/src/core/serialization.ts";
import { run, type RunCopyStats, type RunObserver } from "../prototype/src/simulation/run.ts";
import { tick, type SimulationState } from "../prototype/src/simulation/tick.ts";
import { BASE_TICKS_PER_STEP, TICKS_PER_DAY } from "../prototype/src/config/constants.ts";

const THRESHOLD = 1000;
const F1_LIMIT = 2.42;
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const mean = (a: number[]) => a.reduce((s, y) => s + y, 0) / a.length;
const argv = process.argv;
const MODES = ["matrix", "savebytes", "resume", "m2", "m4", "compare-rev2"];
const mi = argv.findIndex((a) => MODES.includes(a));
if (mi < 0) throw new Error(`mode must be one of ${MODES.join(", ")}`);
const mode = argv[mi];
const args = argv.slice(mi + 1);
const common = { runtime: "bun " + Bun.version, mode, evidence: "D-196-IMPL-R2" };

/** RAW F1 (no rounding). */
function f1Raw(wallMs: number[]): number {
  return mean(wallMs.slice(-2)) / mean(wallMs.slice(1, 3));
}
function countersOk(s: RunCopyStats | null, l0e: number, l0d: number): boolean {
  return s !== null && s.initOwnedArrays === 2 && s.initCopiedEvent === l0e && s.initCopiedDecision === l0d &&
    s.stepCopiedEvent === 0 && s.stepCopiedDecision === 0 && s.maxStepCopiedEvent === 0 && s.maxStepCopiedDecision === 0 &&
    s.appendedEvent === s.stepEvents && s.appendedDecision === s.stepDecisionEvents &&
    s.ownedAppendedEvent === s.stepEvents && s.ownedAppendedDecision === s.stepDecisionEvents &&
    s.appendMismatchSteps === 0 && s.ownedArrayChanges === 0;
}

if (mode === "matrix" || mode === "savebytes") {
  const [colonists, days, seed, round] = args.slice(0, 4).map(Number);
  const measure = mode === "savebytes";
  let clockCalls = 0;
  const t0 = performance.now();
  const r = runColonyHealth(createColonyState(seed, colonists), { days, now: () => { clockCalls++; return performance.now(); }, measureSaveEachDay: measure });
  const totalMs = performance.now() - t0;
  const save = serialize(r.finalState);
  const wall = r.days.map((d) => d.wallMs as number);
  const s = r.copyStats;
  const F1 = measure ? null : f1Raw(wall);
  console.log(JSON.stringify({ ...common, colonists, days, seed, ...(measure ? {} : { round }),
    foodOutTick: r.foodOutTick, totalMs, initMs: r.initMs,
    clockCalls, initNotTimed: clockCalls === 1 + 2 * days,
    finalSaveBytes: Buffer.byteLength(save, "utf8"), finalSaveSha256: sha(save),
    F1, F1Limit: F1_LIMIT, F1Pass: F1 === null ? null : F1 <= F1_LIMIT,
    counters: s, countersOk: countersOk(s, 0, 0),
    boundarySerializeCallsOk: s !== null && s.boundarySerializeCalls === (measure ? days : 0),
    rows: r.days }));
} else if (mode === "resume") {
  const [seed] = args.slice(0, 1).map(Number);
  const colonists = 8, days = 10;
  const straight = run(createColonyState(seed, colonists), days * TICKS_PER_DAY).finalState;
  const straightSave = serialize(straight);
  const straightSha = sha(straightSave);
  const out: unknown[] = [];
  for (const at of [3, 7]) {
    const mid = run(createColonyState(seed, colonists), at * TICKS_PER_DAY).finalState;
    const midSave = serialize(mid);
    const loaded = deserialize(midSave);
    const le = loaded.eventLog.length, ld = loaded.decisionLog.length;
    const loadedEvent = loaded.eventLog, loadedDecision = loaded.decisionLog;
    let clockCalls = 0;
    const r = runColonyHealth(loaded, { days: days - at, now: () => { clockCalls++; return performance.now(); } });
    const finalSave = serialize(r.finalState);
    const s = r.copyStats;
    out.push({ at, loadedEventLog: le, loadedDecisionLog: ld, initMs: r.initMs, clockCalls, harnessClockCalls: 1 + 2 * (days - at),
      initTimed: clockCalls === 3 + 2 * (days - at),
      counters: s, countersOk: countersOk(s, le, ld),
      noAlias: r.finalState.eventLog !== loadedEvent && r.finalState.decisionLog !== loadedDecision,
      loadedUnchanged: loaded.eventLog === loadedEvent && loaded.decisionLog === loadedDecision && loaded.eventLog.length === le && loaded.decisionLog.length === ld && sha(serialize(loaded)) === sha(midSave),
      finalSaveSha256: sha(finalSave), finalSaveBytes: Buffer.byteLength(finalSave, "utf8"), equalsStraight: finalSave === straightSave,
      wallMs: r.days.map((d) => d.wallMs) });
  }
  console.log(JSON.stringify({ ...common, colonists, days, seed, straightSha256: straightSha, straightBytes: Buffer.byteLength(straightSave, "utf8"), resumes: out }));
} else if (mode === "m2") {
  const [colonists, seed] = args.slice(0, 2).map(Number);
  type C = { reads: number; writes: number };
  const proxied = (a: readonly unknown[], c: C) => new Proxy(a as unknown[], {
    get(t, k, rcv) { if (typeof k === "string" && /^\d+$/.test(k)) c.reads++; return Reflect.get(t, k, rcv); },
    set(t, k, v, rcv) { c.writes++; return Reflect.set(t, k, v, rcv); },
    defineProperty(t, k, d) { c.writes++; return Reflect.defineProperty(t, k, d); },
    deleteProperty(t, k) { c.writes++; return Reflect.deleteProperty(t, k); },
  });
  const check = (label: string, x: SimulationState, ticks: number) => {
    const ce: C = { reads: 0, writes: 0 }, cd: C = { reads: 0, writes: 0 };
    const before = sha(serialize(x));
    const px: SimulationState = { ...x, eventLog: proxied(x.eventLog, ce) as SimulationState["eventLog"], decisionLog: proxied(x.decisionLog, cd) as SimulationState["decisionLog"] };
    ce.reads = 0; cd.reads = 0;
    const a = run(px, ticks).finalState;
    const readsE = ce.reads, readsD = cd.reads, writesE = ce.writes, writesD = cd.writes;
    const b = run(x, ticks).finalState;
    return { label, ticks, L0e: x.eventLog.length, L0d: x.decisionLog.length, readsEvent: readsE, readsDecision: readsD, writesEvent: writesE, writesDecision: writesD,
      sameSave: sha(serialize(a)) === sha(serialize(b)), inputUnchanged: sha(serialize(x)) === before,
      ok: readsE === x.eventLog.length && readsD === x.decisionLog.length && writesE === 0 && writesD === 0 };
  };
  const day3 = run(createColonyState(seed, colonists), 3 * TICKS_PER_DAY).finalState;
  const loaded = deserialize(serialize(day3));
  const results = [check("run(day3, 1)", day3, 1), check("run(day3, 1440)", day3, TICKS_PER_DAY), check("run(loaded day3, 1440)", loaded, TICKS_PER_DAY)];
  console.log(JSON.stringify({ ...common, colonists, seed, results, ok: results.every((r) => r.ok && r.sameSave && r.inputUnchanged) }));
} else if (mode === "m4") {
  const [colonists, days, seed] = args.slice(0, 3).map(Number);
  let armed = false;
  const seen: Record<string, number> = {};
  const note = (op: string, n: unknown) => { if (armed && typeof n === "number" && n >= THRESHOLD) seen[op] = (seen[op] ?? 0) + n; };
  const AP = Array.prototype as unknown as Record<string | symbol, (...a: unknown[]) => unknown>;
  for (const op of ["slice", "concat", "map", "filter", "flatMap", "flat", "toSpliced", "toSorted", "toReversed", "with",
    "reduce", "reduceRight", "forEach", "splice", "every", "some", "join", "indexOf", "includes"]) {
    const orig = AP[op];
    if (typeof orig !== "function") continue;
    AP[op] = function (this: unknown[], ...a: unknown[]) {
      if (armed) { note(op, this?.length); if (op === "concat") for (const x of a) if (Array.isArray(x)) note(op, x.length); }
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
  const clear = () => { for (const k of Object.keys(seen)) delete seen[k]; };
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
    for (const [k, f] of Object.entries(forms)) { clear(); armed = true; f(); armed = false; calib[k] = Object.values(seen).reduce((s, x) => s + x, 0); }
    clear();
  }
  // run() path. Armed windows exactly as described in the header.
  const perDay: number[] = [];
  const byOp: Record<string, number> = {};
  let armedWindows = 0;
  let stepsSeen = 0;
  let dayTotal = 0;
  const take = () => { for (const [op, n] of Object.entries(seen)) { byOp[op] = (byOp[op] ?? 0) + n; dayTotal += n; } clear(); };
  const obs: RunObserver = {
    boundaryTicks: TICKS_PER_DAY,
    onRunStart: () => { clear(); armed = true; armedWindows++; },
    onStep: () => { armed = false; stepsSeen++; take(); armed = true; armedWindows++; },
    onBoundary: () => { armed = false; take(); perDay.push(dayTotal); dayTotal = 0; armed = true; },
    onRunEnd: () => { armed = false; take(); },
  };
  const initial = createColonyState(seed, colonists);
  const r = run(initial, days * TICKS_PER_DAY, obs);
  armed = false;
  const runSave = serialize(r.finalState);
  const runSha = sha(runSave);
  // Control: the public tick() path for the same days, armed around each tick() call; its concat copies MUST be counted.
  clear();
  let state = createColonyState(seed, colonists);
  let control = 0;
  for (let i = 0; i < (days * TICKS_PER_DAY) / BASE_TICKS_PER_STEP; i++) {
    armed = true; state = tick(state, BASE_TICKS_PER_STEP).state; armed = false;
    for (const n of Object.values(seen)) control += n; clear();
  }
  const tickSha = sha(serialize(state));
  const total = Object.values(byOp).reduce((s, x) => s + x, 0);
  const expectedSteps = (days * TICKS_PER_DAY) / BASE_TICKS_PER_STEP;
  console.log(JSON.stringify({ ...common, colonists, days, seed, threshold: THRESHOLD, calibration: calib, armedWindows, stepsSeen,
    everyStepArmed: stepsSeen === expectedSteps && armedWindows === expectedSteps + 1,
    runPathArmedElements: total, runPathByOp: byOp, perDay, gate: total === 0 ? "PASS" : "FAIL",
    controlPublicTickArmedElements: control, controlSeen: control > 0, sameSaveRunVsTick: runSha === tickSha,
    finalSaveBytes: Buffer.byteLength(runSave, "utf8"), finalSaveSha256: runSha }));
} else if (mode === "compare-rev2") {
  const [matrixPath, savePath, resumePath, m2Path, m4Path] = args.slice(0, 5);
  const lines = (p: string) => readFileSync(p, "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
  const matrix = matrixPath.split(",").flatMap(lines), saves = lines(savePath), resumes = lines(resumePath), m2s = lines(m2Path), m4s = lines(m4Path);
  const base = lines("../_evidence-196/baseline-74965bf.jsonl");
  const supp = lines("../_evidence-196/baseline-supplement-74965bf.jsonl");
  const bsave = lines("../_evidence-196/baseline-savebytes-74965bf.jsonl");
  const key = (x: { colonists: number; days: number; seed: number }) => `${x.colonists}x${x.days}s${x.seed}`;
  const COUNT_FIELDS = ["day", "foodPhase", "events", "decisions", "eventLogRecords", "decisionLogRecords"];
  const DAY_FIELDS = ["day", "foodPhase", "foodStockAtDayEnd", "events", "decisions", "higherPriorityConditions", "suspensionOverflows",
    "blockages", "completions", "socialOffersCreated", "socialOffersResolved", "socialOffersAccepted", "confrontations", "pairsConfronting",
    "pairsWithRecord", "minAffinity", "maxAffinity", "hostileOrFracturedDirections", "eventLogRecords", "decisionLogRecords"];
  type Row = Record<string, unknown>;
  const rowsEq = (a: Row[], b: Row[], fields: string[]) => a.length === b.length && a.every((row, i) => fields.every((f) => row[f] === b[i][f]));
  const baseShaOf = (k: string): string | null => {
    const b = base.filter((x) => key(x) === k);
    return b.length > 0 && b.every((x) => x.finalSaveSha256 === b[0].finalSaveSha256) ? b[0].finalSaveSha256 : null;
  };
  const baseBytesOf = (k: string): number | null => {
    const b = base.filter((x) => key(x) === k);
    return b.length > 0 && b.every((x) => x.finalSaveBytes === b[0].finalSaveBytes) ? b[0].finalSaveBytes : null;
  };
  let allOk = true;
  const results: unknown[] = [];
  let maxF1 = -Infinity;
  for (const m of matrix) {
    const b = base.find((x) => key(x) === key(m) && x.round === m.round);
    const sp = supp.find((x) => key(x) === key(m));
    const wall = (m.rows as Row[]).map((r) => r.wallMs as number);
    const f1 = f1Raw(wall);
    if (f1 > maxF1) maxF1 = f1;
    const v = { config: key(m), round: m.round, baseFound: !!b,
      finalSaveSha256: b?.finalSaveSha256 === m.finalSaveSha256, finalSaveBytes: b?.finalSaveBytes === m.finalSaveBytes,
      foodOutTick: b?.foodOutTick === m.foodOutTick, dayCounts: !!b && rowsEq(b.rows, m.rows, COUNT_FIELDS),
      supplementDayFields: !!sp && rowsEq(sp.rows, m.rows, DAY_FIELDS), countersOk: m.countersOk, serializeOff: m.boundarySerializeCallsOk,
      F1RawRecomputed: f1, F1RawStored: m.F1, F1SameAsStored: f1 === m.F1, F1Pass: f1 <= F1_LIMIT,
      initMs: m.initMs, initNotTimed: m.initNotTimed, totalMs: m.totalMs, baseTotalMs: b ? b.totalMs : null };
    const ok = v.baseFound && v.finalSaveSha256 && v.finalSaveBytes && v.foodOutTick && v.dayCounts && v.supplementDayFields && v.countersOk && v.serializeOff && v.F1SameAsStored && v.F1Pass && v.initMs === 0 && v.initNotTimed === true;
    if (!ok) allOk = false;
    results.push({ ...v, ok });
  }
  const saveResults: unknown[] = [];
  for (const s of saves) {
    const b = bsave.find((x) => key(x) === key(s));
    const v = { config: key(s), baseFound: !!b, finalSaveSha256: b?.finalSaveSha256 === s.finalSaveSha256,
      perDaySaveBytes: !!b && rowsEq(b.rows, s.rows, ["day", "saveBytes"]), dayFields: !!b && rowsEq(b.rows, s.rows, DAY_FIELDS),
      countersOk: s.countersOk, serializeOncePerDay: s.boundarySerializeCallsOk };
    const ok = Object.values(v).every((x) => x === true || typeof x === "string");
    if (!ok) allOk = false;
    saveResults.push({ ...v, ok });
  }
  const resumeResults: unknown[] = [];
  for (const r of resumes) {
    const baseSha = baseShaOf(key(r));
    const baseBytes = baseBytesOf(key(r));
    const straightEqBase = r.straightSha256 === baseSha && r.straightBytes === baseBytes;
    for (const x of r.resumes) {
      const ok = straightEqBase && x.equalsStraight && x.finalSaveSha256 === baseSha && x.finalSaveBytes === baseBytes && x.countersOk && x.noAlias && x.loadedUnchanged && typeof x.initMs === "number" && x.initTimed === true;
      if (!ok) allOk = false;
      resumeResults.push({ config: key(r), at: x.at, straightEqBase, equalsStraight: x.equalsStraight, equalsBase: x.finalSaveSha256 === baseSha, bytesEqualBase: x.finalSaveBytes === baseBytes,
        countersOk: x.countersOk, noAlias: x.noAlias, loadedUnchanged: x.loadedUnchanged, initTimed: x.initTimed, initMs: x.initMs, loadedEventLog: x.loadedEventLog, loadedDecisionLog: x.loadedDecisionLog, ok });
    }
  }
  const m2Results: unknown[] = [];
  const m2Configs = new Set<string>();
  for (const m of m2s) {
    m2Configs.add(`${m.colonists}c s${m.seed}`);
    const labels = (m.results as { label: string }[]).map((x) => x.label).join("|");
    const ok = m.ok === true && labels === "run(day3, 1)|run(day3, 1440)|run(loaded day3, 1440)";
    if (!ok) allOk = false;
    m2Results.push({ config: `${m.colonists}c s${m.seed}`, checks: labels, ok });
  }
  const m4Results: unknown[] = [];
  const m4Configs = new Set<string>();
  for (const m of m4s) {
    m4Configs.add(key(m));
    const baseSha = baseShaOf(key(m));
    const v = { config: key(m), gate: m.gate, runPathArmedElements: m.runPathArmedElements, everyStepArmed: m.everyStepArmed,
      controlSeen: m.controlSeen, controlPublicTickArmedElements: m.controlPublicTickArmedElements, sameSaveRunVsTick: m.sameSaveRunVsTick,
      equalsBase: m.finalSaveSha256 === baseSha, bytesEqualBase: m.finalSaveBytes === baseBytesOf(key(m)), indexLoopCalibration: m.calibration.indexLoop };
    const ok = v.gate === "PASS" && v.runPathArmedElements === 0 && v.everyStepArmed === true && v.controlSeen === true && v.sameSaveRunVsTick === true && v.equalsBase && v.bytesEqualBase;
    if (!ok) allOk = false;
    m4Results.push({ ...v, ok });
  }
  const want = ["8x10s1", "8x10s2", "8x10s3", "3x14s1", "3x14s2", "3x14s3"];
  const m4AllConfigs = want.every((k) => m4Configs.has(k)) && m4Configs.size === 6;
  const m2AllConfigs = ["8c s1", "8c s2", "8c s3", "3c s1", "3c s2", "3c s3"].every((k) => m2Configs.has(k)) && m2Configs.size === 6;
  if (!m4AllConfigs || !m2AllConfigs) allOk = false;
  console.log(JSON.stringify({ ...common, files: { matrix: matrixPath, savebytes: savePath, resume: resumePath, m2: m2Path, m4: m4Path,
    baseline: "_evidence-196/baseline-74965bf.jsonl", supplement: "_evidence-196/baseline-supplement-74965bf.jsonl", savebytesBaseline: "_evidence-196/baseline-savebytes-74965bf.jsonl" },
    countFieldsVsBaseline: COUNT_FIELDS, dayFieldsVsSupplement: DAY_FIELDS, F1: "raw, recomputed from rows[].wallMs, compared with 2.42 without rounding",
    matrixRuns: results.length, maxF1Raw: maxF1, savebytesRuns: saveResults.length, resumeChecks: resumeResults.length,
    m2Configs: m2Results.length, m2AllConfigs, m4Configs: m4Results.length, m4AllConfigs,
    allOk, matrix: results, savebytes: saveResults, resume: resumeResults, m2: m2Results, m4: m4Results }, null, 1));
}
