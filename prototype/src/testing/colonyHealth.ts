// Stage 3 Slice 1 (#177) — long-run colony health harness. MEASUREMENT ONLY.
//
// Runs a colony with the real tick() for whole in-game days and counts what happened each day.
// It never changes simulation state, tuning or the save format: it reads TickEvents, the
// relationship store and world.foodStock, and (optionally) the serialized save's size.
//
// Wall time is not read here. The simulation core is pure, so a caller that wants timing passes
// a clock (`now`) in; tests that assert on results leave it out, because wall time is not
// deterministic and must never gate a test.
//
// Conflict numbers (confrontations, hostile/fractured directions, affinity extremes) are
// pre-C2 measurements: #176 C1 is on main, C2 waits for ADR-26. They describe the current
// build and are not calibration targets — do not tune against them.

import { TICKS_PER_DAY } from "../config/constants.js";
import { deserialize, serialize } from "../core/serialization.js";
import { verifyReplay, type ReplayResult } from "../replay/replay.js";
import { run, type RunCopyStats, type RunObserver } from "../simulation/run.js";
import type { SimulationState } from "../simulation/tick.js";
import { createColonyState } from "./colonyFixture.js";

/** Counts for one in-game day: clock ticks ((day - 1) * TICKS_PER_DAY, day * TICKS_PER_DAY]. */
export interface DayHealth {
  readonly day: number;
  /** "fed" = food above 0 all day; "foodOut" = 0 all day; "transition" = food reached 0 during this day. */
  readonly foodPhase: "fed" | "transition" | "foodOut";
  readonly foodStockAtDayEnd: number;
  readonly events: number;
  readonly decisions: number;
  readonly higherPriorityConditions: number;
  readonly suspensionOverflows: number;
  readonly blockages: number;
  readonly completions: number;
  readonly socialOffersCreated: number;
  readonly socialOffersResolved: number;
  readonly socialOffersAccepted: number;
  /** pre-C2 — not a tuning target. */
  readonly confrontations: number;
  /** pre-C2 — distinct canonical pairs that had at least one Confrontation today. */
  readonly pairsConfronting: number;
  /** Pair records in the relationship store at day end. */
  readonly pairsWithRecord: number;
  /** pre-C2 — lowest / highest directional affinity over all pair records at day end (0 when there are none). */
  readonly minAffinity: number;
  readonly maxAffinity: number;
  /** pre-C2 — directions at day end whose derived state is hostile or fractured. */
  readonly hostileOrFracturedDirections: number;
  /** Retained records at day end (both logs are append-only, so these only grow). */
  readonly eventLogRecords: number;
  readonly decisionLogRecords: number;
  /** UTF-8 bytes of serialize(state) at day end; null unless `measureSaveEachDay`. */
  readonly saveBytes: number | null;
  /** Wall-clock milliseconds to simulate this day (excludes the save measurement); null without `now`. */
  readonly wallMs: number | null;
}

export interface ColonyHealthOptions {
  readonly days: number;
  /** Serialize at each day end and record its size. Costs one serialize() per day. */
  readonly measureSaveEachDay?: boolean;
  /** Millisecond clock for wall time (e.g. performance.now). Leave out in assertions. */
  readonly now?: () => number;
}

export interface ColonyHealthRun {
  readonly colonists: number;
  readonly days: readonly DayHealth[];
  /** First clock tick at whose end world.foodStock is 0; null if food never ran out. */
  readonly foodOutTick: number | null;
  readonly finalState: SimulationState;
  /** #196 H1: ms run() spent on its one up-front copy of both logs; null without `now`. Counted inside day 1's wallMs too. */
  readonly initMs: number | null;
  /** #196 H1: run()'s copy counters (F3); measurement only. */
  readonly copyStats: RunCopyStats | null;
}

const UTF8 = new TextEncoder();

/** UTF-8 byte length of a save string. */
export function saveByteLength(save: string): number {
  return UTF8.encode(save).length;
}

type DayCounts = {
  events: number; decisions: number; higherPriorityConditions: number; suspensionOverflows: number; blockages: number;
  completions: number; socialOffersCreated: number; socialOffersResolved: number; socialOffersAccepted: number; confrontations: number;
};

function emptyDayCounts(): DayCounts {
  return {
    events: 0, decisions: 0, higherPriorityConditions: 0, suspensionOverflows: 0, blockages: 0, completions: 0,
    socialOffersCreated: 0, socialOffersResolved: 0, socialOffersAccepted: 0, confrontations: 0,
  };
}

