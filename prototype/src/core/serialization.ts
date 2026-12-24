// Core Serialization — engineering spec §7/§8: a versioned save format for the complete Stage 1
// SimulationState. Pure functions only: `serialize`/`deserialize` are string<->object transforms
// with no file-system I/O — reading/writing the string is the caller's job. No migration
// framework beyond outright version rejection: an unsupported `version` throws immediately,
// it is never guessed at or repaired.
//
// Malformed input is always rejected, never silently repaired (locked discipline carried from
// every other module's deserialize function, e.g. clock.ts/prng.ts). This module reuses those
// modules' own deserializers for the fields they own (clock, PRNG) rather than re-validating
// their shape here, and reuses world/policy's own invariant checks (validatePolicy) the same
// way. Once the full state is reassembled, it is handed to tick.ts's validateSimulationState —
// the one place the suspended-pair cross-field invariant is defined — rather than re-deriving
// that check here (no duplicated logic).

import { GOAL_SOURCES, MODULE_IDS, NEEDS, PRIORITY_TIERS, TASK_CLASSES, type ModuleId, type NeedId, type PriorityTier } from "../config/constants.js";
import { MEMORY_TUNING } from "../config/tuning.js";
import { deserializeClock } from "./clock.js";
import { deserializePrng } from "./prng.js";
import { validatePolicy, type ShiftPeriod, type ShiftPolicy } from "../world/policy.js";
import type { ModuleState, WorldState } from "../world/world.js";
import type { ColonistIdentity, ColonistState } from "../colonist/colonist.js";
import type { NeedsState, NeedTrack } from "../colonist/needs.js";
import type { MemoryEntry, MemoryPool } from "../colonist/memory.js";
import type { StressChannelId, StressContribution, StressState } from "../colonist/stress.js";
import type { TraitId } from "../colonist/traits.js";
import type { WeightTiltContribution } from "../colonist/traits.js";
import { deserializeRelationshipStore, serializeRelationshipStore } from "../colonist/relationships.js";
import { validateSocialOfferStore } from "../task/socialOffers.js";
import type { Goal, GoalStatus } from "../decision/goals.js";
import { type AttributedDraw, type BlockedCandidateRecord, type DecisionOutcome } from "../decision/decide.js";
import type {
  ComposedWeight,
  MemoryContribution,
  RelationshipContribution,
  StressChannel,
  StressWeightContribution,
} from "../decision/weights.js";
import type { Execution, ExecutionStatus } from "../task/execution.js";
import type { TaskDefinition, TaskId, TaskResolution } from "../task/tasks.js";
import type { DecisionLog, DecisionRecord, EventLog, EventRecord } from "../records/logs.js";
import { validateSimulationState, type ColonistRuntime, type SimulationState, type TickEvent } from "../simulation/tick.js";

/** The current save format version — bump on any incompatible SimulationState shape change. */
export const SAVE_FORMAT_VERSION = 9; // v9: ADR-27 — decisions stored once (decisionLog rebuilt from eventLog on load), stressEvaluated persisted as seven numbers. v8: ADR-25 Confrontation / In Conflict.

const GOAL_STATUSES: readonly GoalStatus[] = ["active", "suspended", "blocked", "completed", "abandoned"];
const EXECUTION_STATUSES: readonly ExecutionStatus[] = ["inProgress", "interrupted", "completed", "aborted"];
// Closed sets not exported as arrays by their owning modules (only as TS union types) — mirrored
// here for structural validation only. Owning module remains tasks.ts/policy.ts/traits.ts/
// weights.ts; this list must track their type definitions but decides nothing behaviorally.
const TASK_IDS: readonly TaskId[] = [
  "workAtWorkstation",
  "eatAtFoodStation",
  "restAtBunk",
  "idlePresence",
  "conversation",
  "sharedDowntime",
  "sharedMeal",
  "comfort",
  "assist",
  "confrontation",
];
const SHIFT_PERIODS: readonly ShiftPeriod[] = ["work", "rest", "free"];
const TRAIT_IDS: readonly TraitId[] = ["driven", "resilient", "gregarious", "wary"];
const STRESS_CHANNELS: readonly StressChannel[] = ["reliefBoost", "demandSuppress"];
// Exported so tests can pin it to colonist/stress.ts's emission order: ADR-27 D2 persists a
// stressEvaluated event positionally, so this list and evaluateStress() must never drift apart.
export const STRESS_CHANNEL_IDS: readonly StressChannelId[] = [
  "psychNeedDeprivation",
  "biologicalStrain",
  "overwork",
  "restAdequacy",
  "needsSatisfied",
  "positiveSocialProximity",
  "hostileProximityConflict",
];
const CONFLICT_SEVERITIES = ["hostile", "fractured"] as const;
const MEMORY_FORMED_TYPES = ["deprivation", "condition", "relational"] as const;

function fail(reason: string): never {
  throw new Error(`Invalid save data: ${reason}`);
}

function expectObject(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`"${field}" must be an object`);
  return value as Record<string, unknown>;
}

function expectArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) fail(`"${field}" must be an array`);
  return value;
}

function expectString(value: unknown, field: string): string {
  if (typeof value !== "string") fail(`"${field}" must be a string`);
  return value;
}

function expectNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`"${field}" must be a finite number`);
  return value;
}

function expectBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") fail(`"${field}" must be a boolean`);
  return value;
}

function expectOneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  const s = expectString(value, field);
  if (!(allowed as readonly string[]).includes(s)) fail(`"${field}" has unrecognized value "${s}"`);
  return s as T;
}

