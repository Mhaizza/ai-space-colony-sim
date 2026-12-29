// #196 implementation fixture (m3 evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// Closures: a guarded call inside an arrow defined in a per-tick function belongs to that function (outermost rule);
// a module-level function expression or a one-parameter arrow that a per-tick function calls is a call-graph node,
// so its guarded call FAILs with its path. A closure only passed as a value is still a known miss (R4 limit).

import { serialize } from "../../prototype/src/core/serialization.js";
import { verifyReplay } from "../../prototype/src/replay/replay.js";
import { recentDecisions, recentEvents } from "../../prototype/src/inspection/inspector.js";

export function run(a: never, steps: number): number {
  let n = 0;
  const hook = (): number => {
    // @expect call-outside-run-only#guarded
    return serialize(a).length;
  };
  for (let s = 0; s < steps; s++) n += hook() + late(a) + peek(a);
  return n;
}

const late = function (a: never): number {
  // @expect call-outside-run-only#guarded
  return verifyReplay(a, a).matches ? 1 : 0;
};

const peek = a => {
  // @expect call-outside-run-only#guarded
  return recentDecisions(a, 3).length;
};

export function tick(a: never, cb: (x: never) => number): number {
  return cb(a);
}

export function wire(a: never): number {
  return tick(a, asValue);
}

const asValue = function (a: never): number {
  // KNOWN MISS (R4 limit, still here): asValue runs per tick only through the cb argument; a function passed as a
  // value is not a call edge, so this call is reported as F3-d instead of FAIL.
  // @expect-allowed call-outside-run-only
  return recentEvents(a, 3).length;
};
