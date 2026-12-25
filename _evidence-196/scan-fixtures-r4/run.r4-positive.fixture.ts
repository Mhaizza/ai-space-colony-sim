// #196 R4 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R3-1 forms on a log reached through its name (state.eventLog). Nothing here is in otherFiles, so each finding
// must FAIL. Negatives: the same forms on non-log values give no finding. @expect-miss lines are known limits.

import type { EventLog, DecisionLog, EventRecord } from "../scan-fixtures/logs.owned-clean.fixture.js";

type S = { eventLog: EventLog; decisionLog: DecisionLog };

export function exportAll(state: S): number {
  const out: unknown[] = []; // not log-typed, so only the log reads below can be findings
  // @expect-none
  const n = state.eventLog.length;
  // @expect loop
  for (let i = 0; i < n; i++) out.push(state.eventLog[i]);
  // @expect loop
  for (const k in state.decisionLog) out.length += Number(k) * 0;
  // @expect Object.entries
  const pairs = Object.entries(state.eventLog);
  // @expect indirect-call
  out.push.apply(out, state.eventLog as EventRecord[]);
  // @expect loop-index
  let p = 0; while (p < 10) { out.push(state.eventLog[p]); p++; }
  const items = [1, 2, 3];
  // @expect-none
  const m = items.length;
  let total = 0;
  // @expect-none
  for (let i = 0; i < m; i++) total += items[i];
  // @expect-none
  for (const key in { a: 1 }) total += key.length;
  // @expect-none
  total += Object.entries({ a: 1 }).length;
  // @expect-none
  total += Math.max.apply(null, items);
  const at = (i: number) => state.eventLog[i];
  // @expect-miss copy-through-accessor-closure
  for (let i = 0; i < 5; i++) out.push(at(i));
  const it = state.eventLog[Symbol.iterator]();
  // @expect-miss manual-iterator-next-loop
  for (let r = it.next(); !r.done; r = it.next()) out.push(r.value);
  return out.length + pairs.length + total;
}
