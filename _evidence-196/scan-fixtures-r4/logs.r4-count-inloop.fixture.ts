// #196 R4 fixture (design evidence; NOT part of prototype/; scanned only, never executed). logs context.
// R3-5: the pre-#180 shape. ONE concat site (n=1 is met), but it sits inside the events loop, so it runs once per
// event and copies the whole log each time. The allowlist pins concat:eventLog to inLoop=false, so it FAILs
// (loop-position). A site count alone would pass it.

import type { TickEvent } from "../../prototype/src/simulation/tick.js";
import type { EventLog, DecisionLog } from "../scan-fixtures/logs.owned-clean.fixture.js";

export function appendTickRecords(
  eventLog: EventLog,
  decisionLog: DecisionLog,
  tick: number,
  events: readonly TickEvent[],
): { readonly eventLog: EventLog; readonly decisionLog: DecisionLog } {
  let seq = eventLog.length;
  let result = { eventLog, decisionLog };
  // @expect-allowed loop
  for (const event of events) {
    // @expect concat
    result = { eventLog: result.eventLog.concat([{ seq, tick, event }]), decisionLog: result.decisionLog };
    seq += 1;
  }
  return result;
}
