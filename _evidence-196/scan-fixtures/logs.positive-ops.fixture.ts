// #196 R3 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Every copy-like
// operation the R3 scan knows, each placed inside the PROPOSED appendTickRecordsOwned of a logs-context file
// (same shape as logs.owned-clean.fixture.ts). None of them is in that function's allowlist, so each line must
// FAIL. Also boundary lines (slice(-5) is O(5) but still FAILs here: logs.ts allows only listed operations) and
// known misses (@expect-miss) so the lexical limit is shown, not hidden. In the logs context a copy through a
// computed name IS caught (every receiver counts); only code inside a template literal ${} is missed.

import type { TickEvent } from "../../prototype/src/simulation/tick.js";
import type { EventRecord, DecisionRecord } from "./logs.owned-clean.fixture.js";

export function appendTickRecordsOwned(
  eventLog: EventRecord[],
  decisionLog: DecisionRecord[],
  tick: number,
  events: readonly TickEvent[],
): void {
  const out: EventRecord[] = [];
  // @expect toSpliced
  eventLog.toSpliced(0, 0);
  // @expect toSorted
  eventLog.toSorted((a, b) => a.seq - b.seq);
  // @expect toReversed
  eventLog.toReversed();
  // @expect with
  eventLog.with(0, eventLog[0]);
  // @expect Object.assign
  Object.assign([], eventLog);
  // @expect indirect-call
  Array.prototype.slice.call(eventLog);
  // @expect indirect-call
  Reflect.apply(Array.prototype.slice, decisionLog, []);
  // @expect indirect-call
  [].slice.call(eventLog);
  // @expect Array.from
  Array.from(eventLog);
  // @expect spread
  const spreadCopy = [...eventLog];
  // @expect map
  eventLog.map((r) => r);
  // @expect filter
  eventLog.filter(() => true);
  // @expect flatMap
  eventLog.flatMap((r) => [r]);
  // @expect concat
  decisionLog.concat([]);
  // @expect structuredClone
  structuredClone(eventLog);
  // @expect JSON.parse(JSON.stringify)
  JSON.parse(JSON.stringify(eventLog));
  // @expect reduce
  eventLog.reduce((a, r) => (a.push(r), a), [] as EventRecord[]);
  // @expect forEach
  eventLog.forEach((r) => out.push(r));
  // @expect loop
  for (const r of eventLog) out.push(r);
  // @expect loop
  let i = 0; while (i < decisionLog.length) { i++; }
  // @expect computed-call
  eventLog["slice"]();
  // @expect alias
  const alias = eventLog;
  // @expect slice
  alias.slice();
  // @expect slice
  eventLog.slice(-5);
  // @expect-miss template-literal-code-is-masked
  const msg = `${[...eventLog].length}`;
  // @expect slice
  const viaKey = (globalThis as unknown as Record<string, EventRecord[]>)["event" + "Log"].slice();
  // @expect-none
  const n = eventLog.length;
  // @expect-none
  const last = eventLog[eventLog.length - 1];
  void spreadCopy; void msg; void viaKey; void n; void last; void tick; void events;
}