function expectPriorityTier(value: unknown, field: string): PriorityTier {
  const n = expectNumber(value, field);
  if (!(PRIORITY_TIERS as readonly number[]).includes(n)) fail(`"${field}" has unrecognized value ${n}`);
  return n as PriorityTier;
}

/** A need level's model invariant (colonist/needs.ts NeedTrack doc): bounded [0, 1]. */
function expectUnitInterval(value: unknown, field: string): number {
  const n = expectNumber(value, field);
  if (n < 0 || n > 1) fail(`"${field}" must be in [0, 1], got ${n}`);
  return n;
}

function expectInteger(value: unknown, field: string): number {
  const n = expectNumber(value, field);
  if (!Number.isInteger(n)) fail(`"${field}" must be an integer`);
  return n;
}

function expectNonNegativeInteger(value: unknown, field: string): number {
  const n = expectInteger(value, field);
  if (n < 0) fail(`"${field}" must be non-negative`);
  return n;
}

// --- World ---

function readWorld(raw: unknown): WorldState {
  const o = expectObject(raw, "world");
  const modulesRaw = expectObject(o.modules, "world.modules");
  const modules = {} as Record<ModuleId, ModuleState>;
  for (const id of MODULE_IDS) {
    const m = expectObject(modulesRaw[id], `world.modules.${id}`);
    modules[id] = { id, functional: expectBoolean(m.functional, `world.modules.${id}.functional`) };
  }
  return { modules, foodStock: expectNumber(o.foodStock, "world.foodStock") };
}

// --- Policy ---

function readPolicy(raw: unknown): ShiftPolicy {
  const o = expectObject(raw, "policy");
  const policy: ShiftPolicy = {
    workTicks: expectNumber(o.workTicks, "policy.workTicks"),
    restTicks: expectNumber(o.restTicks, "policy.restTicks"),
    freeTicks: expectNumber(o.freeTicks, "policy.freeTicks"),
  };
  validatePolicy(policy); // reuses policy.ts's own invariant check rather than re-deriving it
  return policy;
}

// --- Colonist ---

function readNeeds(raw: unknown, field: string): NeedsState {
  const o = expectObject(raw, field);
  const needs = {} as Record<NeedId, NeedTrack>;
  for (const id of NEEDS) {
    const t = expectObject(o[id], `${field}.${id}`);
    // Copilot-confirmed defect: previously only checked "is a finite number," so impossible
    // states like level: -10 or a fractional/negative ticksBelowLow passed straight into
    // continuation/replay. The model's own invariants (needs.ts NeedTrack doc) are enforced
    // here, the same as every other structural check in this file.
    needs[id] = {
      level: expectUnitInterval(t.level, `${field}.${id}.level`),
      ticksBelowLow: expectNonNegativeInteger(t.ticksBelowLow, `${field}.${id}.ticksBelowLow`),
    };
  }
  return needs;
}

/**
 * Copilot-confirmed defect: memory entries previously only needed `id`/`formedAtTick`/`impact`
 * to be finite numbers, so fractional or negative ids and formation ticks, impacts outside
 * memory.ts's fixed-at-formation [0, 1] range, duplicate ids, a pool over capacity, and
 * formation ticks in the loaded clock's future all deserialized successfully — and a future
 * `formedAtTick` later makes `influence()` throw mid-continuation. Each bound below is the
 * memory module's own contract (memory.ts: `nextId` assigns non-negative integers uniquely in
 * formation order; `clamp01` fixes impact into [0, 1] at formation; every mutator enforces
 * MEMORY_TUNING.poolSize — the capacity constant is imported from tuning, not re-declared).
 * `clockTick` is the already-deserialized clock's tick, cross-checked so no entry postdates
 * the save's own present.
 */
function readMemory(raw: unknown, clockTick: number, field: string): MemoryPool {
  const entries = expectArray(raw, field);
  if (entries.length > MEMORY_TUNING.poolSize) {
    fail(`"${field}" exceeds the bounded pool capacity (${MEMORY_TUNING.poolSize}), got ${entries.length} entries`);
  }
  const seenIds = new Set<number>();
  return entries.map((entryRaw, i): MemoryEntry => {
    const o = expectObject(entryRaw, `${field}[${i}]`);
    const type = expectOneOf(o.type, ["deprivation", "condition", "relational"] as const, `${field}[${i}].type`);
    const context = expectObject(o.context, `${field}[${i}].context`);
    const id = expectNonNegativeInteger(o.id, `${field}[${i}].id`);
    if (seenIds.has(id)) fail(`"${field}[${i}].id" duplicates id ${id} — memory ids are unique`);
    seenIds.add(id);
    const formedAtTick = expectNonNegativeInteger(o.formedAtTick, `${field}[${i}].formedAtTick`);
    if (formedAtTick > clockTick) {
      fail(`"${field}[${i}].formedAtTick" (${formedAtTick}) postdates the saved clock tick (${clockTick})`);
    }
    const impact = expectUnitInterval(o.impact, `${field}[${i}].impact`);
    // Issue #163: serialize() is JSON.stringify, which records key insertion order, so each
    // entry is rebuilt in exactly memory.ts's formation order (id, type, context, formedAtTick,
    // impact; context keys likewise). Any other order makes a loaded save re-serialize to a
    // different string than the live state it came from, even though the states are equal.
    if (type === "deprivation") {
      return { id, type, context: { needId: expectOneOf(context.needId, NEEDS, `${field}[${i}].context.needId`) }, formedAtTick, impact };
    }
    if (type === "condition") {
      return { id, type, context: { direction: expectOneOf(context.direction, ["rising", "falling"] as const, `${field}[${i}].context.direction`) }, formedAtTick, impact };
    }
    return {
      id,
      type,
      context: {
        otherId: expectString(context.otherId, `${field}[${i}].context.otherId`),
        direction: expectOneOf(context.direction, ["positive", "negative"] as const, `${field}[${i}].context.direction`),
      },
      formedAtTick,
      impact,
    };
  });
}

