// #196 R3 fixture (design evidence; NOT part of prototype/). Code of prototype/src/records/logs.ts @74965bf
// copied verbatim (doc comments shortened, type-only import paths re-pointed), plus the PROPOSED
// run-owned append appendTickRecordsOwned (F3-b'). Scan context: "logs" (file name logs.*.fixture.ts), so every
// copy-like operation is judged against the per-function allowlist. Expected scan result: PASS.
// Executable: hidden-copy-probe.script.ts imports appendTickRecordsOwned from here.

import type { DecisionOutcome } from "../../prototype/src/decision/decide.js";
import type { TickEvent } from "../../prototype/src/simulation/tick.js";

export interface EventRecord {
  readonly seq: number;
  readonly tick: number;
  readonly event: TickEvent;
}

export type EventLog = readonly EventRecord[];

export interface DecisionRecord {
  readonly seq: number;
  readonly tick: number;
  readonly outcome: DecisionOutcome;
}

export type DecisionLog = readonly DecisionRecord[];

export function createEventLog(): EventLog {
  return [];
}

export function createDecisionLog(): DecisionLog {
  return [];
}

export function appendEvent(log: EventLog, tick: number, event: TickEvent): EventLog {
  // @expect-allowed spread
  return [...log, { seq: log.length, tick, event }];
}

export function appendEvents(log: EventLog, tick: number, events: readonly TickEvent[]): EventLog {
  // @expect-allowed alias
  let next = log;
  // @expect-allowed loop
  for (const event of events) {
    next = appendEvent(next, tick, event);
  }
  return next;
}

export function appendDecision(log: DecisionLog, tick: number, outcome: DecisionOutcome): DecisionLog {
  // @expect-allowed spread
  return [...log, { seq: log.length, tick, outcome }];
}

export function appendDecisionsFromEvents(log: DecisionLog, tick: number, events: readonly TickEvent[]): DecisionLog {
  // @expect-allowed alias
  let next = log;
  // @expect-allowed loop
  for (const event of events) {
    if (event.kind === "decision") {
      next = appendDecision(next, tick, event.outcome);
    }
  }
  return next;
}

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
  return {
    // @expect-allowed concat
    eventLog: eventLog.concat(newEventRecords),
    // @expect-allowed concat
    decisionLog: newDecisionRecords.length === 0 ? decisionLog : decisionLog.concat(newDecisionRecords),
  };
}

export type TraceEntry =
  | { readonly kind: "event"; readonly tick: number; readonly seq: number; readonly event: TickEvent }
  | { readonly kind: "decision"; readonly tick: number; readonly seq: number; readonly outcome: DecisionOutcome };

export function reconstructTrace(eventLog: EventLog, decisionLog: DecisionLog): readonly TraceEntry[] {
  const entries: TraceEntry[] = [
    // @expect-allowed spread
    ...eventLog.map((r): TraceEntry => ({ kind: "event", tick: r.tick, seq: r.seq, event: r.event })),
    // @expect-allowed spread
    ...decisionLog.map((r): TraceEntry => ({ kind: "decision", tick: r.tick, seq: r.seq, outcome: r.outcome })),
  ];
  // @expect-allowed sort
  return entries.sort((a, b) => a.tick - b.tick || a.seq - b.seq || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
}

// PROPOSED (F3-b'): run-owned in-place append. Same records, same seq rule as appendTickRecords, but it pushes
// into arrays owned by one run() call instead of copying the whole log. O(events) per step.
export function appendTickRecordsOwned(
  eventLog: EventRecord[],
  decisionLog: DecisionRecord[],
  tick: number,
  events: readonly TickEvent[],
): void {
  // @expect-none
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
