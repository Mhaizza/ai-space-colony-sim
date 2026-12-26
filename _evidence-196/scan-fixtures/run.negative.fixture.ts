// #196 R3 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// Lines that must NOT produce a finding: length/index reads, identity compares, log names inside comments and
// strings, look-alike identifiers, and the real run.ts pattern events.push(...result.events).

import type { EventLog, DecisionLog } from "./logs.owned-clean.fixture.js";

type S = { eventLog: EventLog; decisionLog: DecisionLog };
type R = { events: readonly unknown[] };

export function negatives(state: S, prev: EventLog, result: R): number {
  const events: unknown[] = [];
  // @expect-none
  const n = state.eventLog.length;
  // @expect-none
  const last = state.eventLog[state.eventLog.length - 1];
  // @expect-none
  const same = state.eventLog === prev;
  // @expect-none
  // eventLog.slice() and [...decisionLog] inside a comment
  // @expect-none
  const s = "eventLog.slice() [...decisionLog]";
  // @expect-none
  events.push(...result.events);
  // @expect-none
  const eventLogLength = [1, 2, 3].slice();
  // @expect-none
  const hasDecisions = state.decisionLog.length > 0;
  return n + (last ? 1 : 0) + (same ? 1 : 0) + s.length + events.length + eventLogLength.length + (hasDecisions ? 1 : 0);
}