function readStress(raw: unknown, field: string): StressState {
  const o = expectObject(raw, field);
  return { level: expectNumber(o.level, `${field}.level`) };
}

function readGoal(raw: unknown, field: string): Goal {
  const o = expectObject(raw, field);
  const source = expectOneOf(o.source, GOAL_SOURCES, `${field}.source`);
  return {
    source,
    tier: expectPriorityTier(o.tier, `${field}.tier`),
    key: expectString(o.key, `${field}.key`),
    relatedNeed: o.relatedNeed === undefined ? undefined : expectOneOf(o.relatedNeed, NEEDS, `${field}.relatedNeed`),
    relatedColonistId: o.relatedColonistId === undefined ? undefined : expectString(o.relatedColonistId, `${field}.relatedColonistId`),
    relatedSocialTaskId:
      o.relatedSocialTaskId === undefined
        ? undefined
        : expectOneOf(o.relatedSocialTaskId, ["conversation", "sharedDowntime", "comfort"] as const, `${field}.relatedSocialTaskId`),
    status: expectOneOf(o.status, GOAL_STATUSES, `${field}.status`),
    motivation: expectString(o.motivation, `${field}.motivation`),
    adoptedAtTick: expectNonNegativeInteger(o.adoptedAtTick, `${field}.adoptedAtTick`),
  };
}

function readNullableGoal(raw: unknown, field: string): Goal | null {
  return raw === null ? null : readGoal(raw, field);
}

function readIdentity(raw: unknown, field = "colonist.identity"): ColonistIdentity {
  const o = expectObject(raw, field);
  const skills = expectArray(o.skills, `${field}.skills`).map((s, i) => expectString(s, `${field}.skills[${i}]`));
  // Copilot-confirmed defect: this previously cast every saved string to TraitId without
  // checking membership. A save containing baseTraits: ["unknown"] passed deserialization and
  // then crashed on the next tick, when TRAITS[traitId] dereferenced an id that was never a
  // real trait. Validated against TRAIT_IDS like every other closed-set field in this file.
  const baseTraits = expectArray(o.baseTraits, `${field}.baseTraits`).map(
    (t, i) => expectOneOf(t, TRAIT_IDS, `${field}.baseTraits[${i}]`),
  );
  return {
    id: expectString(o.id, `${field}.id`),
    name: expectString(o.name, `${field}.name`),
    skills,
    baseTraits,
  };
}

/**
 * Reads the ADR-22 per-colonist runtime collection: one container per colonist, each holding
 * the colonist state, execution slots, and memory-formation baselines the singular v4 fields
 * used to hold. Structural validation per entry happens here; the collection-level invariants
 * (non-empty, unique, canonically ordered ids) belong to `validateSimulationState` (tick.ts),
 * the one place cross-field SimulationState invariants are defined, so they aren't re-derived
 * here — deserialize() calls it as the final gate, exactly as before.
 */
function readColonists(raw: unknown, clockTick: number): readonly ColonistRuntime[] {
  return expectArray(raw, "colonists").map((entryRaw, i): ColonistRuntime => {
    const field = `colonists[${i}]`;
    const o = expectObject(entryRaw, field);
    return {
      colonist: readColonist(o.colonist, clockTick, `${field}.colonist`),
      execution: readNullableExecution(o.execution, `${field}.execution`),
      suspendedExecution: readNullableExecution(o.suspendedExecution, `${field}.suspendedExecution`),
      deprivationBaselines: readDeprivationBaselines(o.deprivationBaselines, `${field}.deprivationBaselines`),
      stressBaseline: expectNumber(o.stressBaseline, `${field}.stressBaseline`),
      relationshipAffinityBaselines: readRelationshipAffinityBaselines(o.relationshipAffinityBaselines, `${field}.relationshipAffinityBaselines`),
      inConflictUntilTick: readInConflictUntilTick(o.inConflictUntilTick, `${field}.inConflictUntilTick`),
    };
  });
}

/** ADR-25 D4: null or non-negative integer; expired (<= clock) values are valid inert state. */
function readInConflictUntilTick(raw: unknown, field: string): number | null {
  if (raw === null) return null;
  return expectNonNegativeInteger(raw, field);
}

function readColonist(raw: unknown, clockTick: number, field: string): ColonistState {
  const o = expectObject(raw, field);
  return {
    identity: readIdentity(o.identity, `${field}.identity`),
    needs: readNeeds(o.needs, `${field}.needs`),
    memory: readMemory(o.memory, clockTick, `${field}.memory`),
    stress: readStress(o.stress, `${field}.stress`),
    currentGoal: readNullableGoal(o.currentGoal, `${field}.currentGoal`),
    suspendedGoal: readNullableGoal(o.suspendedGoal, `${field}.suspendedGoal`),
  };
}

// --- Execution ---

