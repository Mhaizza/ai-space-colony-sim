// #196 R4 fixture (design evidence; NOT part of prototype/; scanned only, never executed). logs context.
// R3-1: the copy forms the Reviewer found missing in R3 (R-196-R3), each inside the PROPOSED appendTickRecordsOwned.
// None of them is in that function's allowlist, so each must FAIL. Boundary lines must give no finding.
// Lines marked expect-miss are real copies that the R4 lexical heuristic still cannot see; they stay documented
// limits. They copy into `sink` (not log-typed) so that no other rule catches them by accident.

import type { TickEvent } from "../../prototype/src/simulation/tick.js";
import type { EventRecord, DecisionRecord } from "../scan-fixtures/logs.owned-clean.fixture.js";

function cp(a: readonly unknown[], i: number, o: unknown[]): void {
  if (i < a.length) { o[i] = a[i]; cp(a, i + 1, o); }
}

export function appendTickRecordsOwned(
  eventLog: EventRecord[],
  decisionLog: DecisionRecord[],
  tick: number,
  events: readonly TickEvent[],
): void {
  const shadow: EventRecord[] = [];
  const tmp: EventRecord[] = [];
  const sink: unknown[] = [];
  // @expect-none
  const n = eventLog.length;
  // @expect loop
  for (let i = 0; i < n; i++) shadow[i] = eventLog[i];
  // @expect loop
  let j = 0; while (j < n) { j++; }
  // @expect loop
  do { j--; } while (j > 0 && j < eventLog.length);
  // @expect loop-index
  for (let k = 0; k < tick; k++) shadow[k] = eventLog[k];
  // @expect indirect-call
  tmp.push.apply(tmp, eventLog);
  // @expect indirect-call
  Function.prototype.apply.call(Array.prototype.push, tmp, eventLog);
  // @expect loop
  for (const key in eventLog) shadow[Number(key)] = eventLog[Number(key)];
  // @expect Object.entries
  Object.entries(eventLog);
  // @expect Object.keys
  Object.keys(decisionLog);
  // @expect Reflect.ownKeys
  Reflect.ownKeys(eventLog);
  // @expect-none
  const last = eventLog[eventLog.length - 1];
  // @expect-miss recursion-through-unannotated-helper-logs-context-has-no-arg-pass-rule
  cp(eventLog, 0, sink);
  const it = eventLog[Symbol.iterator]();
  // @expect-miss manual-iterator-next-loop
  for (let r = it.next(); !r.done; r = it.next()) sink[sink.length] = r.value;
  const at = (i: number) => eventLog[i];
  // @expect-miss copy-through-accessor-closure
  for (let i = 0; i < tick; i++) sink[i] = at(i);
  // @expect-allowed loop
  for (const event of events) {
    // @expect-allowed push
    eventLog.push({ seq: eventLog.length, tick, event });
    if (event.kind === "decision") {
      // @expect-allowed push
      decisionLog.push({ seq: eventLog.length - 1, tick, outcome: event.outcome });
    }
  }
  void last;
}
