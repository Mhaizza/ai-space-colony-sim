// #196 R3 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Boundary of the
// otherFiles allowlist, copying inspection/inspector.ts:127: slice(-limit) is allowed ONLY in the listed function
// (recentEvents). The same operation in an unlisted function FAILs, and a slice on a non-log array is not a finding.

import type { EventLog } from "./logs.owned-clean.fixture.js";

type S = { eventLog: EventLog };

export function recentEvents(state: S, limit: number): EventLog {
  // @expect-allowed slice
  return state.eventLog.slice(-limit);
}

export function dumpEvents(state: S, limit: number): EventLog {
  // @expect slice
  return state.eventLog.slice(-limit);
}

export function notALog(): number[] {
  // @expect-none
  return [1, 2, 3].slice(-2);
}
