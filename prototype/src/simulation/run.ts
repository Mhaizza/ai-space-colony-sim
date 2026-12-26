// Headless run harness — sets up a Stage 2 simulation and advances it in fixed steps via
// tick.ts. Every colonist in the collection is fully simulated (Stage 2 Slice 6b).
//
// Fixed-step rule (review fix 2, 2026-07-10): tick() only accepts BASE_TICKS_PER_STEP, so
// run() is the only place a larger timeline advances — by calling tick() once per step, never
// by passing a larger delta. This guarantees every fixed simulation step is evaluated and no
// intermediate need-threshold crossing or shift boundary can be skipped by a coarse caller.

import { createClock } from "../core/clock.js";
import { createPrng } from "../core/prng.js";
import { BASE_TICKS_PER_STEP } from "../config/constants.js";
import { createColonist, type ColonistIdentity } from "../colonist/colonist.js";
import type { TraitId } from "../colonist/traits.js";
import { createRelationshipStore, relationshipExtrema, type RelationshipExtrema } from "../colonist/relationships.js";
import { serialize } from "../core/serialization.js";
import { createSocialOfferStore } from "../task/socialOffers.js";
import { createDefaultPolicy } from "../world/policy.js";
import { createWorld } from "../world/world.js";
import { createDecisionLog, createEventLog, createRunOwnedLogs } from "../records/logs.js";
import { countStepCopies } from "./runStepCopies.js";
import { createFreshMemoryBaselines, tickOwned, validateSimulationState, type ColonistRuntime, type SimulationState, type TickEvent } from "./tick.js";

/**
 * Creates a fresh Stage 2 simulation: default station, default policy, seeded PRNG, and a
 * canonically ordered collection (ADR-22 D1) of fully simulated colonists (Stage 2 Slice 6b —
 * every entry, not just the first, is simulated each tick by tick.ts). `colonistId`/`colonistName`
 * plus the optional `roster` are both just colonists to seed; the split is a call-shape
 * convenience only — both paths produce identical runtime containers.
 */
export function createInitialState(
  seed: number,
  colonistId: string,
  colonistName: string,
  skills: readonly string[] = [],
  baseTraits: readonly TraitId[] = [],
  roster: readonly ColonistIdentity[] = [],
): SimulationState {
  // ADR-22 D1: one canonically ordered colonist collection, sorted at creation (the collection
  // itself carries no notion of "which one is primary" — every entry is simulated).
  const runtimes: ColonistRuntime[] = [
    freshRuntime(createColonist(colonistId, colonistName, skills, baseTraits)),
    ...roster.map((entry) => freshRuntime(createColonist(entry.id, entry.name, entry.skills, entry.baseTraits))),
  ].sort((a, b) => (a.colonist.identity.id < b.colonist.identity.id ? -1 : a.colonist.identity.id > b.colonist.identity.id ? 1 : 0));
  const state: SimulationState = {
    clock: createClock(),
    world: createWorld(),
    policy: createDefaultPolicy(),
    colonists: runtimes,
    prng: createPrng(seed),
    hasBootstrapped: false,
    eventLog: createEventLog(),
    decisionLog: createDecisionLog(),
    relationships: createRelationshipStore(),
    socialOffers: createSocialOfferStore(),
  };
  validateSimulationState(state);
  return state;
}

/** A fresh, inert runtime container for a newly created colonist: no execution, fresh baselines. */
export function freshRuntime(colonist: ColonistRuntime["colonist"]): ColonistRuntime {
  return {
    colonist,
    execution: null,
    suspendedExecution: null,
    ...createFreshMemoryBaselines(),
  };
}

/** The full result of a headless run: final state plus the concatenated event trace across every tick. */
export interface RunResult {
  readonly finalState: SimulationState;
  readonly events: readonly TickEvent[];
}

// --- #196 H1 observer (design/event-log-copy-performance.md §4.1). Every projection is a NEW
// object built inside run(); none holds a state, a log, a log record, the relationship store,
// the prng or any object reachable from the state. Events are structuredClone'd. ---

