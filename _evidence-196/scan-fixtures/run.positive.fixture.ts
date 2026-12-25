// #196 R3 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context
// (not logs.*): an operation is a finding when its receiver/operand names a log (eventLog/decisionLog, an
// explicitly annotated EventLog/DecisionLog/EventRecord[] name, or an alias of one). Shapes copy run.ts/tick.ts.
// Nothing here is in otherFiles of the allowlist, so every finding must FAIL. @expect-miss lines show limits.

import type { EventLog, DecisionLog, EventRecord } from "./logs.owned-clean.fixture.js";
import { reconstructTrace } from "./logs.owned-clean.fixture.js";

type S = { eventLog: EventLog; decisionLog: DecisionLog };
function sink(x: unknown): void { void x; }

export function run(state: S, steps: number): number {
  let count = 0;
  for (let s = 0; s < steps; s++) {
    // @expect call-outside-run-only
    const trace = reconstructTrace(state.eventLog, state.decisionLog);
    count += trace.length;
  }
  // @expect alias
  const log = state.eventLog;
  // @expect slice
  const copy = log.slice();
  // @expect alias-destructure
  const { decisionLog } = state;
  // @expect spread
  const all = [...decisionLog];
  // @expect arg-pass
  sink(state.eventLog);
  // @expect loop
  for (const r of state.eventLog) count += r.seq;
  // @expect-miss template-literal-code-is-masked
  const msg = `${state.eventLog.slice().length}`;
  // @expect-miss computed-name-built-at-run-time
  const viaKey = (state as unknown as Record<string, EventRecord[]>)["event" + "Log"].slice();
  return count + copy.length + all.length + msg.length + viaKey.length;
}

export function keep(records: readonly EventRecord[]): readonly EventRecord[] {
  // @expect slice
  return records.slice();
}

function helper(xs: readonly unknown[]): unknown[] {
  // @expect-miss unannotated-param-body-no-type-info
  return xs.slice();
}

export function useHelper(state: S): number {
  // @expect arg-pass
  return helper(state.eventLog).length;
}
