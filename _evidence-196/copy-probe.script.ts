
// #196 R2 copy probe (design evidence only; changes no file under prototype/).
// Run from prototype/ as: bun -e "$(cat ../_evidence-196/copy-probe.script.ts)" -- <mode> [args]
//   copies <colonists> <days> <seed> : drives tick() exactly like colonyHealth.ts:124-127 and counts,
//       per step and per log, how many EXISTING records were written into a new array (copied) and how
//       many NEW records were added (appended). The rule looks only at array identity and length before
//       and after the step, so it is the same for concat, slice, spread, push or a for-loop.
//   checks : P2 / init-copy checks (run(x,0) identity, counting-Proxy init reads, zero-event and
//       zero-decision ticks, event-object aliasing at base).
import { createHash } from "node:crypto";
import { tick } from "./src/simulation/tick.ts";
import { run } from "./src/simulation/run.ts";
import { createColonyState } from "./src/testing/colonyFixture.ts";
import { serialize, deserialize } from "./src/core/serialization.ts";
import { BASE_TICKS_PER_STEP, TICKS_PER_DAY } from "./src/config/constants.ts";

const BASE = "74965bf52500613fb3e772b355b9851e0d3eae1f";
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
// `bun -e ... -- a b` does not keep "--" in argv, so find the mode word itself.
const args = process.argv.slice(process.argv.findIndex((a) => a === "copies" || a === "checks"));
const mode = args[0];

// Identity/length rule for one log across one step.
function stepCount(inArr, inLenBefore, outArr) {
  const inLenAfter = inArr.length;
  const same = outArr === inArr;
  const copied = same ? 0 : inLenBefore;
  const appended = outArr.length - inLenBefore;
  // Spot-check that a new array really carries the old records by reference (first, middle, last).
  let prefixOk = true;
  if (!same && inLenBefore > 0) {
    for (const i of [0, inLenBefore >> 1, inLenBefore - 1]) if (outArr[i] !== inArr[i]) prefixOk = false;
  }
  return { same, copied, appended, inputMutated: inLenAfter !== inLenBefore, prefixOk };
}