/**
 * Runs `initial` forward `days` whole in-game days and returns per-day counts. #196 H1
 * (design/event-log-copy-performance.md §4.1): ONE run() call with an observer, so both logs are
 * copied once up front (B-run) instead of once per tick. The observer sees only detached
 * projections (clock, food, cloned events per step; plain numbers per day), never the state or a
 * log. Pure with respect to `initial`. The final state is run(initial, days * TICKS_PER_DAY).finalState.
 *
 * wallMs (§4.1 rule 6): a day starts with now() just before run() (day 1) or as the last statement
 * of the previous onBoundary, and ends with now() as the first statement of the day-end onStep.
 * The relationship extrema and the optional save size are computed inside run() between that
 * onStep and onBoundary, so they stay outside wallMs. Day 1 also holds run()'s up-front log copy,
 * which run() times on its own (`initMs`, reported separately and not subtracted).
 */
export function runColonyHealth(initial: SimulationState, options: ColonyHealthOptions): ColonyHealthRun {
  const { days, measureSaveEachDay = false, now } = options;
  if (!Number.isInteger(days) || days < 1) throw new Error(`days must be a positive integer, got ${String(days)}`);
  if (initial.clock.tick % TICKS_PER_DAY !== 0) {
    throw new Error(`runColonyHealth starts on a day boundary; clock.tick ${initial.clock.tick} is not a multiple of ${TICKS_PER_DAY}`);
  }
  const startDay = initial.clock.tick / TICKS_PER_DAY;
  let foodOutTick: number | null = initial.world.foodStock === 0 ? initial.clock.tick : null;
  const out: DayHealth[] = [];
  let d = 1;
  let fedAtStart = initial.world.foodStock > 0;
  let counts = emptyDayCounts();
  let confrontingPairs = new Set<string>();
  let started: number | undefined;
  let ended: number | undefined;
  let initMs: number | null = null;
  let copyStats: RunCopyStats | null = null;

  const observer: RunObserver = {
    boundaryTicks: TICKS_PER_DAY,
    measureSaveBytes: measureSaveEachDay,
    ...(now === undefined ? {} : { now }),
    onRunStart: (p) => {
      initMs = p.initMs;
    },
    onStep: (p) => {
      if (p.tick % TICKS_PER_DAY === 0) ended = now?.();
      if (foodOutTick === null && p.foodStock === 0) foodOutTick = p.tick;
      for (const event of p.events) {
        counts.events++;
        switch (event.kind) {
          case "decision": counts.decisions++; break;
          case "higherPriorityCondition": counts.higherPriorityConditions++; break;
          case "suspensionOverflow": counts.suspensionOverflows++; break;
          case "blockage": counts.blockages++; break;
          case "completion": counts.completions++; break;
          case "socialOfferCreated": counts.socialOffersCreated++; break;
          case "socialOfferResolved":
            counts.socialOffersResolved++;
            if (event.status === "accepted") counts.socialOffersAccepted++;
            break;
          case "confrontationOccurred": {
            counts.confrontations++;
            const [a, b] = event.colonistAId < event.colonistBId ? [event.colonistAId, event.colonistBId] : [event.colonistBId, event.colonistAId];
            confrontingPairs.add(`${a}|${b}`);
            break;
          }
          default: break;
        }
      }
    },
    onBoundary: (p) => {
      const wallMs = started === undefined || ended === undefined ? null : ended - started;
      const fedAtEnd = p.foodStock > 0;
      out.push({
        day: startDay + d,
        foodPhase: fedAtEnd ? "fed" : fedAtStart ? "transition" : "foodOut",
        foodStockAtDayEnd: p.foodStock,
        ...counts,
        pairsConfronting: confrontingPairs.size,
        pairsWithRecord: p.relationshipExtrema.pairs,
        minAffinity: p.relationshipExtrema.minAffinity,
        maxAffinity: p.relationshipExtrema.maxAffinity,
        hostileOrFracturedDirections: p.relationshipExtrema.hostileOrFracturedDirections,
        eventLogRecords: p.eventLogLength,
        decisionLogRecords: p.decisionLogLength,
        saveBytes: p.saveBytes,
        wallMs,
      });
      d++;
      fedAtStart = fedAtEnd;
      counts = emptyDayCounts();
      confrontingPairs = new Set<string>();
      ended = undefined;
      started = now?.();
    },
    onRunEnd: (stats) => {
      copyStats = stats;
    },
  };

  started = now?.();
  const result = run(initial, days * TICKS_PER_DAY, observer);
  return { colonists: initial.colonists.length, days: out, foodOutTick, finalState: result.finalState, initMs, copyStats };
}

