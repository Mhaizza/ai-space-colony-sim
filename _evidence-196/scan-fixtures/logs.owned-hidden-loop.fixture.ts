// #196 R3 fixture (design evidence; NOT part of prototype/). appendTickRecordsOwned with a HIDDEN copy done by a
// hand-written index loop into a discarded local array. No Array method is called on the log, so a runtime
// method-wrapping probe (m4) does NOT see it (it only sees push on a small/new array). Expected: the lexical scan
// (m3) FAILs on the loop line; the F1 timing guard is the backstop. Executable by hidden-copy-probe.script.ts.

import type { TickEvent } from "../../prototype/src/simulation/tick.js";
import type { EventRecord, DecisionRecord } from "./logs.owned-clean.fixture.js";

export function appendTickRecordsOwned(
  eventLog: EventRecord[],
  decisionLog: DecisionRecord[],
  tick: number,
  events: readonly TickEvent[],
): void {
  const shadow = new Array<EventRecord>(eventLog.length);
  // @expect loop
  for (let i = 0; i < eventLog.length; i++) shadow[i] = eventLog[i];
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
