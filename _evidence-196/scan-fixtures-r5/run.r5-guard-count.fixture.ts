// #196 R5 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R4-1, call counting: the guard has no allowance (n = 0) for a per-tick caller, so EVERY site is its own FAIL:
// two sites of the same function in one per-tick function give two FAILs, and a site inside a loop is one more
// (it runs once per iteration; the finding records inLoop = true). Expected file summary: 3 findings, 3 FAIL.

import { firstDecisionDivergence } from "../../prototype/src/replay/replay.js";
import { recentDecisions } from "../../prototype/src/inspection/inspector.js";

export function tick(a: never, k: number): number {
  let n = 0;
  // @expect call-outside-run-only#guarded
  if (firstDecisionDivergence(a, a) !== null) n++;
  // @expect call-outside-run-only#guarded
  if (firstDecisionDivergence(a, a) === null) n++;
  for (let i = 0; i < k; i++) {
    // @expect call-outside-run-only#guarded
    n += recentDecisions(a, 1).length;
  }
  return n;
}