/** Per-colonist-per-day means over a set of days; null when the set is empty. */
export interface PhaseSummary {
  readonly days: number;
  readonly decisionsPerColonistDay: number;
  readonly eventsPerColonistDay: number;
  readonly higherPriorityConditionsPerColonistDay: number;
  readonly suspensionOverflowsPerColonistDay: number;
  /** pre-C2 — not a tuning target. */
  readonly confrontationsPerColonistDay: number;
  readonly wallMsPerDay: number | null;
}

function summarize(days: readonly DayHealth[], colonists: number): PhaseSummary | null {
  if (days.length === 0) return null;
  const per = (pick: (d: DayHealth) => number): number => days.reduce((s, d) => s + pick(d), 0) / (days.length * colonists);
  const walls = days.map((d) => d.wallMs);
  return {
    days: days.length,
    decisionsPerColonistDay: per((d) => d.decisions),
    eventsPerColonistDay: per((d) => d.events),
    higherPriorityConditionsPerColonistDay: per((d) => d.higherPriorityConditions),
    suspensionOverflowsPerColonistDay: per((d) => d.suspensionOverflows),
    confrontationsPerColonistDay: per((d) => d.confrontations),
    wallMsPerDay: walls.every((w): w is number => w !== null) ? walls.reduce((s, w) => s + w, 0) / walls.length : null,
  };
}

/**
 * Splits a run at the food-out point: whole days with food, whole days without, and the one
 * transition day (if any) reported separately so it is never averaged into either side.
 */
export function summarizeByFoodPhase(run: ColonyHealthRun): {
  readonly fed: PhaseSummary | null;
  readonly transition: DayHealth | null;
  readonly foodOut: PhaseSummary | null;
} {
  return {
    fed: summarize(run.days.filter((d) => d.foodPhase === "fed"), run.colonists),
    transition: run.days.find((d) => d.foodPhase === "transition") ?? null,
    foodOut: summarize(run.days.filter((d) => d.foodPhase === "foodOut"), run.colonists),
  };
}

/** Result of the five determinism checks for one fixture colony, seed and length. */
export interface DeterminismReport {
  readonly colonists: number;
  readonly seed: number;
  readonly days: number;
  /** Two independent runs from the same seed give byte-identical saves. */
  readonly doubleRunIdentical: boolean;
  /** serialize(deserialize(save)) === save at the end of the run. */
  readonly saveRoundTripStable: boolean;
  /** verifyReplay(initial, final): traces and terminal state match a fresh replay. */
  readonly replay: ReplayResult;
  /** Feeding the roster in reverse order gives the same save (ADR-22 D1 canonical order). */
  readonly rosterOrderIndependent: boolean;
  /** Save at the end of `loadAtDay`, load, run the remaining days: same save as never stopping. */
  readonly saveLoadContinuationIdentical: boolean;
  readonly loadAtDay: number;
  /** UTF-8 bytes of the final save. */
  readonly finalSaveBytes: number;
}

/**
 * Runs the fixed colony four times (twice in id order, once reversed, once split by a
 * save/load at `loadAtDay`) plus one replay, and reports each check. Deterministic: no clock.
 * `reference` lets a caller that already ran the colony pass that run in, saving one run.
 */
export function checkColonyDeterminism(
  seed: number,
  size: number,
  days: number,
  loadAtDay: number,
  reference?: SimulationState,
): DeterminismReport {
  if (!Number.isInteger(loadAtDay) || loadAtDay < 1 || loadAtDay >= days) {
    throw new Error(`loadAtDay must be an integer from 1 to days - 1, got ${String(loadAtDay)}`);
  }
  const ticks = days * TICKS_PER_DAY;
  const initial = createColonyState(seed, size);
  const first = reference ?? run(initial, ticks).finalState;
  if (first.clock.tick !== ticks) throw new Error(`reference run is at tick ${first.clock.tick}, expected ${ticks}`);
  const save = serialize(first);
  const second = serialize(run(createColonyState(seed, size), ticks).finalState);
  const reversed = serialize(run(createColonyState(seed, size, "reversed"), ticks).finalState);
  const midSave = serialize(run(createColonyState(seed, size), loadAtDay * TICKS_PER_DAY).finalState);
  const continued = serialize(run(deserialize(midSave), (days - loadAtDay) * TICKS_PER_DAY).finalState);
  return {
    colonists: size,
    seed,
    days,
    doubleRunIdentical: second === save,
    saveRoundTripStable: serialize(deserialize(save)) === save,
    replay: verifyReplay(initial, first),
    rosterOrderIndependent: reversed === save,
    saveLoadContinuationIdentical: continued === save,
    loadAtDay,
    finalSaveBytes: saveByteLength(save),
  };
}