function readExecution(raw: unknown, field: string): Execution {
  const o = expectObject(raw, field);
  return {
    taskId: expectOneOf(o.taskId, TASK_IDS, `${field}.taskId`),
    goalKey: expectString(o.goalKey, `${field}.goalKey`),
    status: expectOneOf(o.status, EXECUTION_STATUSES, `${field}.status`),
    startedAtTick: expectNonNegativeInteger(o.startedAtTick, `${field}.startedAtTick`),
    elapsedTicks: expectNonNegativeInteger(o.elapsedTicks, `${field}.elapsedTicks`),
  };
}

function readNullableExecution(raw: unknown, field: string): Execution | null {
  return raw === null ? null : readExecution(raw, field);
}

// --- Deprivation baselines / stress baseline ---

function readDeprivationBaselines(raw: unknown, field: string): Readonly<Record<NeedId, number>> {
  const o = expectObject(raw, field);
  const result = {} as Record<NeedId, number>;
  for (const id of NEEDS) {
    result[id] = expectNumber(o[id], `${field}.${id}`);
  }
  return result;
}

/**
 * Reads the relationship-affinity-baseline map (Stage 2 build step 8) — keyed by relationship
 * partner id, an open set (unlike deprivationBaselines' fixed NEEDS keys), since a colonist may
 * be party to any number of relationship pairs. Every own key must be a finite number.
 */
function readRelationshipAffinityBaselines(raw: unknown, field: string): Readonly<Record<string, number>> {
  const o = expectObject(raw, field);
  const result: Record<string, number> = {};
  for (const key of Object.keys(o)) {
    result[key] = expectNumber(o[key], `${field}.${key}`);
  }
  return result;
}

// --- Task resolution (nested inside a "taskResolution" TickEvent) ---

function readTaskDefinition(raw: unknown, field: string): TaskDefinition {
  const o = expectObject(raw, field);
  const moduleId = o.moduleId === null ? null : expectOneOf(o.moduleId, MODULE_IDS, `${field}.moduleId`);
  return {
    id: expectOneOf(o.id, TASK_IDS, `${field}.id`),
    taskClass: expectOneOf(o.taskClass, TASK_CLASSES, `${field}.taskClass`),
    moduleId,
    requiredSkill: o.requiredSkill === undefined ? undefined : expectString(o.requiredSkill, `${field}.requiredSkill`),
  };
}

function readTaskResolution(raw: unknown, field: string): TaskResolution {
  const o = expectObject(raw, field);
  const kind = expectOneOf(o.kind, ["executable", "blocked"] as const, `${field}.kind`);
  if (kind === "executable") {
    return { kind: "executable", task: readTaskDefinition(o.task, `${field}.task`), goal: readGoal(o.goal, `${field}.goal`) };
  }
  return {
    kind: "blocked",
    goal: readGoal(o.goal, `${field}.goal`),
    reasons: expectArray(o.reasons, `${field}.reasons`).map((r, i) => expectString(r, `${field}.reasons[${i}]`)),
  };
}

// --- Decision decomposition (nested inside a "decision" TickEvent) — structure only; this
// never recomputes a decision or re-derives which candidate should have won, it only checks
// that the retained decomposition/attribution has the shape decide.ts/weights.ts define. ---

function readAttributedDraw(raw: unknown, field: string): AttributedDraw {
  const o = expectObject(raw, field);
  const value = expectNumber(o.value, `${field}.value`);
  if (value < 0 || value >= 1) fail(`"${field}.value" must be in [0, 1) — the PRNG draw contract (S1)`);
  return {
    purpose: expectString(o.purpose, `${field}.purpose`),
    value,
    stateBefore: deserializePrng(JSON.stringify(o.stateBefore)), // reuses prng.ts's own validation
    stateAfter: deserializePrng(JSON.stringify(o.stateAfter)),
  };
}

function readComposedWeight(raw: unknown, field: string): ComposedWeight {
  const o = expectObject(raw, field);
  const traitContributions: WeightTiltContribution[] = expectArray(o.traitContributions, `${field}.traitContributions`).map((c, i) => {
    const co = expectObject(c, `${field}.traitContributions[${i}]`);
    return {
      traitId: expectOneOf(co.traitId, TRAIT_IDS, `${field}.traitContributions[${i}].traitId`),
      tilt: expectNumber(co.tilt, `${field}.traitContributions[${i}].tilt`),
    };
  });
  const memoryContributions: MemoryContribution[] = expectArray(o.memoryContributions, `${field}.memoryContributions`).map((c, i) => {
    const co = expectObject(c, `${field}.memoryContributions[${i}]`);
    return {
      memoryId: expectNonNegativeInteger(co.memoryId, `${field}.memoryContributions[${i}].memoryId`),
      influence: expectNumber(co.influence, `${field}.memoryContributions[${i}].influence`),
    };
  });
  const stressContributions: StressWeightContribution[] = expectArray(o.stressContributions, `${field}.stressContributions`).map((c, i) => {
    const co = expectObject(c, `${field}.stressContributions[${i}]`);
    return {
      channel: expectOneOf(co.channel, STRESS_CHANNELS, `${field}.stressContributions[${i}].channel`),
      tilt: expectNumber(co.tilt, `${field}.stressContributions[${i}].tilt`),
    };
  });
  const relationshipContributions: RelationshipContribution[] = expectArray(
    o.relationshipContributions,
    `${field}.relationshipContributions`,
  ).map((c, i) => {
    const co = expectObject(c, `${field}.relationshipContributions[${i}]`);
    return {
      otherId: expectString(co.otherId, `${field}.relationshipContributions[${i}].otherId`),
      affinity: expectNumber(co.affinity, `${field}.relationshipContributions[${i}].affinity`),
    };
  });
  return {
    key: expectString(o.key, `${field}.key`),
    source: expectOneOf(o.source, GOAL_SOURCES, `${field}.source`),
    tier: expectPriorityTier(o.tier, `${field}.tier`),
    base: expectNumber(o.base, `${field}.base`),
    traits: expectNumber(o.traits, `${field}.traits`),
    memory: expectNumber(o.memory, `${field}.memory`),
    stress: expectNumber(o.stress, `${field}.stress`),
    relationships: expectNumber(o.relationships, `${field}.relationships`),
    composed: expectNumber(o.composed, `${field}.composed`),
    traitContributions,
    memoryContributions,
    stressContributions,
    relationshipContributions,
  };
}

