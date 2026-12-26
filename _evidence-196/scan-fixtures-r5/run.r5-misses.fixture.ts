// #196 R5 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R4-2: copies of a log reached through its name (state.eventLog) that the R5 heuristic does NOT see (marked misses),
// next to two forms that look like misses but ARE caught in another file, by the argument-pass rule.
// Nothing here is in otherFiles, so every finding FAILs.

import type { EventLog, DecisionLog } from "../scan-fixtures/logs.owned-clean.fixture.js";

type S = { eventLog: EventLog; decisionLog: DecisionLog };

export function exportMore(state: S, tick: number): number {
  const out: unknown[] = [];
  // @expect-miss at-read-in-loop-with-non-length-bound
  for (let k = 0; k < tick; k++) out.push(state.eventLog.at(k));
  // @expect-miss optional-chain-element-read-in-loop
  for (let k = 0; k < tick; k++) out.push(state.eventLog?.[k]);
  let q = 0;
  // @expect-miss do-without-braces
  do out.push(state.eventLog[q++]); while (q < tick);
  // @expect-miss rest-destructure-copy
  const [...copy] = state.eventLog;
  const o = { l: state.eventLog };
  // @expect-miss copy-through-object-property-alias
  out.push(o.l.slice());
  // @expect-miss parenthesised-method-reference-call
  out.push((0, state.eventLog.slice)());
  // @expect arg-pass
  out.push(JSON.stringify(state.eventLog));
  // @expect arg-pass
  out.push(new Set(state.decisionLog));
  return out.length + copy.length;
}
