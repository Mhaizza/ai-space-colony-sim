// #199 / ADR-30 — a critical-need goal that interrupted another goal runs until it completes or is
// blocked; only then does the parked goal resume. design/critical-need-resume.md §4 (R-A), §6.
// Hand-set needs, no seed hunt.
import { describe, expect, it } from "vitest";
import { advance, createClock } from "../core/clock.js";
import { createPrng } from "../core/prng.js";
import { deserialize, serialize } from "../core/serialization.js";
import { createDefaultPolicy } from "../world/policy.js";
import { createWorld } from "../world/world.js";
import { buildSnapshot } from "../world/snapshot.js";
import { createColonist, withCurrentGoal, withNeeds, withSuspendedGoal } from "../colonist/colonist.js";
import { createNeeds } from "../colonist/needs.js";
import { blockGoal, commitGoal, completeGoal, suspendGoal, type Goal, type GoalCandidate } from "../decision/goals.js";
import { outranksActionably, suspensionResolves } from "../decision/decide.js";
import { beginExecution, interruptExecution, type Execution } from "../task/execution.js";
import { taskDefinition, type TaskId } from "../task/tasks.js";
import { createDecisionLog, createEventLog } from "../records/logs.js";
import { createRelationshipStore } from "../colonist/relationships.js";
import { createPendingOffer, createSocialOfferStore } from "../task/socialOffers.js";
import { createFreshMemoryBaselines, tick, validateSimulationState, type SimulationState, type TickEvent } from "./tick.js";

const policy = createDefaultPolicy();
const FREE_START = policy.workTicks + policy.restTicks;

const WORK = "shiftAssignment:work";
const MEAL = "criticalNeed:hunger";
const SLEEP = "criticalNeed:rest";

function colonistWith(id: string, name: string, needs: Record<string, number>) {
  const patched = { ...createNeeds() } as Record<string, { level: number; ticksBelowLow: number }>;
  for (const [k, v] of Object.entries(needs)) patched[k] = { level: v, ticksBelowLow: 10 };
  return withNeeds(createColonist(id, name), patched as ReturnType<typeof createNeeds>);
}

function soloState(tickOfDay: number, needs: Record<string, number>, foodStock: number): SimulationState {
  return {
    clock: advance(createClock(), tickOfDay),
    world: { ...createWorld(), foodStock },
    policy,
    colonists: [{ colonist: colonistWith("c1", "Maya", needs), execution: null, suspendedExecution: null, ...createFreshMemoryBaselines() }],
    prng: createPrng(1),
    hasBootstrapped: true,
    eventLog: createEventLog(),
    decisionLog: createDecisionLog(),
    relationships: createRelationshipStore(),
    socialOffers: createSocialOfferStore(),
  };
}

const workGoal = (at: number) => commitGoal({ source: "shiftAssignment", tier: 3, key: WORK, baseUrgency: 0.5 }, "test work", at);
const mealGoal = (at: number) =>
  commitGoal({ source: "criticalNeed", tier: 2, key: MEAL, baseUrgency: 0.9, relatedNeed: "hunger" }, "test meal", at);

/** c1 mid-shift on shiftAssignment:work (tier 3) with 5 ticks of progress. */
function working(needs: Record<string, number>, foodStock: number, tickOfDay = 10): SimulationState {
  const s = soloState(tickOfDay, needs, foodStock);
  const goal = workGoal(tickOfDay - 5);
  const execution = { ...beginExecution(taskDefinition("workAtWorkstation"), goal, tickOfDay - 5), elapsedTicks: 5 };
  const [c] = s.colonists;
  return { ...s, colonists: [{ ...c!, colonist: withCurrentGoal(c!.colonist, goal), execution }] };
}

const c1 = (s: SimulationState) => s.colonists[0]!;
const count = (events: readonly TickEvent[], kind: TickEvent["kind"]) => events.filter((e) => e.kind === kind).length;

/**
 * One tick, validated, plus the F check: a critical-need goal that is active in the current slot
 * never leaves it without a completion, a blockage or a trigger-2 interruption on the same tick.
 */
function stepOne(state: SimulationState): { state: SimulationState; events: readonly TickEvent[] } {
  const r = tick(state, 1);
  validateSimulationState(r.state);
  for (let i = 0; i < state.colonists.length; i++) {
    const before = state.colonists[i]!.colonist.currentGoal;
    const after = r.state.colonists[i]!.colonist.currentGoal;
    if (before === null || before.source !== "criticalNeed" || before.status !== "active") continue;
    if (after !== null && after.key === before.key && after.adoptedAtTick === before.adoptedAtTick) continue;
    const explained = r.events.some(
      (e) =>
        ((e.kind === "completion" || e.kind === "blockage") && e.goalKey === before.key) ||
        (e.kind === "higherPriorityCondition" && e.interruptedGoalKey === before.key),
    );
    expect(explained, `${before.key} left the slot silently at tick ${r.state.clock.tick}`).toBe(true);
  }
  return r;
}