function readBlockedCandidate(raw: unknown, field: string): BlockedCandidateRecord {
  const o = expectObject(raw, field);
  return {
    key: expectString(o.key, `${field}.key`),
    source: expectOneOf(o.source, GOAL_SOURCES, `${field}.source`),
    tier: expectPriorityTier(o.tier, `${field}.tier`),
    reasons: expectArray(o.reasons, `${field}.reasons`).map((r, i) => expectString(r, `${field}.reasons[${i}]`)),
  };
}

function readDecisionOutcome(raw: unknown, field: string): DecisionOutcome {
  const o = expectObject(raw, field);
  const kind = expectOneOf(o.kind, ["commit", "blocked"] as const, `${field}.kind`);
  const draws = expectArray(o.draws, `${field}.draws`).map((d, i) => readAttributedDraw(d, `${field}.draws[${i}]`));
  const prngState = deserializePrng(JSON.stringify(o.prngState));
  const blockedCandidates = expectArray(o.blockedCandidates, `${field}.blockedCandidates`).map((b, i) =>
    readBlockedCandidate(b, `${field}.blockedCandidates[${i}]`),
  );

  if (kind === "blocked") {
    if (draws.length !== 0) fail(`"${field}.draws" must be empty for a blocked outcome`);
    return { kind: "blocked", draws: [], prngState, blockedCandidates };
  }

  return {
    kind: "commit",
    goal: readGoal(o.goal, `${field}.goal`),
    winningTier: expectPriorityTier(o.winningTier, `${field}.winningTier`),
    composedWeights: expectArray(o.composedWeights, `${field}.composedWeights`).map((w, i) =>
      readComposedWeight(w, `${field}.composedWeights[${i}]`),
    ),
    draws,
    prngState,
    blockedCandidates,
  };
}

// --- TickEvent — one structural validator per closed union variant (tick.ts owns the union
// itself; this only checks that a saved event has the shape its own `kind` promises). ---

/**
 * ADR-27 D2/D4: a persisted stressEvaluated event is `{ kind, d }` where `d[i]` is the rawDelta of
 * STRESS_CHANNEL_IDS[i]. The v8 `contributions` form, a missing `d`, or a `d` that is not exactly
 * seven finite numbers is rejected; nothing is reordered, filled in or rounded.
 */
function readStressContributions(o: Record<string, unknown>, field: string): StressContribution[] {
  if (Object.hasOwn(o, "contributions")) fail(`"${field}.contributions" is not part of save format v9 (use "d", ADR-27 D2)`);
  const d = expectArray(o.d, `${field}.d`);
  if (d.length !== STRESS_CHANNEL_IDS.length) {
    fail(`"${field}.d" must hold exactly ${STRESS_CHANNEL_IDS.length} numbers (got ${d.length})`);
  }
  return STRESS_CHANNEL_IDS.map((id, i) => ({ id, rawDelta: expectNumber(d[i], `${field}.d[${i}]`) }));
}

