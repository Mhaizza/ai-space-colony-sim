// #196 R3 fixture (design evidence; NOT part of prototype/). appendTickRecordsOwned with a HIDDEN, DISCARDED copy:
// the result of eventLog.slice() is never used and the owned arrays keep the same identity and the correct length,
// so an identity/length check (m1) alone cannot see it. Expected: the lexical scan (m3) FAILs on the slice line,
// and the runtime probe (m4) counts the copied elements. Executable by hidden-copy-probe.script.ts.

import type { TickEvent } from "../../prototype/src/simulation/tick.js";
import type { EventRecord, DecisionRecord } from "./logs.owned-clean.fixture.js";

export function appendTickRecordsOwned(
  eventLog: EventRecord[],
  decisionLog: DecisionRecord[],
  tick: number,
  events: readonly TickEvent[],
): void {
  // @expect slice
  eventLog.slice();
  let seq = eventLog.length;
  // @expect-allowed loop
  for (const event of events) {
    // @expect-allowed push
    eventLog.push({ seq, tick, event });
    if (event.kind === "decision") {
      // @expect-allowed push
      decisionLog.push({ seq, tick, outcome: event.outcome });
    }
    seq += 1;
  }
}