if (mode === "copies") {
  const [colonists, days, seed] = args.slice(1, 4).map(Number);
  let state = createColonyState(seed, colonists);
  let foodOutTick = state.world.foodStock === 0 ? state.clock.tick : null;
  const rows = [];
  let maxCopiedPerStepE = 0, maxCopiedPerStepD = 0, inputMutated = 0, prefixFail = 0, appendMismatch = 0;
  for (let d = 1; d <= days; d++) {
    const r = { day: d, steps: 0, events: 0, decisionEvents: 0,
      eCopied: 0, eAppended: 0, eNewArrays: 0, dCopied: 0, dAppended: 0, dNewArrays: 0,
      zeroEventSteps: 0, zeroDecisionSteps: 0, eventLogRecords: 0, decisionLogRecords: 0 };
    for (let i = 0; i < TICKS_PER_DAY / BASE_TICKS_PER_STEP; i++) {
      const inE = state.eventLog, inD = state.decisionLog, lenE = inE.length, lenD = inD.length;
      const result = tick(state, BASE_TICKS_PER_STEP);
      state = result.state;
      if (foodOutTick === null && state.world.foodStock === 0) foodOutTick = state.clock.tick;
      const e = stepCount(inE, lenE, state.eventLog), dd = stepCount(inD, lenD, state.decisionLog);
      const nDec = result.events.filter((x) => x.kind === "decision").length;
      r.steps++; r.events += result.events.length; r.decisionEvents += nDec;
      r.eCopied += e.copied; r.eAppended += e.appended; r.eNewArrays += e.same ? 0 : 1;
      r.dCopied += dd.copied; r.dAppended += dd.appended; r.dNewArrays += dd.same ? 0 : 1;
      if (result.events.length === 0) r.zeroEventSteps++;
      if (nDec === 0) r.zeroDecisionSteps++;
      if (e.copied > maxCopiedPerStepE) maxCopiedPerStepE = e.copied;
      if (dd.copied > maxCopiedPerStepD) maxCopiedPerStepD = dd.copied;
      if (e.inputMutated || dd.inputMutated) inputMutated++;
      if (!e.prefixOk || !dd.prefixOk) prefixFail++;
      if (e.appended !== result.events.length || dd.appended !== nDec) appendMismatch++;
    }
    r.eventLogRecords = state.eventLog.length; r.decisionLogRecords = state.decisionLog.length;
    rows.push(r);
  }
  const save = serialize(state);
  console.log(JSON.stringify({ base: BASE, runtime: "bun " + Bun.version, probe: "identity/length copy counter", colonists, days, seed,
    foodOutTick, finalSaveBytes: Buffer.byteLength(save, "utf8"), finalSaveSha256: sha(save),
    maxCopiedPerStepE, maxCopiedPerStepD, inputMutated, prefixFail, appendMismatch, rows }));
} else if (mode === "checks") {
  const out = { base: BASE, runtime: "bun " + Bun.version, checks: {} };
  const c = out.checks;
  // P2: run(x, 0) returns x itself (fresh state and a mid-run state).
  const fresh = createColonyState(1, 3);
  const mid = run(createColonyState(1, 3), TICKS_PER_DAY).finalState;
  c.run0IdentityFresh = run(fresh, 0).finalState === fresh;
  c.run0IdentityMid = run(mid, 0).finalState === mid;
  c.run0EventsEmpty = run(mid, 0).events.length === 0;

  // Init copy: wrap the input logs in counting Proxies; any copy (concat/slice/spread/loop) must read
  // the indices through the Proxy, and any write into the caller's array hits set/defineProperty.
  function counting(arr) {
    const n = { indexGet: 0, indexHas: 0, writes: 0 };
    const isIdx = (k) => typeof k === "string" && /^(0|[1-9]\d*)$/.test(k);
    const p = new Proxy(arr, {
      get(t, k, rcv) { if (isIdx(k)) n.indexGet++; return Reflect.get(t, k, rcv); },
      has(t, k) { if (isIdx(k)) n.indexHas++; return Reflect.has(t, k); },
      set(t, k, v, rcv) { n.writes++; return Reflect.set(t, k, v, rcv); },
      defineProperty(t, k, d) { n.writes++; return Reflect.defineProperty(t, k, d); },
      deleteProperty(t, k) { n.writes++; return Reflect.deleteProperty(t, k); },
    });
    return { p, n };
  }
  function initProbe(label, x, ticks) {
    const pe = counting(x.eventLog), pd = counting(x.decisionLog);
    const px = { ...x, eventLog: pe.p, decisionLog: pd.p };
    const L0e = x.eventLog.length, L0d = x.decisionLog.length;
    const res = run(px, ticks).finalState;
    const plain = serialize(run(x, ticks).finalState);
    c[label] = { ticks, L0e, L0d, eIndexGet: pe.n.indexGet, eIndexHas: pe.n.indexHas, eWrites: pe.n.writes,
      dIndexGet: pd.n.indexGet, dIndexHas: pd.n.indexHas, dWrites: pd.n.writes,
      inputLenUnchanged: x.eventLog.length === L0e && x.decisionLog.length === L0d,
      sameSaveAsUnwrapped: serialize(res) === plain };
  }
  initProbe("initProbeMidRun1Step", mid, BASE_TICKS_PER_STEP);
  initProbe("initProbeMidRun1Day", mid, TICKS_PER_DAY);
  const loaded = deserialize(serialize(mid));
  initProbe("initProbeAfterLoad1Day", loaded, TICKS_PER_DAY);

  // P2: find real ticks with zero events and with events but zero decisions (fixtures for the code phase),
  // and confirm at base that running from them leaves the caller's arrays untouched.
  let s = mid; let zeroEvt = null, zeroDec = null; let scanned = 0;
  while ((zeroEvt === null || zeroDec === null) && scanned < 3 * TICKS_PER_DAY) {
    const r = tick(s, BASE_TICKS_PER_STEP); scanned++;
    const nDec = r.events.filter((x) => x.kind === "decision").length;
    if (zeroEvt === null && r.events.length === 0) zeroEvt = s;
    if (zeroDec === null && r.events.length > 0 && nDec === 0) zeroDec = s;
    s = r.state;
  }
  function untouched(label, x) {
    if (x === null) { c[label] = { found: false, scanned }; return; }
    const le = x.eventLog.length, ld = x.decisionLog.length, h = sha(serialize(x));
    const r1 = tick(x, BASE_TICKS_PER_STEP);
    run(x, 2 * BASE_TICKS_PER_STEP);
    c[label] = { found: true, atTick: x.clock.tick, firstStepEvents: r1.events.length,
      firstStepEventLogSameRef: r1.state.eventLog === x.eventLog, firstStepDecisionLogSameRef: r1.state.decisionLog === x.decisionLog,
      callerLogsUnchanged: x.eventLog.length === le && x.decisionLog.length === ld && sha(serialize(x)) === h };
  }
  untouched("zeroEventFirstStep", zeroEvt);
  untouched("zeroDecisionFirstStep", zeroDec);

  // H1 note: at base the events handed out by tick()/run() are the same objects stored in the log.
  let st = mid, ev = null, after = null;
  for (let k = 0; k < 200 && ev === null; k++) { const r = tick(st, BASE_TICKS_PER_STEP); if (r.events.length) { ev = r.events[r.events.length - 1]; after = r.state; } st = r.state; }
  const lastRec = after.eventLog[after.eventLog.length - 1];
  c.eventObjectAliasedInLog = lastRec.event === ev;
  const decRun = run(mid, TICKS_PER_DAY);
  const decEv = decRun.events.find((x) => x.kind === "decision");
  const decRec = decRun.finalState.decisionLog.find((x) => x.seq === decRun.finalState.eventLog.find((y) => y.event === decEv)?.seq);
  c.runEventsAliasLogEvents = decRun.finalState.eventLog.some((y) => y.event === decEv);
  c.decisionOutcomeAliasedWithEvent = decRec !== undefined && decRec.outcome === decEv.outcome;
  console.log(JSON.stringify(out, null, 2));
} else {
  throw new Error("mode must be copies or checks");
}
