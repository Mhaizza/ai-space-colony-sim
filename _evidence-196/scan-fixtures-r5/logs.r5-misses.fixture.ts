// #196 R5 fixture (design evidence; NOT part of prototype/; scanned only, never executed). logs context.
// R4-2: real copies of a log, inside the PROPOSED appendTickRecordsOwned, that the R5 lexical heuristic does NOT see.
// Each is a marked miss, so the limit is shown, not hidden. They copy into `sink` (not log-typed, and written by
// index, never by a method) so that no other rule catches them by accident. The push-only append is allowed.

import type { TickEvent } from "../../prototype/src/simulation/tick.js";
import type { EventRecord, DecisionRecord } from "../scan-fixtures/logs.owned-clean.fixture.js";

export function appendTickRecordsOwned(
  eventLog: EventRecord[],
  decisionLog: DecisionRecord[],
  tick: number,
  events: readonly TickEvent[],
): void {
  const sink: unknown[] = [];
  // @expect-miss at-read-in-loop-with-non-length-bound
  for (let k = 0; k < tick; k++) sink[k] = eventLog.at(k);
  // @expect-miss optional-chain-element-read-in-loop
  for (let k = 0; k < tick; k++) sink[k] = eventLog?.[k];
  // @expect-miss json-stringify-of-log-in-logs-context
  sink[0] = JSON.stringify(eventLog);
  let q = 0;
  // @expect-miss do-without-braces
  do sink[q] = eventLog[q++]; while (q < tick);
  const { slice } = Array.prototype;
  // @expect-miss destructured-prototype-method-call
  sink[1] = slice.call(eventLog);
  // @expect-miss iterable-constructor-copy
  sink[2] = new Set(eventLog);
  // @expect-miss object-getOwnPropertyDescriptors
  sink[3] = Object.getOwnPropertyDescriptors(eventLog);
  // @expect-miss parenthesised-method-reference-call
  sink[4] = (0, eventLog.slice)();
  // @expect-allowed loop
  for (const event of events) {
    // @expect-allowed push
    eventLog.push({ seq: eventLog.length, tick, event });
    if (event.kind === "decision") {
      // @expect-allowed push
      decisionLog.push({ seq: eventLog.length - 1, tick, outcome: event.outcome });
    }
  }
}
