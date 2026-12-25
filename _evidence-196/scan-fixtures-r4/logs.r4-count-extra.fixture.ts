// #196 R4 fixture (design evidence; NOT part of prototype/; scanned only, never executed). logs context.
// R3-5: appendTickRecords as at 74965bf (logs.ts:101-124), plus a SECOND concat of eventLog. The allowlist key
// concat:eventLog allows n=1, so the first concat is allowed and the second one FAILs (over-count). In R3 the
// key alone was checked, so both passed.

import type { TickEvent } from "../../prototype/src/simulation/tick.js";
import type { EventLog, DecisionLog, EventRecord, DecisionRecord } from "../scan-fixtures/logs.owned-clean.fixture.js";

export function appendTickRecords(
  eventLog: EventLog,
  decisionLog: DecisionLog,
  tick: number,
  events: readonly TickEvent[],
): { readonly eventLog: EventLog; readonly decisionLog: DecisionLog } {
  if (events.length === 0) {
    return { eventLog, decisionLog };
  }
  const newEventRecords: EventRecord[] = [];
  const newDecisionRecords: DecisionRecord[] = [];
  let seq = eventLog.length;
  // @expect-allowed loop
  for (const event of events) {
    // @expect-allowed push
    newEventRecords.push({ seq, tick, event });
    if (event.kind === "decision") {
      // @expect-allowed push
      newDecisionRecords.push({ seq, tick, outcome: event.outcome });
    }
    seq += 1;
  }
  // @expect-allowed concat
  const once = eventLog.concat(newEventRecords);
  // @expect concat
  const twice = eventLog.concat(newEventRecords);
  return {
    eventLog: once.length === twice.length ? once : twice,
    // @expect-allowed concat
    decisionLog: newDecisionRecords.length === 0 ? decisionLog : decisionLog.concat(newDecisionRecords),
  };
}
