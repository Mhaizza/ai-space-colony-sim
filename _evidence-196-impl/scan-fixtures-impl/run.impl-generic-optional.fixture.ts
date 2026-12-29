// #196 implementation fixture (m3 evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R5-1: a guarded call written as a generic call `name<T>(` or an optional call `name?.(` / `name?.<T>(` must FAIL
// from the per-tick closure (the R5 guard matched only `name(`), directly and through a generic helper.

import { serialize, deserialize } from "../../prototype/src/core/serialization.js";
import { recentEvents, inspect } from "../../prototype/src/inspection/inspector.js";

export function run(a: never, steps: number): number {
  let n = 0;
  for (let s = 0; s < steps; s++) {
    // @expect call-outside-run-only#guarded
    n += serialize<never>(a).length;
    // @expect call-outside-run-only#guarded
    n += recentEvents?.(a, 3).length ?? 0;
    // @expect call-outside-run-only#guarded
    n += inspect?.<never>(a).colonists.length ?? 0;
    n += helper<never>(a);
  }
  return n;
}

function helper<T>(a: T): number {
  // @expect call-outside-run-only#guarded
  return deserialize?.(String(a)) === null ? 0 : 1;
}

export function afterRun(a: never): number {
  // @expect-allowed call-outside-run-only
  return serialize<never>(a).length;
}
