// #196 R5 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R4-3: otherFiles entries now pin inLoop. recentEvents is allowed ONE slice(-limit) outside any loop (as in
// inspection/inspector.ts:127). Here that one slice is moved INTO a loop: the count n = 1 is still met, but the site
// runs once per iteration, so it FAILs loop-position. recentDecisions keeps its slice outside a loop (allowed).

import type { EventLog, DecisionLog } from "../scan-fixtures/logs.owned-clean.fixture.js";

type S = { eventLog: EventLog; decisionLog: DecisionLog };

export function recentEvents(state: S, limit: number): number {
  let total = 0;
  for (let i = 0; i < 3; i++) {
    // @expect slice#loop-position
    total += state.eventLog.slice(-limit).length;
  }
  return total;
}

export function recentDecisions(state: S, limit: number): DecisionLog {
  // @expect-allowed slice
  return state.decisionLog.slice(-limit);
}
