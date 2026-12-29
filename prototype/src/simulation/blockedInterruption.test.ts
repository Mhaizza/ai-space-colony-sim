// #193 / ADR-28 — only an actionable higher-priority candidate interrupts a goal or keeps a
// suspended goal parked (tier 1 always counts). design/blocked-candidate-interruption.md §3, §4, §6.1.
// @ts-expect-error — no @types/node in this zero-runtime-dependency prototype; Node/Vitest resolve the builtin at runtime.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { advance, createClock } from "../core/clock.js";
import { createPrng } from "../core/prng.js";
import { deserialize, serialize } from "../core/serialization.js";
import { createDefaultPolicy } from "../world/policy.js";
import { createWorld } from "../world/world.js";
import { buildSnapshot } from "../world/snapshot.js";
import { createColonist, withCurrentGoal, withNeeds, withSuspendedGoal } from "../colonist/colonist.js";
import { createNeeds } from "../colonist/needs.js";
import { commitGoal, suspendGoal, type GoalCandidate } from "../decision/goals.js";
import { outranksActionably } from "../decision/decide.js";
import { beginExecution, interruptExecution } from "../task/execution.js";
import { candidateActionability, taskDefinition } from "../task/tasks.js";
import { createDecisionLog, createEventLog } from "../records/logs.js";
import { createRelationshipStore } from "../colonist/relationships.js";
import { createSocialOfferStore } from "../task/socialOffers.js";
import { abandonOfferBackedGoalSlots, createFreshMemoryBaselines, tick, validateSimulationState, type SimulationState, type TickEvent } from "./tick.js";

const policy = createDefaultPolicy();
const FREE_START = policy.workTicks + policy.restTicks;

function soloState(tickOfDay: number, needs: Record<string, number>, foodStock: number): SimulationState {
  const patched = { ...createNeeds() } as Record<string, { level: number; ticksBelowLow: number }>;
  for (const [k, v] of Object.entries(needs)) patched[k] = { level: v, ticksBelowLow: 10 };
  const colonist = withNeeds(createColonist("c1", "Maya"), patched as ReturnType<typeof createNeeds>);
  return {
    clock: advance(createClock(), tickOfDay),
    world: { ...createWorld(), foodStock },
    policy,
    colonists: [{ colonist, execution: null, suspendedExecution: null, ...createFreshMemoryBaselines() }],
    prng: createPrng(1),
    hasBootstrapped: true,
    eventLog: createEventLog(),
    decisionLog: createDecisionLog(),
    relationships: createRelationshipStore(),
    socialOffers: createSocialOfferStore(),
  };
}

/** c1 mid-shift on shiftAssignment:work (tier 3) with 5 ticks of progress. */
function working(needs: Record<string, number>, foodStock: number): SimulationState {
  const s = soloState(10, needs, foodStock);
  const goal = commitGoal({ source: "shiftAssignment", tier: 3, key: "shiftAssignment:work", baseUrgency: 0.5 }, "test work", 5);
  const execution = { ...beginExecution(taskDefinition("workAtWorkstation"), goal, 5), elapsedTicks: 5 };
  const [c] = s.colonists;
  return { ...s, colonists: [{ ...c!, colonist: withCurrentGoal(c!.colonist, goal), execution }] };
}

/** c1 in free time on voluntary:idle (tier 5). */
function idling(needs: Record<string, number>, foodStock: number): SimulationState {
  const s = soloState(FREE_START + 10, needs, foodStock);
  const goal = commitGoal({ source: "voluntary", tier: 5, key: "voluntary:idle", baseUrgency: 0.2 }, "test idle", FREE_START + 5);
  const execution = beginExecution(taskDefinition("idlePresence"), goal, FREE_START + 5);
  const [c] = s.colonists;
  return { ...s, colonists: [{ ...c!, colonist: withCurrentGoal(c!.colonist, goal), execution }] };
}

function step(state: SimulationState, ticks: number): { state: SimulationState; events: TickEvent[] } {
  let s = state;
  const events: TickEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const r = tick(s, 1);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}
const count = (events: readonly TickEvent[], kind: TickEvent["kind"]) => events.filter((e) => e.kind === kind).length;
const c1 = (s: SimulationState) => s.colonists[0]!;

