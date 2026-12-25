// #196 R4 fixture (design evidence; NOT part of prototype/; scanned only, never executed). logs context.
// Boundary for R3-1 and R3-5: a clean owned append written with an INDEX loop over the step's events (not a log).
// The cached length of `events` bounds the loop, so it is loop:events (allowed, n=1, outside any loop), and the two
// pushes are the allowed in-loop appends. Reading the last record outside a loop is not a finding.

import type { TickEvent } from "../../prototype/src/simulation/tick.js";
import type { EventRecord, DecisionRecord } from "../scan-fixtures/logs.owned-clean.fixture.js";

export function appendTickRecordsOwned(
  eventLog: EventRecord[],
  decisionLog: DecisionRecord[],
  tick: number,
  events: readonly TickEvent[],
): void {
  // @expect-none
  const count = events.length;
  // @expect-allowed loop
  for (let i = 0; i < count; i++) {
    const event = events[i];
    // @expect-allowed push
    eventLog.push({ seq: eventLog.length, tick, event });
    if (event.kind === "decision") {
      // @expect-allowed push
      decisionLog.push({ seq: eventLog.length - 1, tick, outcome: event.outcome });
    }
  }
  // @expect-none
  const last = eventLog[eventLog.length - 1];
  void last;
}
