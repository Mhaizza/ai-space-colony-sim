// #196 R5 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R4-1, direct calls: per-tick roots (tick, finish) call F3-d save/load, replay and inspector functions directly.
// Each call FAILs the per-tick guard. Arguments are plain parameters (no log names), so the guard is the only rule
// that can fire on each marked line.

import { serialize, deserialize } from "../../prototype/src/core/serialization.js";
import { compareTraces, verifyReplay } from "../../prototype/src/replay/replay.js";
import { recentEvents, inspect } from "../../prototype/src/inspection/inspector.js";

export function tick(a: never): number {
  let n = 0;
  // @expect call-outside-run-only#guarded
  n += serialize(a).length;
  // @expect call-outside-run-only#guarded
  n += compareTraces(a, a, a, a) === null ? 0 : 1;
  // @expect call-outside-run-only#guarded
  n += verifyReplay(a, a).ok ? 1 : 0;
  // @expect call-outside-run-only#guarded
  n += recentEvents(a, 5).length;
  return n;
}

export function finish(a: never): number {
  // @expect call-outside-run-only#guarded
  const s = deserialize(a);
  // @expect call-outside-run-only#guarded
  return inspect(s).colonists.length;
}

export function notPerTick(a: never): number {
  // @expect-allowed call-outside-run-only
  return serialize(a).length;
}
