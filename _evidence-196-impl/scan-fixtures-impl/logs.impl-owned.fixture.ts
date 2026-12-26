// #196 implementation fixture (m3 evidence; NOT part of prototype/; scanned only, never executed). logs.ts context.
// The F3-a init copy is allowed ONCE per log, outside any loop (createRunOwnedLogs); a second slice is over-count,
// a slice inside a loop is loop-position, and the owned append may push only inside its events loop.

type R = { seq: number };
type Owned = { eventLog: R[]; decisionLog: R[] };

export function createRunOwnedLogs(eventLog: readonly R[], decisionLog: readonly R[]): Owned {
  // @expect-allowed slice
  const e = eventLog.slice();
  // @expect-allowed slice
  const d = decisionLog.slice();
  // @expect slice#over-count
  const again = eventLog.slice();
  void again;
  return { eventLog: e, decisionLog: d };
}

export function appendTickRecordsOwned(owned: Owned, tick: number, events: readonly R[]): void {
  // @expect-allowed loop
  for (const event of events) {
    // @expect-allowed push
    owned.eventLog.push({ seq: event.seq + tick });
  }
  // @expect push#loop-position
  owned.decisionLog.push({ seq: tick });
}