/** Steps until a tick's events satisfy `done`; returns every state and event on the way. */
function stepUntil(initial: SimulationState, done: (events: readonly TickEvent[]) => boolean, limit: number) {
  let state = initial;
  const all: TickEvent[] = [];
  for (let ticks = 1; ticks <= limit; ticks++) {
    const r = stepOne(state);
    state = r.state;
    all.push(...r.events);
    if (done(r.events)) return { state, last: r.events, all, ticks };
  }
  throw new Error(`condition not reached in ${limit} ticks`);
}
const completed = (key: string) => (events: readonly TickEvent[]) => events.some((e) => e.kind === "completion" && e.goalKey === key);

describe("#199 scenarios (ADR-30, R-A)", () => {
  const meals: readonly { name: string; need: "hunger" | "rest"; key: string; task: TaskId; start: number; critical: number; full: number; bound: number }[] = [
    { name: "H1 critical hunger", need: "hunger", key: MEAL, task: "eatAtFoodStation", start: 0.05, critical: 0.12, full: 0.85, bound: 45 },
    { name: "R1 critical rest", need: "rest", key: SLEEP, task: "restAtBunk", start: 0.08, critical: 0.1, full: 0.9, bound: 260 },
  ];

  for (const m of meals) {
    it(`${m.name} mid-shift: runs past the critical threshold to the satisfaction point, then work resumes`, () => {
      const first = stepOne(working({ [m.need]: m.start }, 100));
      expect(c1(first.state).colonist.currentGoal?.key).toBe(m.key);
      expect(c1(first.state).colonist.suspendedGoal?.key).toBe(WORK);

      let state = first.state;
      let heldAboveCritical = 0;
      let events: readonly TickEvent[] = [];
      for (let i = 0; i < m.bound && !completed(m.key)(events); i++) {
        const r = stepOne(state);
        state = r.state;
        events = r.events;
        if (completed(m.key)(events)) break;
        expect(count(events, "suspensionResolved")).toBe(0);
        expect(c1(state).colonist.currentGoal?.key).toBe(m.key);
        expect(c1(state).colonist.suspendedGoal?.key).toBe(WORK);
        if (c1(state).colonist.needs[m.need].level > m.critical) heldAboveCritical++;
      }
      expect(heldAboveCritical).toBeGreaterThan(10);
      expect(events).toContainEqual({ kind: "completion", goalKey: m.key, taskId: m.task });
      expect(c1(state).colonist.needs[m.need].level).toBeGreaterThanOrEqual(m.full);
      expect(events).toContainEqual({ kind: "suspensionResolved", goalKey: WORK });
      expect(events).toContainEqual({ kind: "executionResumed", taskId: "workAtWorkstation", goalKey: WORK, elapsedTicks: 5 });
      expect(c1(state).colonist.currentGoal?.key).toBe(WORK);
      expect(c1(state).colonist.currentGoal?.adoptedAtTick).toBe(5);
      expect(c1(state).execution?.elapsedTicks).toBe(6);
      expect(c1(state).colonist.suspendedGoal).toBeNull();
      expect(c1(state).suspendedExecution).toBeNull();
    });
  }

  it("H2 food runs out mid-meal above the critical threshold: the meal is blocked and work resumes on that tick", () => {
    // 0.5 food = 10 ticks of eating: hunger is past critical and far below 0.85 when it runs out.
    const first = stepOne(working({ hunger: 0.05 }, 0.5));
    const r = stepUntil(first.state, (e) => count(e, "blockage") > 0, 20);
    expect(c1(r.state).colonist.needs.hunger.level).toBeGreaterThan(0.12);
    expect(c1(r.state).colonist.needs.hunger.level).toBeLessThan(0.85);
    expect(r.last.some((e) => e.kind === "blockage" && e.goalKey === MEAL)).toBe(true);
    expect(r.last).toContainEqual({ kind: "suspensionResolved", goalKey: WORK });
    expect(count(r.all, "suspensionResolved")).toBe(1);
    expect(c1(r.state).colonist.currentGoal?.key).toBe(WORK);
    expect(c1(r.state).colonist.currentGoal?.adoptedAtTick).toBe(5);
    expect(c1(r.state).execution?.elapsedTicks).toBe(6);
  });

  it("H3 the shift ends during the meal: work resumes after completion, completes on the next tick, leaves nothing stale", () => {
    const shiftEnd = policy.workTicks;
    const first = stepOne(working({ hunger: 0.05 }, 100, shiftEnd - 10));
    const r = stepUntil(first.state, completed(MEAL), 45);
    expect(r.state.clock.tick).toBeGreaterThan(shiftEnd);
    expect(count(r.all, "shiftBoundary")).toBe(1);
    expect(count(r.all, "suspensionResolved")).toBe(1);
    expect(c1(r.state).colonist.currentGoal?.key).toBe(WORK);
    const next = stepOne(r.state);
    expect(next.events).toContainEqual({ kind: "completion", goalKey: WORK, taskId: "workAtWorkstation" });
    expect(c1(next.state).colonist.currentGoal?.key).not.toBe(WORK);
    expect(c1(next.state).execution?.taskId).not.toBe("workAtWorkstation");
    expect(c1(next.state).colonist.suspendedGoal).toBeNull();
    expect(c1(next.state).suspendedExecution).toBeNull();
  });

  it("H4 rest goes critical while a critical meal runs: the meal completes, then work stays parked through the sleep", () => {
    const first = stepOne(working({ hunger: 0.05, rest: 0.11 }, 100));
    const meal = stepUntil(first.state, completed(MEAL), 45);
    expect(c1(meal.state).colonist.needs.rest.level).toBeLessThan(0.1);
    expect(count(meal.all, "suspensionResolved")).toBe(0);
    expect(c1(meal.state).colonist.currentGoal?.key).toBe(SLEEP);
    expect(c1(meal.state).colonist.suspendedGoal?.key).toBe(WORK);
    const sleep = stepUntil(meal.state, completed(SLEEP), 260);
    expect(count(sleep.all, "suspensionResolved")).toBe(1);
    expect(count([...meal.all, ...sleep.all], "suspensionOverflow")).toBe(0);
    expect(c1(sleep.state).colonist.currentGoal?.key).toBe(WORK);
    expect(c1(sleep.state).colonist.currentGoal?.adoptedAtTick).toBe(5);
  });

  it("save/load in the middle of a held meal continues byte-identically", () => {
    let state = stepOne(working({ hunger: 0.05 }, 100)).state;
    for (let i = 0; i < 10; i++) state = stepOne(state).state;
    expect(c1(state).colonist.currentGoal?.key).toBe(MEAL);
    expect(c1(state).colonist.suspendedGoal?.key).toBe(WORK);
    let loaded = deserialize(serialize(state));
    expect(serialize(loaded)).toBe(serialize(state));
    for (let i = 0; i < 60; i++) {
      state = stepOne(state).state;
      loaded = stepOne(loaded).state;
    }
    expect(c1(state).colonist.currentGoal?.key).toBe(WORK);
    expect(serialize(loaded)).toBe(serialize(state));
  });

  it("O an offer parked behind a held sleep expires: both slots end clean and nothing stale resumes", () => {
    const KEY = "voluntary:social:conversation:c2";
    const at = FREE_START + 10;
    const base = soloState(at, { rest: 0.05 }, 100);
    const offerGoal = commitGoal(
      { source: "voluntary", tier: 5, key: KEY, baseUrgency: 0.2, relatedColonistId: "c2", relatedSocialTaskId: "conversation" },
      "test offer",
      at,
    );
    const offers = createPendingOffer({
      store: createSocialOfferStore(),
      initiatorId: "c1",
      responderId: "c2",
      action: "conversation",
      createdAtTick: at,
      responseDelayTicks: 1,
      offerTimeoutTicks: 30,
    });
    const [a] = base.colonists;
    const state: SimulationState = {
      ...base,
      colonists: [
        { ...a!, colonist: withCurrentGoal(a!.colonist, offerGoal) },
        { colonist: colonistWith("c2", "Zeke", {}), execution: null, suspendedExecution: null, ...createFreshMemoryBaselines() },
      ],
      socialOffers: offers.store,
    };
    const first = stepOne(state);
    expect(c1(first.state).colonist.currentGoal?.key).toBe(SLEEP);
    expect(c1(first.state).colonist.suspendedGoal?.key).toBe(KEY);

    const expiry = stepUntil(first.state, (e) => count(e, "socialOfferResolved") > 0, 40);
    expect(expiry.last).toContainEqual({ kind: "socialOfferResolved", offerId: 0, status: "expired", reason: "timeout" });
    expect(c1(expiry.state).colonist.suspendedGoal).toBeNull();
    expect(c1(expiry.state).suspendedExecution).toBeNull();
    expect(c1(expiry.state).colonist.currentGoal?.key).toBe(SLEEP);

    const sleep = stepUntil(expiry.state, completed(SLEEP), 260);
    expect(count(sleep.all, "suspensionResolved")).toBe(0);
    expect(count(sleep.all, "executionResumed")).toBe(0);
    // A conversation may be chosen again, but only as a fresh decision: the parked goal is gone.
    const next = c1(sleep.state).colonist.currentGoal;
    expect(next === null || next.adoptedAtTick > at).toBe(true);
    expect(c1(sleep.state).colonist.suspendedGoal).toBeNull();
  });
});