describe("#193 scenarios (design §4)", () => {
  it("S1 foodStock 0 + critical hunger: a working colonist is not re-decided on consecutive ticks", () => {
    const r = step(working({ hunger: 0.05 }, 0), 30);
    expect(count(r.events, "higherPriorityCondition")).toBe(0);
    expect(count(r.events, "decision")).toBe(0);
    expect(count(r.events, "executionBegun")).toBe(0);
    expect(c1(r.state).colonist.currentGoal?.key).toBe("shiftAssignment:work");
    expect(c1(r.state).colonist.currentGoal?.adoptedAtTick).toBe(5);
    expect(c1(r.state).execution?.elapsedTicks).toBe(35);
  });

  it("S2 food returns: hunger interrupts on the first tick food exists, and work resumes with its progress after the meal", () => {
    const starving = step(working({ hunger: 0.05 }, 0), 30).state;
    const fed = { ...starving, world: { ...starving.world, foodStock: 50 } };
    const first = tick(fed, 1);
    expect(first.events).toContainEqual({ kind: "higherPriorityCondition", interruptedGoalKey: "shiftAssignment:work", interruptedTier: 3 });
    expect(c1(first.state).colonist.currentGoal?.key).toBe("criticalNeed:hunger");
    expect(c1(first.state).colonist.suspendedGoal?.key).toBe("shiftAssignment:work");
    // ADR-30 (#199): the meal is not ended by hunger leaving the critical band. Ten ticks in,
    // hunger is above the threshold and the work goal is still parked.
    const during = step(first.state, 10);
    expect(count(during.events, "suspensionResolved")).toBe(0);
    expect(during.events.some((e) => e.kind === "executionResumed")).toBe(false);
    expect(c1(during.state).colonist.needs.hunger.level).toBeGreaterThan(0.12);
    expect(c1(during.state).colonist.currentGoal?.key).toBe("criticalNeed:hunger");
    expect(c1(during.state).colonist.suspendedGoal?.key).toBe("shiftAssignment:work");
    // It runs to the satisfaction point, then the work resumes.
    let after = during;
    for (let i = 0; i < 60 && count(after.events, "suspensionResolved") === 0; i++) after = step(after.state, 1);
    expect(after.events).toContainEqual({ kind: "completion", goalKey: "criticalNeed:hunger", taskId: "eatAtFoodStation" });
    expect(c1(after.state).colonist.needs.hunger.level).toBeGreaterThanOrEqual(0.85);
    expect(count(after.events, "suspensionResolved")).toBe(1);
    expect(after.events.some((e) => e.kind === "executionResumed")).toBe(true);
    expect(c1(after.state).colonist.currentGoal?.key).toBe("shiftAssignment:work");
    expect(c1(after.state).colonist.currentGoal?.adoptedAtTick).toBe(5); // the original commitment, not a fresh one
    expect(c1(after.state).execution?.elapsedTicks).toBeGreaterThan(35); // the 5 + 30 starving ticks of work are kept
  });

  it("S3 food runs out mid-meal: the parked work goal resumes (same rule for suspension) instead of staying parked", () => {
    // 0.1 food = 2 ticks of eating; hunger is still critical when food runs out.
    const r1 = tick(working({ hunger: 0.05 }, 0.1), 1);
    expect(c1(r1.state).colonist.currentGoal?.key).toBe("criticalNeed:hunger");
    const r = step(r1.state, 40);
    expect(count(r.events, "blockage")).toBeGreaterThanOrEqual(1);
    expect(count(r.events, "suspensionResolved")).toBe(1);
    expect(c1(r.state).colonist.currentGoal?.key).toBe("shiftAssignment:work");
    expect(c1(r.state).colonist.currentGoal?.adoptedAtTick).toBe(5);
    expect(c1(r.state).colonist.suspendedGoal).toBeNull();
    expect(c1(r.state).execution?.elapsedTicks).toBeGreaterThan(5); // the parked progress, not a fresh execution
    const later = step(r.state, 20); // once resumed it stays put
    expect(count(later.events, "higherPriorityCondition")).toBe(0);
    expect(count(later.events, "decision")).toBe(0);
  });

  it("S4a blocked tier 4 before food-out (low Purpose, no serving task) does not interrupt a tier-5 goal", () => {
    const r = step(idling({ purpose: 0.3 }, 100), 20);
    expect(count(r.events, "higherPriorityCondition")).toBe(0);
    expect(count(r.events, "decision")).toBe(0);
    expect(c1(r.state).colonist.currentGoal?.key).toBe("voluntary:idle");
  });

  it("S4b actionable tier 4 (low hunger, food present) still interrupts a tier-5 goal on the first tick", () => {
    const r = tick(idling({ hunger: 0.3 }, 100), 1);
    expect(r.events).toContainEqual({ kind: "higherPriorityCondition", interruptedGoalKey: "voluntary:idle", interruptedTier: 5 });
    expect(c1(r.state).colonist.currentGoal?.key).toBe("lowNeed:hunger");
  });

  it("S4c low hunger with food 0 (blocked tier 4) does not interrupt a tier-5 goal", () => {
    const r = step(idling({ hunger: 0.3 }, 0), 20);
    expect(count(r.events, "higherPriorityCondition")).toBe(0);
    expect(count(r.events, "decision")).toBe(0);
  });
});