function readTickEvent(raw: unknown, field: string, knownColonistIds: ReadonlySet<string>): TickEvent {
  const o = expectObject(raw, field);
  const kind = expectString(o.kind, `${field}.kind`);
  switch (kind) {
    case "bootstrap":
      return { kind: "bootstrap" };
    case "needThresholdCrossing":
      return {
        kind: "needThresholdCrossing",
        needId: expectOneOf(o.needId, NEEDS, `${field}.needId`),
        severity: expectOneOf(o.severity, ["low", "critical"] as const, `${field}.severity`),
      };
    case "shiftBoundary":
      return {
        kind: "shiftBoundary",
        from: expectOneOf(o.from, SHIFT_PERIODS, `${field}.from`),
        to: expectOneOf(o.to, SHIFT_PERIODS, `${field}.to`),
      };
    case "completion":
      return {
        kind: "completion",
        goalKey: expectString(o.goalKey, `${field}.goalKey`),
        taskId: expectOneOf(o.taskId, TASK_IDS, `${field}.taskId`),
      };
    case "blockage":
      return {
        kind: "blockage",
        goalKey: expectString(o.goalKey, `${field}.goalKey`),
        reasons: expectArray(o.reasons, `${field}.reasons`).map((r, i) => expectString(r, `${field}.reasons[${i}]`)),
      };
    case "higherPriorityCondition":
      return {
        kind: "higherPriorityCondition",
        interruptedGoalKey: expectString(o.interruptedGoalKey, `${field}.interruptedGoalKey`),
        interruptedTier: expectPriorityTier(o.interruptedTier, `${field}.interruptedTier`),
      };
    case "suspensionResolved":
      return { kind: "suspensionResolved", goalKey: expectString(o.goalKey, `${field}.goalKey`) };
    case "suspensionOverflow":
      return {
        kind: "suspensionOverflow",
        abandonedGoalKey: expectString(o.abandonedGoalKey, `${field}.abandonedGoalKey`),
        abandonedExecutionTaskId:
          o.abandonedExecutionTaskId === null ? null : expectOneOf(o.abandonedExecutionTaskId, TASK_IDS, `${field}.abandonedExecutionTaskId`),
      };
    case "executionInterrupted":
      return {
        kind: "executionInterrupted",
        taskId: expectOneOf(o.taskId, TASK_IDS, `${field}.taskId`),
        goalKey: expectString(o.goalKey, `${field}.goalKey`),
      };
    case "executionAborted":
      return {
        kind: "executionAborted",
        taskId: expectOneOf(o.taskId, TASK_IDS, `${field}.taskId`),
        goalKey: expectString(o.goalKey, `${field}.goalKey`),
      };
    case "executionProgressed":
      return {
        kind: "executionProgressed",
        taskId: expectOneOf(o.taskId, TASK_IDS, `${field}.taskId`),
        elapsedTicks: expectNonNegativeInteger(o.elapsedTicks, `${field}.elapsedTicks`),
      };
    case "executionBegun":
      return {
        kind: "executionBegun",
        taskId: expectOneOf(o.taskId, TASK_IDS, `${field}.taskId`),
        goalKey: expectString(o.goalKey, `${field}.goalKey`),
      };
    case "executionResumed":
      return {
        kind: "executionResumed",
        taskId: expectOneOf(o.taskId, TASK_IDS, `${field}.taskId`),
        goalKey: expectString(o.goalKey, `${field}.goalKey`),
        elapsedTicks: expectNonNegativeInteger(o.elapsedTicks, `${field}.elapsedTicks`),
      };
    case "decision":
      return { kind: "decision", outcome: readDecisionOutcome(o.outcome, `${field}.outcome`) };
    case "taskResolution":
      return { kind: "taskResolution", resolution: readTaskResolution(o.resolution, `${field}.resolution`) };
    case "memoryFormed":
      return {
        kind: "memoryFormed",
        memoryType: expectOneOf(o.memoryType, MEMORY_FORMED_TYPES, `${field}.memoryType`),
        needId: o.needId === undefined ? undefined : expectOneOf(o.needId, NEEDS, `${field}.needId`),
        otherId: o.otherId === undefined ? undefined : expectString(o.otherId, `${field}.otherId`),
      };
    case "socialOfferCreated":
      return {
        kind: "socialOfferCreated",
        offerId: expectNonNegativeInteger(o.offerId, `${field}.offerId`),
        initiatorId: expectString(o.initiatorId, `${field}.initiatorId`),
        responderId: expectString(o.responderId, `${field}.responderId`),
        action: expectOneOf(o.action, ["conversation", "sharedDowntime", "comfort"] as const, `${field}.action`),
        respondableAtTick: expectNonNegativeInteger(o.respondableAtTick, `${field}.respondableAtTick`),
        expiresAtTick: expectNonNegativeInteger(o.expiresAtTick, `${field}.expiresAtTick`),
      };
    case "socialOfferResolved":
      return {
        kind: "socialOfferResolved",
        offerId: expectNonNegativeInteger(o.offerId, `${field}.offerId`),
        status: expectOneOf(o.status, ["accepted", "declined", "cancelled", "expired"] as const, `${field}.status`),
        reason:
          o.reason === null
            ? null
            : expectOneOf(
                o.reason,
                [
                  "responderNotInRoster",
                  "responderNotInterruptible",
                  "relationshipGate",
                  "acceptanceDraw",
                  "initiatorUnavailable",
                  "responderUnavailable",
                  "timeout",
                ] as const,
                `${field}.reason`,
              ),
      };
    case "stressEvaluated":
      return { kind: "stressEvaluated", contributions: readStressContributions(o, field) };
    case "confrontationOccurred": {
      // ADR-25 D2a / D4: full payload schema + load rejection rules.
      const colonistAId = expectString(o.colonistAId, `${field}.colonistAId`);
      const colonistBId = expectString(o.colonistBId, `${field}.colonistBId`);
      if (!knownColonistIds.has(colonistAId)) fail(`"${field}.colonistAId" references an unknown colonist id`);
      if (!knownColonistIds.has(colonistBId)) fail(`"${field}.colonistBId" references an unknown colonist id`);
      if (colonistAId === colonistBId) fail(`"${field}" self-pair is invalid`);
      if (!(colonistAId < colonistBId)) fail(`"${field}" colonist ids must be in canonical (min, max) order`);
      const combinedStress = expectNumber(o.combinedStress, `${field}.combinedStress`);
      if (combinedStress < 0 || combinedStress > 2) fail(`"${field}.combinedStress" must be in [0, 2]`);
      return {
        kind: "confrontationOccurred",
        colonistAId,
        colonistBId,
        sharedModuleId: expectOneOf(o.sharedModuleId, MODULE_IDS, `${field}.sharedModuleId`),
        combinedStress,
        severity: expectOneOf(o.severity, CONFLICT_SEVERITIES, `${field}.severity`),
      };
    }
    default:
      return fail(`"${field}.kind" has unrecognized value "${kind}"`);
  }
}

// --- Records (append-only logs). Wrapper invariants (per the append-only contract in
// records/logs.ts: seq assigned by append order starting at 0, tick monotonically
// non-decreasing within one log) are enforced here, alongside full structural validation of
// each record's payload via readTickEvent/readDecisionOutcome above — a corrupted or
// hand-edited payload is rejected exactly like a corrupted top-level field. ---