describe("suspensionResolves (decision-loop §2 trigger 6)", () => {
  const snapshotWith = (foodStock: number) => buildSnapshot(advance(createClock(), 10), policy, { ...createWorld(), foodStock });
  const snapshot = snapshotWith(100);
  const parked = suspendGoal(workGoal(5));
  const meal = mealGoal(10);
  const eating = beginExecution(taskDefinition("eatAtFoodStation"), meal, 10);
  const hungerCritical: GoalCandidate = { source: "criticalNeed", tier: 2, key: MEAL, baseUrgency: 0.9, relatedNeed: "hunger" };
  // A tier-1 candidate built by hand: Stage 1 generates none (ADR-01).
  const survival: GoalCandidate = { source: "survivalCondition", tier: 1, key: "survivalCondition:test", baseUrgency: 1 };
  const resolves = (current: Goal | null, execution: Execution | null, candidates: readonly GoalCandidate[] = []) =>
    suspensionResolves(current, execution, parked, candidates, [], snapshot);

  it("T1 a tier-1 candidate during a critical meal interrupts the meal and does not resolve the suspension", () => {
    expect(outranksActionably([survival], meal.tier, [], snapshot)).toBe(true); // (i) trigger 2
    expect(resolves(meal, eating, [survival])).toBe(false); // (ii) trigger 6, held by R-A
    expect(resolves(null, null, [survival])).toBe(false); // and by ADR-28 D3 without the hold
  });

  it("F2 critical goal active with its execution in progress: held, with or without an outranking candidate", () => {
    expect(resolves(meal, eating)).toBe(false);
    expect(resolves(meal, eating, [hungerCritical])).toBe(false);
  });

  it("F2 every other shape of the current slot is not held: the ADR-28 test decides", () => {
    const shapes: readonly [string, Goal | null, Execution | null][] = [
      ["active, no execution", meal, null],
      ["blocked", blockGoal(meal), null],
      ["completed", completeGoal(meal), { ...eating, status: "completed" }],
      ["interrupted execution", meal, interruptExecution(eating)],
      ["execution of another goal", meal, { ...eating, goalKey: WORK }],
      ["no current goal", null, null],
    ];
    for (const [name, current, execution] of shapes) {
      expect(resolves(current, execution), name).toBe(true);
      expect(resolves(current, execution, [hungerCritical]), name).toBe(false);
    }
  });

  it("F2 other goal sources are unchanged, even active with an execution", () => {
    const sources = [
      { source: "survivalCondition", tier: 1, key: "survivalCondition:test" },
      { source: "shiftAssignment", tier: 3, key: WORK },
      { source: "lowNeed", tier: 4, key: "lowNeed:hunger" },
      { source: "voluntary", tier: 5, key: "voluntary:idle" },
    ] as const;
    for (const s of sources) {
      const goal = commitGoal({ ...s, baseUrgency: 0.5 }, "test", 10);
      const execution = { ...eating, goalKey: goal.key };
      expect(resolves(goal, execution), s.source).toBe(true);
      expect(resolves(goal, execution, [hungerCritical]), s.source).toBe(false);
    }
  });

  for (const c of [
    { name: "with food gone and hunger critical", hunger: 0.05, food: 0 },
    { name: "with no candidate outranking", hunger: 0.6, food: 100 },
  ]) {
    it(`F2 a loaded v9 save with an active critical goal and no execution does not stay parked (${c.name})`, () => {
      const base = soloState(10, { hunger: c.hunger }, c.food);
      const [a] = base.colonists;
      const parkedExecution = interruptExecution({ ...beginExecution(taskDefinition("workAtWorkstation"), workGoal(5), 5), elapsedTicks: 5 });
      const shaped: SimulationState = {
        ...base,
        colonists: [
          { ...a!, colonist: withSuspendedGoal(withCurrentGoal(a!.colonist, mealGoal(8)), parked), suspendedExecution: parkedExecution },
        ],
      };
      const loaded = deserialize(serialize(shaped));
      const first = tick(loaded, 1);
      expect(first.events).toContainEqual({ kind: "suspensionResolved", goalKey: WORK });
      expect(c1(first.state).colonist.currentGoal?.key).toBe(WORK);
    });
  }
});