describe("outranksActionably (ADR-28 D1–D3)", () => {
  const snapshotWith = (foodStock: number) => buildSnapshot(advance(createClock(), FREE_START + 10), policy, { ...createWorld(), foodStock });
  const hungerLow: GoalCandidate = { source: "lowNeed", tier: 4, key: "lowNeed:hunger", baseUrgency: 0.5, relatedNeed: "hunger" };
  const purposeLow: GoalCandidate = { source: "lowNeed", tier: 4, key: "lowNeed:purpose", baseUrgency: 0.5, relatedNeed: "purpose" };
  const hungerCritical: GoalCandidate = { source: "criticalNeed", tier: 2, key: "criticalNeed:hunger", baseUrgency: 0.9, relatedNeed: "hunger" };
  // A tier-1 candidate that no task serves: built by hand, since Stage 1 generates none (ADR-01).
  const survival: GoalCandidate = { source: "survivalCondition", tier: 1, key: "survivalCondition:test", baseUrgency: 1 };

  it("an actionable higher-priority candidate counts", () => {
    expect(outranksActionably([hungerLow], 5, [], snapshotWith(100))).toBe(true);
    expect(outranksActionably([hungerCritical], 3, [], snapshotWith(100))).toBe(true);
  });

  it("a blocked tier 2–4 candidate never counts", () => {
    expect(outranksActionably([hungerLow], 5, [], snapshotWith(0))).toBe(false);
    expect(outranksActionably([hungerCritical], 3, [], snapshotWith(0))).toBe(false);
    expect(outranksActionably([purposeLow], 5, [], snapshotWith(100))).toBe(false);
  });

  it("a tier-1 candidate counts even with no serving task (the tier-1 exception)", () => {
    expect(candidateActionability(survival.source, undefined, undefined, undefined, [], snapshotWith(0)).found).toBe(false);
    expect(outranksActionably([survival], 2, [], snapshotWith(0))).toBe(true);
  });

  it("an equal or lower-priority candidate never counts, actionable or not", () => {
    expect(outranksActionably([hungerLow], 4, [], snapshotWith(100))).toBe(false);
    expect(outranksActionably([hungerCritical], 2, [], snapshotWith(100))).toBe(false);
    expect(outranksActionably([survival], 1, [], snapshotWith(100))).toBe(false);
    expect(outranksActionably([], 5, [], snapshotWith(100))).toBe(false);
  });
});

describe("F1 guard: abandonOfferBackedGoalSlots (design §6.1 item 4)", () => {
  const KEY = "voluntary:social:conversation:zeke";
  const offerGoal = (tick: number) =>
    commitGoal({ source: "voluntary", tier: 5, key: KEY, baseUrgency: 0.2, relatedColonistId: "zeke", relatedSocialTaskId: "conversation" }, "test", tick);
  const conversation = (tick: number) => beginExecution(taskDefinition("conversation"), offerGoal(tick), tick);
  const duplicate = withSuspendedGoal(withCurrentGoal(createColonist("c1", "Maya"), offerGoal(961)), suspendGoal(offerGoal(960)));

  it("a duplicate with no executions has both slots cleared", () => {
    const result = abandonOfferBackedGoalSlots(duplicate, null, null, KEY);
    expect(result.currentGoal).toBeNull();
    expect(result.suspendedGoal).toBeNull();
  });

  it("the current copy with a running execution is kept", () => {
    const result = abandonOfferBackedGoalSlots(duplicate, conversation(960), null, KEY);
    expect(result.currentGoal).toBe(duplicate.currentGoal);
    expect(result.suspendedGoal).toBeNull();
  });

  it("the suspended copy with a parked execution is kept", () => {
    const result = abandonOfferBackedGoalSlots(duplicate, null, interruptExecution({ ...conversation(950), elapsedTicks: 7 }), KEY);
    expect(result.currentGoal).toBeNull();
    expect(result.suspendedGoal).toBe(duplicate.suspendedGoal);
  });

  it("only the slot holding the key is cleared", () => {
    const other = commitGoal({ source: "voluntary", tier: 5, key: "voluntary:idle", baseUrgency: 0.2 }, "test", 959);
    const onlyCurrent = withSuspendedGoal(duplicate, suspendGoal(other));
    const r1 = abandonOfferBackedGoalSlots(onlyCurrent, null, null, KEY);
    expect(r1.currentGoal).toBeNull();
    expect(r1.suspendedGoal).toBe(onlyCurrent.suspendedGoal);
    const onlySuspended = withCurrentGoal(duplicate, other);
    const r2 = abandonOfferBackedGoalSlots(onlySuspended, null, null, KEY);
    expect(r2.currentGoal).toBe(onlySuspended.currentGoal);
    expect(r2.suspendedGoal).toBeNull();
  });
});

