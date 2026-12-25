// #196 R4 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R3-3: an outsideRunOnly function (reconstructTrace) reached from a per-tick root (run) through helpers.
// R3 checked only direct calls from the five perTickFunctions, so the call in deeperHelper passed as F3-d.
// R4 follows a name-based call graph, transitively, inside the scanned files. Arguments are plain parameters
// (no log names), so the only finding on each marked line is the call rule itself.

import { reconstructTrace } from "../scan-fixtures/logs.owned-clean.fixture.js";

export function run(a: never, b: never, steps: number): number {
  let n = 0;
  for (let s = 0; s < steps; s++) n += stepHelper(a, b);
  return n;
}

function stepHelper(a: never, b: never): number {
  return deeperHelper(a, b);
}

function deeperHelper(a: never, b: never): number {
  // @expect call-outside-run-only
  return reconstructTrace(a, b).length;
}

export function inspectAfterRun(a: never, b: never): number {
  // @expect-allowed call-outside-run-only
  return reconstructTrace(a, b).length;
}

export function tick(a: never, hook: (x: never) => number): number {
  return hook(a);
}

export function wire(a: never): number {
  return tick(a, viaValue);
}

function viaValue(a: never): number {
  // KNOWN MISS (R4 limit): viaValue runs per tick through the hook argument, but a function passed as a value is
  // not a call edge, so the call graph does not reach it and the scan reports this call as F3-d instead of FAIL.
  // @expect-allowed call-outside-run-only
  return reconstructTrace(a, a).length;
}
