// M-Records — append-only behavior trace. Two closed, distinct record kinds: EventRecord (one
// per TickEvent tick.ts detects/emits) and DecisionRecord (one per "decision" TickEvent,
// carrying the full DecisionOutcome — composed-weight decomposition and PRNG draw attribution
// already retained by decide.ts, never re-derived here). This module owns record SEMANTICS
// (the types, append rules, trace reconstruction); tick.ts only ever calls into it with events
// it has already produced — it never constructs a record itself.
//
// Append-only: every exported function returns a NEW array with the prior entries preserved in
// order plus the new entry appended — no function here removes, reorders, or mutates an entry.
// `seq` is assigned by append order within each log (0, 1, 2, ...), independent of `tick`
// (multiple records can share a tick; `seq` is what makes ordering within a log deterministic
// and reconstructable).

import type { DecisionOutcome } from "../decision/decide.js";
import type { TickEvent } from "../simulation/tick.js";

/** One recorded TickEvent, with the tick it occurred on and its append-order sequence number. */
export interface EventRecord {
  readonly seq: number;
  readonly tick: number;
  readonly event: TickEvent;
}

export type EventLog = readonly EventRecord[];

/** One recorded decision — the full DecisionOutcome (goal, winningTier, composedWeights, draws). */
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

/** Appends one event record. Pure — returns a new log; `log` is untouched. */
export function appendEvent(log: EventLog, tick: number, event: TickEvent): EventLog {
  return [...log, { seq: log.length, tick, event }];
}

/** Appends every event in `events`, in order, as separate records sharing `tick`. */
export function appendEvents(log: EventLog, tick: number, events: readonly TickEvent[]): EventLog {
  let next = log;
  for (const event of events) {
    next = appendEvent(next, tick, event);
  }
  return next;
}

/** Appends one decision record. Pure — returns a new log; `log` is untouched. */
export function appendDecision(log: DecisionLog, tick: number, outcome: DecisionOutcome): DecisionLog {
  return [...log, { seq: log.length, tick, outcome }];
}

/**
 * Extracts and appends decision records from one tick's events — the "decision" kind already
 * carries the full DecisionOutcome (decide.ts), so this only unwraps and appends; it never
 * re-derives or re-composes anything. A no-op when `events` contains no "decision" entry.
 *
 * Scoped to `log`'s OWN append order (seq starts from `log.length`, independent of any other
 * log). Valid on its own, but do NOT combine its output with a same-tick `appendEvents` call and
 * expect `reconstructTrace` to interleave them correctly — the two logs' seq numbers would come
 * from two different counters and a tie between them is not a true chronology tie. Use
 * `appendTickRecords` for that (tick.ts's actual production path).
 */
export function appendDecisionsFromEvents(log: DecisionLog, tick: number, events: readonly TickEvent[]): DecisionLog {
  let next = log;
  for (const event of events) {
    if (event.kind === "decision") {
      next = appendDecision(next, tick, event.outcome);
    }
  }
  return next;
}

/**
 * Appends one tick's events to BOTH logs in a single pass, sharing ONE seq-numbering space
 * (driven by eventLog's own growth) so a decision record always carries the exact seq its
 * mirrored "decision" TickEvent received in the event log. This is what makes cross-log
 * chronological reconstruction (reconstructTrace) correct: comparing `eventLog` seq to
 * `decisionLog` seq is only meaningful when both come from the same counter. Calling
 * `appendEvents` and `appendDecisionsFromEvents` separately for the same tick does NOT
 * guarantee this — each scopes seq to its own log's append order, so two same-tick records
 * (e.g. a "bootstrap" event and a "decision" event/record both landing at seq 0 in their
 * respective logs) can tie on seq despite one having occurred strictly after the other within
 * the tick, and the tie-break (`kind`) does not know which log's seq 0 came first.
 *
 * Cost (#180): the tick's new records are collected first and each log is copied ONCE per
 * call, not once per event — copying the whole log per event made a run O(events²) (8
 * colonists × 7 days ≈ 283 s). Records, seq values and order are unchanged, so saves stay
 * byte-identical. Still pure: both input logs are left untouched, and a log that gains nothing
 * this tick is returned as the same reference (as before).
 */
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
  for (const event of events) {
    newEventRecords.push({ seq, tick, event });
    if (event.kind === "decision") {
      newDecisionRecords.push({ seq, tick, outcome: event.outcome });
    }
    seq += 1;
  }
  return {
    eventLog: eventLog.concat(newEventRecords),
    decisionLog: newDecisionRecords.length === 0 ? decisionLog : decisionLog.concat(newDecisionRecords),
  };
}

