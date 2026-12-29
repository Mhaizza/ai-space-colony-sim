// #196 R4 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R3-5 for otherFiles: recentEvents is allowed ONE slice:eventLog (n=1), as in inspection/inspector.ts:127.
// A second slice in the same function FAILs (over-count).

import type { EventLog } from "../scan-fixtures/logs.owned-clean.fixture.js";

type S = { eventLog: EventLog };

export function recentEvents(state: S, limit: number): EventLog {
  // @expect-allowed slice
  const a = state.eventLog.slice(-limit);
  // @expect slice
  const b = state.eventLog.slice(-limit);
  return a.length >= b.length ? a : b;
}
