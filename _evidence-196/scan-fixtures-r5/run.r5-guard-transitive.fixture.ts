// #196 R5 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R4-1, transitive calls: run -> stepOnce -> dayEnd -> serialize / inspect, and run -> stepOnce -> checkDay ->
// firstEventDivergence / assertDecisionLogMatchesEventLog. Each call FAILs with its path. A call outside the closure
// is reported as F3-d. A helper passed as a value is NOT a call edge (R4 limit, kept here as a known miss).

import { serialize, assertDecisionLogMatchesEventLog } from "../../prototype/src/core/serialization.js";
import { firstEventDivergence, compareTraces } from "../../prototype/src/replay/replay.js";
import { inspect, recentDecisions } from "../../prototype/src/inspection/inspector.js";

export function run(a: never, steps: number): number {
  let n = 0;
  for (let s = 0; s < steps; s++) n += stepOnce(a);
  return n;
}

function stepOnce(a: never): number {
  return dayEnd(a) + checkDay(a);
}

function dayEnd(a: never): number {
  // @expect call-outside-run-only#guarded
  const text = serialize(a);
  // @expect call-outside-run-only#guarded
  return text.length + inspect(a).colonists.length;
}

function checkDay(a: never): number {
  // @expect call-outside-run-only#guarded
  assertDecisionLogMatchesEventLog(a, a);
  // @expect call-outside-run-only#guarded
  return firstEventDivergence(a, a) === null ? 0 : 1;
}

export function afterRun(a: never): number {
  // @expect-allowed call-outside-run-only
  return compareTraces(a, a, a, a) === null ? 0 : 1;
}

export function tick(a: never, hook: (x: never) => number): number {
  return hook(a);
}

export function wire(a: never): number {
  return tick(a, viaValue);
}

function viaValue(a: never): number {
  // KNOWN MISS (R4 limit, still in R5): viaValue runs per tick through the hook argument, but a function passed as a
  // value is not a call edge, so the guard reports this call as F3-d instead of FAIL.
  // @expect-allowed call-outside-run-only
  return recentDecisions(a, 3).length;
}