describe("F1 regression: pre-#193 v9 saves holding the duplicate still load and resolve (design §6.1 item 3)", () => {
  // Generated on main ed5ec5b (before ADR-28) by running the F1 fixtures of tick.test.ts for one
  // tick: c1 holds voluntary:social:conversation:zeke in BOTH slots, backed by one pending offer.
  const load = (name: string) => readFileSync(new URL(`./fixtures/pre193-f1-${name}.v9.json`, import.meta.url), "utf8");
  const KEY = "voluntary:social:conversation:zeke";

  /** Every tick: validate, and save/load is byte-identical. */
  function stepChecked(initial: SimulationState, ticks: number) {
    let state = initial;
    const events: TickEvent[] = [];
    for (let i = 0; i < ticks; i++) {
      const r = tick(state, 1);
      state = r.state;
      events.push(...r.events);
      validateSimulationState(state);
      const text = serialize(state);
      expect(serialize(deserialize(text))).toBe(text);
    }
    return { state, events };
  }

  for (const name of ["expiry", "accept", "parked"]) {
    it(`${name}: the fixture still holds the duplicate, validates, and round-trips byte-identically`, () => {
      const text = load(name);
      const state = deserialize(text);
      validateSimulationState(state);
      expect(serialize(state)).toBe(text);
      expect(c1(state).colonist.currentGoal?.key).toBe(KEY);
      expect(c1(state).colonist.suspendedGoal?.key).toBe(KEY);
      expect(state.socialOffers.offers.filter((o) => o.initiatorId === "c1" && o.status === "pending")).toHaveLength(1);
    });
  }

  it("expiry: the suspension resolves, the offer expires, and both slots are cleared", () => {
    const first = stepChecked(deserialize(load("expiry")), 1);
    expect(first.events).toContainEqual({ kind: "suspensionResolved", goalKey: KEY });
    expect(first.events).toContainEqual({ kind: "socialOfferResolved", offerId: 0, status: "expired", reason: "timeout" });
    expect(c1(first.state).colonist.currentGoal).toBeNull();
    expect(c1(first.state).colonist.suspendedGoal).toBeNull();
    expect(c1(first.state).execution).toBeNull();
    stepChecked(first.state, 15);
  });

  it("accept: the suspension resolves, the offer is accepted, and one copy runs the conversation", () => {
    const first = stepChecked(deserialize(load("accept")), 1);
    expect(first.events).toContainEqual({ kind: "socialOfferResolved", offerId: 0, status: "accepted", reason: null });
    expect(c1(first.state).colonist.currentGoal?.key).toBe(KEY);
    expect(c1(first.state).colonist.suspendedGoal).toBeNull();
    expect(c1(first.state).execution?.taskId).toBe("conversation");
    stepChecked(first.state, 15);
  });

  it("parked (progress 7): the parked conversation resumes, then the accepted offer restarts it from 0 on the same tick", () => {
    // Finding recorded in the PR, not changed here (no scope widening): Phase 6's acceptance
    // begins a fresh execution for the offer's goal and replaces the execution Phase 5 resumed
    // on the same tick, so the 7 parked ticks are dropped. Reachable only from a pre-#193 save
    // that holds the duplicate; under ADR-28 tick() no longer creates one.
    const before = deserialize(load("parked"));
    expect(c1(before).suspendedExecution?.elapsedTicks).toBe(7);
    const first = stepChecked(before, 1);
    expect(first.events).toContainEqual({ kind: "executionResumed", taskId: "conversation", goalKey: KEY, elapsedTicks: 7 });
    expect(first.events).toContainEqual({ kind: "socialOfferResolved", offerId: 1, status: "accepted", reason: null });
    expect(first.events.filter((e) => e.kind === "executionBegun")).toHaveLength(1);
    expect(c1(first.state).colonist.currentGoal?.key).toBe(KEY);
    expect(c1(first.state).colonist.suspendedGoal).toBeNull();
    expect(c1(first.state).suspendedExecution).toBeNull();
    expect(c1(first.state).execution?.taskId).toBe("conversation");
    expect(c1(first.state).execution?.elapsedTicks).toBe(1); // restarted, not 7 + 1
    stepChecked(first.state, 15);
  });
});