function readEventLog(raw: unknown, knownColonistIds: ReadonlySet<string>): EventLog {
  const entries = expectArray(raw, "eventLog");
  let previousTick = -1;
  return entries.map((entryRaw, i): EventRecord => {
    const field = `eventLog[${i}]`;
    const o = expectObject(entryRaw, field);
    const seq = expectNonNegativeInteger(o.seq, `${field}.seq`);
    if (seq !== i) fail(`"${field}.seq" must be contiguous and start at 0 (expected ${i}, got ${seq})`);
    const tick = expectNonNegativeInteger(o.tick, `${field}.tick`);
    if (tick < previousTick) fail(`"${field}.tick" must not decrease (got ${tick} after ${previousTick})`);
    previousTick = tick;
    return { seq, tick, event: readTickEvent(o.event, `${field}.event`, knownColonistIds) };
  });
}

/**
 * ADR-27 D1: `decisionLog` is never read from the document. It is rebuilt as one
 * `{ seq, tick, outcome }` per `decision` event in `eventLog`, in order, sharing the event's
 * outcome object — exactly what records/logs.ts's appendTickRecords produces at run time. The
 * outcome was already validated by readTickEvent; the wrapper rules the persisted log used to be
 * checked against (seq strictly increasing in the shared eventLog numbering, tick non-decreasing)
 * are re-checked here on the rebuilt list.
 */
function rebuildDecisionLog(eventLog: EventLog): DecisionLog {
  const decisionLog: DecisionRecord[] = [];
  let previousSeq = -1;
  let previousTick = -1;
  for (const record of eventLog) {
    if (record.event.kind !== "decision") continue;
    const field = `decisionLog[${decisionLog.length}] (rebuilt from eventLog seq ${record.seq})`;
    if (record.seq <= previousSeq) fail(`"${field}.seq" must strictly increase across decisionLog entries (got ${record.seq} after ${previousSeq})`);
    if (record.tick < previousTick) fail(`"${field}.tick" must not decrease (got ${record.tick} after ${previousTick})`);
    previousSeq = record.seq;
    previousTick = record.tick;
    decisionLog.push({ seq: record.seq, tick: record.tick, outcome: record.event.outcome });
  }
  return decisionLog;
}

/**
 * ADR-27 D2 persisted form of the event log: a stressEvaluated record is written as
 * `{ kind: "stressEvaluated", d: [rawDelta × 7] }` in STRESS_CHANNEL_IDS order (the D2 precondition
 * has already checked that order). Every other record is written as the same object.
 */
function encodeEventLog(eventLog: EventLog): readonly unknown[] {
  return eventLog.map((record) =>
    record.event.kind === "stressEvaluated"
      ? { seq: record.seq, tick: record.tick, event: { kind: "stressEvaluated", d: record.event.contributions.map((c) => c.rawDelta) } }
      : record,
  );
}

// --- Serialize preconditions (ADR-27 D1, D2). A failure here is a programming error in the
// state handed to serialize(), not malformed save data: serialize() throws before it builds any
// string, so there is never partial output. Load-side rules stay in the readers above. ---

function cannotSerialize(reason: string): never {
  throw new Error(`Cannot serialize state: ${reason}`);
}

/** Equality of two values as JSON values: object key order is ignored, array order is not. */
function jsonValueEqual(a: unknown, b: unknown): boolean {
  const normalize = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  const equal = (x: unknown, y: unknown): boolean => {
    if (x === y) return true;
    if (typeof x !== "object" || typeof y !== "object" || x === null || y === null) return false;
    if (Array.isArray(x) !== Array.isArray(y)) return false;
    if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((item, i) => equal(item, y[i]));
    const xo = x as Record<string, unknown>;
    const yo = y as Record<string, unknown>;
    const keys = Object.keys(xo);
    return keys.length === Object.keys(yo).length && keys.every((k) => Object.hasOwn(yo, k) && equal(xo[k], yo[k]));
  };
  return equal(normalize(a), normalize(b));
}

/**
 * ADR-27 D1: `decisionLog` must be exactly the list load rebuilds from `eventLog` — one
 * `{ seq, tick, outcome }` per `decision` event, in order. `appendTickRecords` always produces
 * that, but serialize() accepts any SimulationState, so it is checked, never assumed, and
 * serialize() never picks one log's version of history over the other.
 */
function assertDecisionLogMatchesEventLog(eventLog: EventLog, decisionLog: DecisionLog): void {
  let next = 0;
  for (const record of eventLog) {
    if (record.event.kind !== "decision") continue;
    const decision = decisionLog[next];
    if (decision === undefined) {
      cannotSerialize(`decisionLog has no record for the decision event at eventLog seq ${record.seq} (ADR-27 D1)`);
    }
    if (decision.seq !== record.seq) {
      cannotSerialize(`decisionLog[${next}].seq is ${decision.seq}, but the matching eventLog decision event has seq ${record.seq} (ADR-27 D1)`);
    }
    if (decision.tick !== record.tick) {
      cannotSerialize(`decisionLog[${next}].tick is ${decision.tick}, but eventLog seq ${record.seq} has tick ${record.tick} (ADR-27 D1)`);
    }
    if (decision.outcome !== record.event.outcome && !jsonValueEqual(decision.outcome, record.event.outcome)) {
      cannotSerialize(`decisionLog[${next}].outcome differs from the outcome of the decision event at eventLog seq ${record.seq} (ADR-27 D1)`);
    }
    next += 1;
  }
  if (next !== decisionLog.length) {
    cannotSerialize(`decisionLog has ${decisionLog.length - next} record(s) past the last decision event in eventLog (ADR-27 D1)`);
  }
}