/** Once, before the first step. Numbers only. */
export interface RunStartProjection {
  /** L₀ of each log: `initial.eventLog.length` / `initial.decisionLog.length`. */
  readonly initialEventLogLength: number;
  readonly initialDecisionLogLength: number;
  /** F3-a: records written by the up-front copy (L₀ when totalTicks > 0, 0 when totalTicks === 0). */
  readonly initCopiedEvent: number;
  readonly initCopiedDecision: number;
  /** New run-owned arrays made by the up-front copy: 2 when totalTicks > 0 (even for empty logs), 0 when totalTicks === 0. */
  readonly initOwnedArrays: number;
  /** Whether observer.now was called to time the copy (owner ruling A: only when a log is non-empty). */
  readonly initTimed: boolean;
  /**
   * Wall time of the up-front copy (observer.now). null without `now` or when totalTicks === 0;
   * 0 without a clock call when both of `initial`'s logs are empty (owner ruling A, 26 Dec 16:53).
   */
  readonly initMs: number | null;
}

/** After every step. */
export interface StepProjection {
  /** clock.tick after the step. */
  readonly tick: number;
  /** world.foodStock after the step. */
  readonly foodStock: number;
  /** structuredClone of the step's events: new objects, same order. */
  readonly events: readonly TickEvent[];
}

/** After the step where clock.tick % boundaryTicks === 0, after that step's onStep. */
export interface BoundaryProjection {
  readonly tick: number;
  readonly foodStock: number;
  /** Lengths only, never the arrays. */
  readonly eventLogLength: number;
  readonly decisionLogLength: number;
  readonly relationshipExtrema: RelationshipExtrema;
  /** UTF-8 bytes of serialize(state), computed inside run(); null unless measureSaveBytes. */
  readonly saveBytes: number | null;
}

/** Once, after the last step: the F3 counters of this run() call (m1 identity/length rule). */
export interface RunCopyStats {
  readonly steps: number;
  /** F3-a */
  readonly initCopiedEvent: number;
  readonly initCopiedDecision: number;
  /** New run-owned arrays made up front (2 for totalTicks > 0, also for empty logs). */
  readonly initOwnedArrays: number;
  /** F3-b: old records found in a different array after a step (identity/length rule), summed / max per step. */
  readonly stepCopiedEvent: number;
  readonly stepCopiedDecision: number;
  readonly maxStepCopiedEvent: number;
  readonly maxStepCopiedDecision: number;
  /** F3-b′: new records, by the identity/length rule and by the owned append's own counter. */
  readonly appendedEvent: number;
  readonly appendedDecision: number;
  readonly ownedAppendedEvent: number;
  readonly ownedAppendedDecision: number;
  /** Events / decision events the steps produced (what F3-b′ must equal). */
  readonly stepEvents: number;
  readonly stepDecisionEvents: number;
  /** Steps whose length growth differed from the step's (decision) events. */
  readonly appendMismatchSteps: number;
  /**
   * Steps after which a log was a different array object than before, by identity alone, so an
   * empty array replaced by another empty array counts too (one live owned array per log: 0).
   */
  readonly ownedArrayChanges: number;
  /** F3-c: event objects deep-copied for onStep (reported, not gated). */
  readonly projectionCopied: number;
  /** F3-d: serialize() calls made for BoundaryProjection.saveBytes (reported, not gated). */
  readonly boundarySerializeCalls: number;
}

/** Optional observer of one run() call. The return values of its callbacks are ignored. */
export interface RunObserver {
  readonly onRunStart?: (p: RunStartProjection) => void;
  readonly onStep?: (p: StepProjection) => void;
  /** Boundary period in ticks (the #177 harness passes TICKS_PER_DAY). Required for onBoundary. */
  readonly boundaryTicks?: number;
  readonly measureSaveBytes?: boolean;
  readonly onBoundary?: (p: BoundaryProjection) => void;
  readonly onRunEnd?: (stats: RunCopyStats) => void;
  /** Millisecond clock, used only to time the up-front copy (initMs), and only when a log is non-empty. */
  readonly now?: () => number;
}

const UTF8 = new TextEncoder();