/**
 * Run-owned logs (#196 B-run, design/event-log-copy-performance.md §4 B). INTERNAL to run():
 * never hand this object, or a state built on its arrays, to a caller before the run ends.
 *
 * `createRunOwnedLogs` copies BOTH input logs once, up front and without any condition (F3-a),
 * so the caller's arrays are never written and never aliased by a growing array.
 * `appendTickRecordsOwned` then appends one tick's records IN PLACE, with exactly the records,
 * seq values and order that `appendTickRecords` produces (F3-b′), and copies no old record
 * (F3-b = 0). Counters live on this object, i.e. in the locals of one run() call (§4.1 rule 4).
 */
export interface RunOwnedLogs {
  readonly eventLog: EventRecord[];
  readonly decisionLog: DecisionRecord[];
  /** F3-a: old records written into the owned arrays by the up-front copy. */
  readonly initCopiedEvent: number;
  readonly initCopiedDecision: number;
  /** F3-b′: new records appended so far by appendTickRecordsOwned. */
  appendedEvent: number;
  appendedDecision: number;
}

/** F3-a: one unconditional copy of each input log into a run-owned array. */
export function createRunOwnedLogs(eventLog: EventLog, decisionLog: DecisionLog): RunOwnedLogs {
  const ownedEvents: EventRecord[] = eventLog.slice();
  const ownedDecisions: DecisionRecord[] = decisionLog.slice();
  return {
    eventLog: ownedEvents,
    decisionLog: ownedDecisions,
    initCopiedEvent: ownedEvents.length,
    initCopiedDecision: ownedDecisions.length,
    appendedEvent: 0,
    appendedDecision: 0,
  };
}

/**
 * In-place twin of `appendTickRecords` for run-owned arrays only: same records, same shared seq
 * space, same order; writes only the tick's new records (no old record is read or copied).
 */
export function appendTickRecordsOwned(owned: RunOwnedLogs, tick: number, events: readonly TickEvent[]): void {
  let seq = owned.eventLog.length;
  for (const event of events) {
    owned.eventLog.push({ seq, tick, event });
    owned.appendedEvent += 1;
    if (event.kind === "decision") {
      owned.decisionLog.push({ seq, tick, outcome: event.outcome });
      owned.appendedDecision += 1;
    }
    seq += 1;
  }
}

/** One entry in a reconstructed trace — an event or a decision, tagged so callers can discriminate. */
export type TraceEntry =
  | { readonly kind: "event"; readonly tick: number; readonly seq: number; readonly event: TickEvent }
  | { readonly kind: "decision"; readonly tick: number; readonly seq: number; readonly outcome: DecisionOutcome };

/**
 * Reconstructs a single chronological behavior trace from the two logs (support for
 * reconstructing behavior traces from retained records). Ordered by tick, then by each record's
 * own append-order `seq` — deterministic and pure: identical logs always reconstruct identically.
 * Event and decision records remain independently retrievable (eventLog/decisionLog); this is a
 * read-only merge for inspection, not a third log.
 */
export function reconstructTrace(eventLog: EventLog, decisionLog: DecisionLog): readonly TraceEntry[] {
  const entries: TraceEntry[] = [
    ...eventLog.map((r): TraceEntry => ({ kind: "event", tick: r.tick, seq: r.seq, event: r.event })),
    ...decisionLog.map((r): TraceEntry => ({ kind: "decision", tick: r.tick, seq: r.seq, outcome: r.outcome })),
  ];
  return entries.sort((a, b) => a.tick - b.tick || a.seq - b.seq || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
}