/**
 * ADR-27 D2: every `stressEvaluated` event carries exactly the seven channels, in
 * STRESS_CHANNEL_IDS order, each with a finite rawDelta. Without the value check JSON would
 * write NaN/Infinity as null and the loader would reject the file serialize() just produced.
 */
function assertCanonicalStressEvents(eventLog: EventLog): void {
  for (const record of eventLog) {
    if (record.event.kind !== "stressEvaluated") continue;
    const contributions = record.event.contributions;
    const field = `eventLog seq ${record.seq} stressEvaluated`;
    if (contributions.length !== STRESS_CHANNEL_IDS.length) {
      cannotSerialize(`${field} has ${contributions.length} contributions, expected ${STRESS_CHANNEL_IDS.length} (ADR-27 D2)`);
    }
    // An index loop, not forEach/map: those skip the holes of a sparse array, so a seven-long array
    // with a missing entry would pass here and then encode that slot as null (PR #195 review r1).
    for (let i = 0; i < STRESS_CHANNEL_IDS.length; i += 1) {
      const contribution = contributions[i];
      if (contribution === undefined || contribution === null) {
        cannotSerialize(`${field} contributions[${i}] is missing (ADR-27 D2)`);
      }
      if (contribution.id !== STRESS_CHANNEL_IDS[i]) {
        cannotSerialize(`${field} contributions[${i}].id is "${contribution.id}", expected "${STRESS_CHANNEL_IDS[i]}" (ADR-27 D2)`);
      }
      if (!Number.isFinite(contribution.rawDelta)) {
        cannotSerialize(`${field} contributions[${i}].rawDelta is not a finite number (got ${String(contribution.rawDelta)}) (ADR-27 D2)`);
      }
    }
  }
}

// --- Top level ---

/**
 * Serializes the complete Stage 1 SimulationState to a JSON string, under a versioned header.
 * Pure: no file-system I/O — writing the returned string anywhere is the caller's job.
 */
export function serialize(state: SimulationState): string {
  assertDecisionLogMatchesEventLog(state.eventLog, state.decisionLog);
  assertCanonicalStressEvents(state.eventLog);
  return JSON.stringify({
    version: SAVE_FORMAT_VERSION,
    clock: state.clock,
    world: state.world,
    policy: state.policy,
    colonists: state.colonists, // ADR-22 D3: serialized in stored (canonical) order; already JSON-safe
    prng: state.prng,
    hasBootstrapped: state.hasBootstrapped,
    eventLog: encodeEventLog(state.eventLog), // ADR-27 D2: stressEvaluated as seven numbers
    // ADR-27 D1: no decisionLog key — load rebuilds it from eventLog's decision events.
    relationships: serializeRelationshipStore(state.relationships),
    socialOffers: state.socialOffers, // already JSON-safe; validated (never repaired) on load by socialOffers.ts (ADR-21 D5)
  });
}

/**
 * Restores a SimulationState from a save string. Rejects an unsupported version outright (no
 * migration framework) and rejects any structurally malformed field rather than repairing it.
 * Reuses validateSimulationState (tick.ts) as the final cross-field check — the suspended-pair
 * invariant is defined there, once, and never re-derived here.
 */
export function deserialize(json: string): SimulationState {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    fail("not valid JSON");
  }
  const o = expectObject(raw, "<root>");

  const version = expectNumber(o.version, "version");
  if (version !== SAVE_FORMAT_VERSION) {
    throw new Error(`Unsupported save format version: ${version} (expected ${SAVE_FORMAT_VERSION})`);
  }
  // ADR-27 D4: the log is never read from the document, so a present one could only disagree silently.
  if (Object.hasOwn(o, "decisionLog")) fail(`"decisionLog" is not part of save format v9 (it is rebuilt from eventLog, ADR-27 D1)`);

  const clock = deserializeClock(JSON.stringify(o.clock));
  // The clock's tick is threaded in so memory formation ticks can be cross-checked against
  // the save's own present (a memory formed in the future is malformed, not repairable).
  const colonists = readColonists(o.colonists, clock.tick);
  // ADR-22 D4: the collection is the one authoritative colonist list — both stores validate
  // against exactly its id set.
  const knownColonistIds = new Set(colonists.map((r) => r.colonist.identity.id));

  // Read in the same order as the state literal below always used, so which error a malformed save
  // reports first is unchanged; eventLog is read up front only because decisionLog derives from it.
  const world = readWorld(o.world);
  const policy = readPolicy(o.policy);
  const prng = deserializePrng(JSON.stringify(o.prng));
  const hasBootstrapped = expectBoolean(o.hasBootstrapped, "hasBootstrapped");
  const eventLog = readEventLog(o.eventLog, knownColonistIds);

  const state: SimulationState = {
    clock,
    world,
    policy,
    colonists,
    prng,
    hasBootstrapped,
    eventLog,
    decisionLog: rebuildDecisionLog(eventLog),
    relationships: deserializeRelationshipStore(o.relationships, knownColonistIds, clock.tick),
    // ADR-21 D5: the social offer slice validates against the same known-colonist set and
    // loaded clock as relationships — socialOffers.ts owns its own rules, this module calls in.
    socialOffers: validateSocialOfferStore(o.socialOffers, knownColonistIds, clock.tick),
  };

  validateSimulationState(state);
  return state;
}