/**
 * Advances `initial` by `totalTicks` in-game ticks, calling tick() exactly once per
 * BASE_TICKS_PER_STEP — never with a larger delta, so every fixed step (and everything it
 * might trigger) is evaluated. Pure with respect to `initial` — never mutates it.
 *
 * #196 B-run (design/event-log-copy-performance.md §4 B): when totalTicks > 0, both of
 * `initial`'s logs are copied ONCE into run-owned arrays before the first step, without any
 * condition; every step then appends its records in place (tickOwned), so no old record is
 * copied again. Intermediate states never leave this function; only the final state (and the
 * events) are returned. totalTicks === 0 returns `initial` itself with no copy. The records,
 * their order and the save bytes are the same as the public tick() path.
 *
 * `observer` (H1, §4.1) is optional; without it no projection is built.
 */
export function run(initial: SimulationState, totalTicks: number, observer?: RunObserver): RunResult {
  if (!Number.isInteger(totalTicks) || totalTicks < 0) {
    throw new Error(`totalTicks must be a non-negative integer, got ${totalTicks}`);
  }
  if (totalTicks % BASE_TICKS_PER_STEP !== 0) {
    throw new Error(`totalTicks must be a whole multiple of BASE_TICKS_PER_STEP (${BASE_TICKS_PER_STEP}), got ${totalTicks}`);
  }
  const boundaryTicks = observer?.boundaryTicks;
  if (boundaryTicks !== undefined && (!Number.isInteger(boundaryTicks) || boundaryTicks <= 0)) {
    throw new Error(`observer.boundaryTicks must be a positive integer, got ${String(boundaryTicks)}`);
  }

  if (totalTicks === 0) {
    observer?.onRunStart?.({
      initialEventLogLength: initial.eventLog.length,
      initialDecisionLogLength: initial.decisionLog.length,
      initCopiedEvent: 0,
      initCopiedDecision: 0,
      initOwnedArrays: 0,
      initTimed: false,
      initMs: null,
    });
    observer?.onRunEnd?.(emptyStats());
    return { finalState: initial, events: [] };
  }

  // Owner ruling 26 Dec 2026 16:53 ICT (option A, design §4.1 rule 6): the up-front copy is ALWAYS
  // made (two new run-owned arrays, never an alias, even for empty logs), but it is timed only when
  // at least one log is non-empty. With both logs empty and a clock, initMs = 0 without calling it;
  // without a clock, initMs stays null.
  const now = observer?.now;
  const timeInit = now !== undefined && (initial.eventLog.length !== 0 || initial.decisionLog.length !== 0);
  const copyStarted = timeInit ? now() : undefined;
  const owned = createRunOwnedLogs(initial.eventLog, initial.decisionLog);
  const initMs = now === undefined ? null : copyStarted === undefined ? 0 : now() - copyStarted;
  const initOwnedArrays =
    (owned.eventLog !== initial.eventLog ? 1 : 0) + (owned.decisionLog !== initial.decisionLog ? 1 : 0);
  let state: SimulationState = { ...initial, eventLog: owned.eventLog, decisionLog: owned.decisionLog };
  observer?.onRunStart?.({
    initialEventLogLength: owned.initCopiedEvent,
    initialDecisionLogLength: owned.initCopiedDecision,
    initCopiedEvent: owned.initCopiedEvent,
    initCopiedDecision: owned.initCopiedDecision,
    initOwnedArrays,
    initTimed: copyStarted !== undefined,
    initMs,
  });

  const onStep = observer?.onStep;
  const onBoundary = boundaryTicks === undefined ? undefined : observer?.onBoundary;
  const measureSaveBytes = observer?.measureSaveBytes === true;
  let stepCopiedEvent = 0;
  let stepCopiedDecision = 0;
  let maxStepCopiedEvent = 0;
  let maxStepCopiedDecision = 0;
  let appendedEvent = 0;
  let appendedDecision = 0;
  let stepEvents = 0;
  let stepDecisionEvents = 0;
  let appendMismatchSteps = 0;
  let ownedArrayChanges = 0;
  let projectionCopied = 0;
  let boundarySerializeCalls = 0;

  const events: TickEvent[] = [];
  const steps = totalTicks / BASE_TICKS_PER_STEP;
  for (let i = 0; i < steps; i++) {
    const inEvent = state.eventLog;
    const inDecision = state.decisionLog;
    const lengthEvent = inEvent.length;
    const lengthDecision = inDecision.length;
    const result = tickOwned(state, BASE_TICKS_PER_STEP, owned);
    state = result.state;

    // m1: identity/length rule (same rule as the §2.4 probe, independent of the copy method).
    // ownedArrayChanges counts an identity change of either array directly, also of an EMPTY array
    // (F3 §5.1: the same array object on every step); the copy counts keep the length rule.
    const sameEvent = state.eventLog === inEvent;
    const sameDecision = state.decisionLog === inDecision;
    const { copiedEvent, copiedDecision, arrayChanged } = countStepCopies(sameEvent, sameDecision, lengthEvent, lengthDecision);
    if (arrayChanged) ownedArrayChanges++;
    stepCopiedEvent += copiedEvent;
    stepCopiedDecision += copiedDecision;
    if (copiedEvent > maxStepCopiedEvent) maxStepCopiedEvent = copiedEvent;
    if (copiedDecision > maxStepCopiedDecision) maxStepCopiedDecision = copiedDecision;
    const grownEvent = state.eventLog.length - lengthEvent;
    const grownDecision = state.decisionLog.length - lengthDecision;
    appendedEvent += grownEvent;
    appendedDecision += grownDecision;
    let decisionsThisStep = 0;
    for (const event of result.events) if (event.kind === "decision") decisionsThisStep++;
    stepEvents += result.events.length;
    stepDecisionEvents += decisionsThisStep;
    if (grownEvent !== result.events.length || grownDecision !== decisionsThisStep) appendMismatchSteps++;

    events.push(...result.events);

    if (onStep !== undefined) {
      projectionCopied += result.events.length;
      onStep({ tick: state.clock.tick, foodStock: state.world.foodStock, events: structuredClone(result.events) });
    }
    if (onBoundary !== undefined && boundaryTicks !== undefined && state.clock.tick % boundaryTicks === 0) {
      let saveBytes: number | null = null;
      if (measureSaveBytes) {
        boundarySerializeCalls++;
        saveBytes = measureBoundarySaveBytes(state);
      }
      onBoundary({
        tick: state.clock.tick,
        foodStock: state.world.foodStock,
        eventLogLength: state.eventLog.length,
        decisionLogLength: state.decisionLog.length,
        relationshipExtrema: relationshipExtrema(state.relationships),
        saveBytes,
      });
    }
  }

  observer?.onRunEnd?.({
    steps,
    initCopiedEvent: owned.initCopiedEvent,
    initCopiedDecision: owned.initCopiedDecision,
    initOwnedArrays,
    stepCopiedEvent,
    stepCopiedDecision,
    maxStepCopiedEvent,
    maxStepCopiedDecision,
    appendedEvent,
    appendedDecision,
    ownedAppendedEvent: owned.appendedEvent,
    ownedAppendedDecision: owned.appendedDecision,
    stepEvents,
    stepDecisionEvents,
    appendMismatchSteps,
    ownedArrayChanges,
    projectionCopied,
    boundarySerializeCalls,
  });
  return { finalState: state, events };
}

/**
 * H1 opt-in saveBytes (§4.1 rule 1): the ONE serialize(state) site reachable from run(), called only
 * at a boundary step and only when observer.measureSaveBytes is true. F3-d: serialize reads both logs
 * (O(L)) once per boundary, outside the timed steps of the #177 harness (reported, not gated).
 */
function measureBoundarySaveBytes(state: SimulationState): number {
  return UTF8.encode(serialize(state)).length;
}

function emptyStats(): RunCopyStats {
  return {
    steps: 0,
    initCopiedEvent: 0,
    initCopiedDecision: 0,
    initOwnedArrays: 0,
    stepCopiedEvent: 0,
    stepCopiedDecision: 0,
    maxStepCopiedEvent: 0,
    maxStepCopiedDecision: 0,
    appendedEvent: 0,
    appendedDecision: 0,
    ownedAppendedEvent: 0,
    ownedAppendedDecision: 0,
    stepEvents: 0,
    stepDecisionEvents: 0,
    appendMismatchSteps: 0,
    ownedArrayChanges: 0,
    projectionCopied: 0,
    boundarySerializeCalls: 0,
  };
}
