// Build Step 10 — main/CLI tests: deterministic seeded runs, identical-arguments identical
// output, save/load continuation, replay verification success and failure paths, input
// validation and rejection.

import { describe, expect, it } from "vitest";
import { continueRun, demoRun, runCli, verifySaveReplay } from "./main.js";
import { createInitialState, run } from "./simulation/run.js";
import { deserialize, serialize } from "./core/serialization.js";
import { advance, createClock } from "./core/clock.js";
import { createPrng } from "./core/prng.js";
import { createColonist, withCurrentGoal, withNeeds, withStress } from "./colonist/colonist.js";
import { createNeeds } from "./colonist/needs.js";
import { applyInteraction, createRelationshipStore, pairView, perspective } from "./colonist/relationships.js";
import { commitGoal } from "./decision/goals.js";
import { beginExecution } from "./task/execution.js";
import { taskDefinition } from "./task/tasks.js";
import { createDefaultPolicy } from "./world/policy.js";
import { createWorld } from "./world/world.js";
import { CONFLICT_TUNING, MEMORY_TUNING, TASK_TUNING } from "./config/tuning.js";
import { createFreshMemoryBaselines, tick, type ColonistRuntime, type SimulationState } from "./simulation/tick.js";
import type { MemoryEntry } from "./colonist/memory.js";
import { verifyReplay } from "./replay/replay.js";
import { createDecisionLog, createEventLog } from "./records/logs.js";

describe("deterministic run from seed", () => {
  it("the same seed and tick count produce an identical result, including the save string", () => {
    expect(demoRun(7, 200)).toEqual(demoRun(7, 200));
  });

  it("different seeds produce different results", () => {
    expect(demoRun(1, 200)).not.toEqual(demoRun(2, 200));
  });

  it("the summary reflects the requested tick count", () => {
    expect(demoRun(7, 250).summary.tick).toBe(250);
  });

  it("every demonstration run's own replay verification is a match", () => {
    expect(demoRun(7, 300).replay.kind).toBe("match");
  });
});

describe("same arguments produce identical output (CLI)", () => {
  it("runCli returns byte-identical output for identical argv", () => {
    const args = ["run", "--seed", "7", "--ticks", "200"];
    expect(runCli(args)).toBe(runCli(args));
  });

  it("run output is parseable structured JSON carrying summary, replay line, and save", () => {
    const parsed = JSON.parse(runCli(["run", "--seed", "1", "--ticks", "100"]));
    expect(parsed.command).toBe("run");
    expect(parsed.summary.tick).toBe(100);
    expect(parsed.replay).toContain("match");
    expect(typeof parsed.save).toBe("string");
    expect(parsed.summary.recentEvents.length).toBeLessThanOrEqual(5);
  });
});

describe("load serialized state and continue identically", () => {
  it("continuing a save reaches the same state as an uninterrupted run of the same total length", () => {
    const uninterrupted = demoRun(7, 300);
    const midpoint = demoRun(7, 200);
    const continued = continueRun(midpoint.save, 100);
    expect(continued.save).toBe(uninterrupted.save);
    expect(continued.summary).toEqual(uninterrupted.summary);
  });

  it("the CLI continue command produces the same final summary as the API path", () => {
    const midpoint = demoRun(7, 200);
    const parsed = JSON.parse(runCli(["continue", "--ticks", "100", "--save", midpoint.save]));
    expect(parsed.command).toBe("continue");
    expect(parsed.summary.tick).toBe(300);
    expect(parsed.save).toBe(demoRun(7, 300).save);
  });
});

describe("replay verification paths", () => {
  it("succeeds for an untampered save with the correct seed", () => {
    const output = demoRun(7, 150);
    expect(verifySaveReplay(output.save, 7).kind).toBe("match");
  });

  it("reports divergence for a tampered (structurally valid) record payload", () => {
    const output = demoRun(7, 150);
    const saved = JSON.parse(output.save);
    // reason: `saved` is untyped JSON.parse output being searched before it's deliberately
    // tampered with below — typing this record shape here would need the same unsafe cast
    // deserialize()'s own tests already justify (core/serialization.test.ts's RawSave).
    const idx = saved.eventLog.findIndex((r: any) => r.event.kind === "executionProgressed");
    expect(idx).toBeGreaterThanOrEqual(0);
    saved.eventLog[idx].event.elapsedTicks += 1;
    const result = verifySaveReplay(JSON.stringify(saved), 7);
    expect(result.kind).toBe("divergence");
    if (result.kind === "divergence") {
      expect(result.log).toBe("event");
      expect(result.index).toBe(idx);
      expect(result.recordKind).toBe("executionProgressed");
    }
  });

  it("reports divergence when verifying against the wrong seed — returned, never thrown", () => {
    const output = demoRun(7, 150);
    expect(verifySaveReplay(output.save, 8).kind).toBe("divergence");
  });

  it("REGRESSION: succeeds for an untampered save whose initial state carried a roster entry", () => {
    // verifySaveReplay rebuilds its own replay baseline via createInitialState — every field
    // deserialize() restores onto SimulationState has to be threaded through that
    // reconstruction too, or the rebuilt baseline silently diverges from the saved state.
    // roster (Stage 2 Slice 2) was the one instance of this actually happening.
    const zeke = { id: "zeke", name: "Zeke", skills: [], baseTraits: [] as const };
    const initial = createInitialState(7, "c1", "Maya", ["engineering"], [], [zeke]);
    const final = run(initial, 150).finalState;
    const result = verifySaveReplay(serialize(final), 7);
    expect(result.kind).toBe("match");
  });

  it("the CLI verify command carries both the summary line and the structured result", () => {
    const output = demoRun(7, 100);
    const parsed = JSON.parse(runCli(["verify", "--seed", "7", "--save", output.save]));
    expect(parsed.command).toBe("verify");
    expect(parsed.replay).toContain("match");
    expect(parsed.result.kind).toBe("match");
  });
});

describe("input rejection", () => {
  it("rejects an invalid tick count (negative, non-integer, non-numeric)", () => {
    expect(() => demoRun(1, -5)).toThrow();
    expect(() => demoRun(1, 1.5)).toThrow();
    expect(() => runCli(["run", "--seed", "1", "--ticks", "abc"])).toThrow();
  });

  it("rejects an invalid seed (NaN, non-integer, non-numeric)", () => {
    expect(() => demoRun(Number.NaN, 10)).toThrow();
    expect(() => demoRun(1.5, 10)).toThrow();
    expect(() => runCli(["run", "--seed", "abc", "--ticks", "10"])).toThrow();
  });

  it("rejects malformed serialized input on continue and verify", () => {
    expect(() => continueRun("{not valid json", 10)).toThrow();
    expect(() => verifySaveReplay("42", 1)).toThrow();
    expect(() => runCli(["continue", "--ticks", "10", "--save", "{oops"])).toThrow();
  });

  it("rejects unknown commands and malformed flag pairs", () => {
    expect(() => runCli(["explode"])).toThrow(/Unknown command/);
    expect(() => runCli(["run", "--seed"])).toThrow();
    expect(() => runCli(["run", "seed", "1"])).toThrow();
    expect(() => runCli(["run", "--ticks", "10"])).toThrow(/--seed/);
  });
});

// --- Stage 2 Slice 9 — cross-slice validation sweep (design/stage-2-validation-plan.md §4/§5).
// Test-only; no prototype/src production module is added or changed by this slice.

const ZEKE = { id: "zeke", name: "Zeke", skills: [] as readonly string[], baseTraits: [] as const };
const ADA = { id: "ada", name: "Ada", skills: [] as readonly string[], baseTraits: [] as const };
const FREE_START = createDefaultPolicy().workTicks + createDefaultPolicy().restTicks;

const runtimeOf = (state: SimulationState, id: string): ColonistRuntime =>
  state.colonists.find((r) => r.colonist.identity.id === id)!;

function patchColonist(state: SimulationState, id: string, patch: Partial<ColonistRuntime>): SimulationState {
  return {
    ...state,
    colonists: state.colonists.map((rt) => (rt.colonist.identity.id === id ? { ...rt, ...patch } : rt)),
  };
}

/** Two fully simulated colonists parked at the start of the free period, ready to be posed mid-action. */
function freeStartPair(seed: number): SimulationState {
  const base = createInitialState(seed, "c1", "Maya", [], [], [ZEKE]);
  const posed = patchColonist(base, "c1", {
    colonist: withNeeds(runtimeOf(base, "c1").colonist, {
      ...createNeeds(),
      social: { level: 0.45, ticksBelowLow: 0 },
      purpose: { level: 0.5, ticksBelowLow: 0 },
    } as ReturnType<typeof createNeeds>),
  });
  return { ...posed, clock: advance(createClock(), FREE_START), hasBootstrapped: true };
}

/** Gives zeke his own valid, non-interfering pair so these fixtures test one action at a time. */
function withIdleZeke(state: SimulationState, stressLevel = 0): SimulationState {
  const t = state.clock.tick;
  const zekeGoal = commitGoal({ source: "voluntary", tier: 5, key: "voluntary:idle", baseUrgency: 0.2 }, "fixture idle", t);
  const zeke = runtimeOf(state, "zeke").colonist;
  const needs = { ...createNeeds(), social: { level: 0.45, ticksBelowLow: 0 }, purpose: { level: 0.5, ticksBelowLow: 0 } } as ReturnType<typeof createNeeds>;
  return patchColonist(state, "zeke", {
    colonist: withStress(withNeeds(withCurrentGoal(zeke, zekeGoal), needs), { level: stressLevel }),
    execution: beginExecution(taskDefinition("idlePresence"), zekeGoal, t),
    stressBaseline: stressLevel,
  });
}

/**
 * §4 / v0.3.1 assertion shape for a save taken mid-action: continuing from a mid-run save must
 * land where an uninterrupted run of the same total length lands. Both sides go through
 * `continueRun`, so the only difference is the extra serialize/deserialize round trip at
 * `splitAt`.
 */
function continuationParity(state: SimulationState, splitAt: number, total: number) {
  const save = serialize(state);
  const uninterrupted = continueRun(save, total);
  const midpoint = continueRun(save, splitAt);
  const continued = continueRun(midpoint.save, total - splitAt);
  return { uninterrupted, midpoint, continued };
}

/**
 * Plan §4 assertion shape: summary equality, decoded-state equality, replay match, and — restored
 * now that issue #163's encoding defect is fixed — literal `continued.save === uninterrupted.save`.
 */
function expectSameContinuedState(parity: ReturnType<typeof continuationParity>): void {
  expect(parity.continued.summary).toEqual(parity.uninterrupted.summary);
  expect(deserialize(parity.continued.save)).toEqual(deserialize(parity.uninterrupted.save));
  expect(parity.continued.replay.kind).toBe("match");
  expect(parity.uninterrupted.replay.kind).toBe("match");
  // §4 v0.3.1 asked for this comparison to come back once #163 was fixed: the extra
  // serialize/deserialize round trip at `splitAt` must not change a single byte of the save.
  expect(parity.continued.save).toBe(parity.uninterrupted.save);
}

describe("Stage 2 Slice 9 — save/load continuation from a mid-action save (validation plan §4)", () => {
  it("continues identically from a save taken mid-pending social offer at the respondable boundary", () => {
    // §4 save point 1: "respondable but not yet resolved". Hand-posed so clock.tick already
    // equals respondableAtTick while status is still pending — a state a completed tick cannot
    // leave behind (that tick would resolve the offer), which is exactly the mid-action seam.
    const base = withIdleZeke(freeStartPair(7));
    const t = base.clock.tick;
    const goal = commitGoal(
      { source: "voluntary", tier: 5, key: "voluntary:social:conversation:zeke", baseUrgency: 0.2, relatedColonistId: "zeke", relatedSocialTaskId: "conversation" },
      "mid-offer fixture",
      t,
    );
    const state: SimulationState = {
      ...patchColonist(base, "c1", { colonist: withCurrentGoal(runtimeOf(base, "c1").colonist, goal) }),
      socialOffers: {
        offers: [
          {
            id: 0,
            initiatorId: "c1",
            responderId: "zeke",
            action: "conversation",
            createdAtTick: t - 1,
            respondableAtTick: t,
            expiresAtTick: t + 7,
            status: "pending",
            resolvedAtTick: null,
            reason: null,
          },
        ],
        nextOfferSequence: 1,
      },
    };

    // splitAt 0: the posed state IS the mid-action save (already at the respondable boundary).
    const parity = continuationParity(state, 0, 20);
    const offer = parity.midpoint.summary.socialOffers[0]!;
    expect(offer.status).toBe("pending");
    expect(parity.midpoint.summary.tick).toBe(offer.respondableAtTick);
    expectSameContinuedState(parity);
  });

  it("continues identically from a save taken mid-accepted-Comfort execution", () => {
    const base = withIdleZeke(freeStartPair(7), 0.9);
    const t = base.clock.tick;
    const goal = commitGoal(
      { source: "voluntary", tier: 5, key: "voluntary:social:comfort:zeke", baseUrgency: 0.2, relatedColonistId: "zeke", relatedSocialTaskId: "comfort" },
      "mid-comfort fixture",
      t,
    );
    const state: SimulationState = {
      ...patchColonist(base, "c1", {
        colonist: withCurrentGoal(runtimeOf(base, "c1").colonist, goal),
        execution: beginExecution(taskDefinition("comfort"), goal, t),
      }),
      socialOffers: {
        offers: [
          {
            id: 0,
            initiatorId: "c1",
            responderId: "zeke",
            action: "comfort",
            createdAtTick: t - 1,
            respondableAtTick: t,
            expiresAtTick: t + 3,
            status: "accepted",
            resolvedAtTick: t,
            reason: null,
          },
        ],
        nextOfferSequence: 1,
      },
    };

    const parity = continuationParity(state, 4, 20);
    const comforter = parity.midpoint.summary.colonists.find((c) => c.identity.id === "c1")!;
    expect(comforter.execution?.taskId).toBe("comfort");
    expect(comforter.execution!.elapsedTicks).toBeGreaterThan(0); // genuinely mid-execution
    expectSameContinuedState(parity);
  });

  it("continues identically from a save taken mid-In-Conflict window", () => {
    const base = withIdleZeke(freeStartPair(7));
    const t = base.clock.tick;
    const untilTick = t + 8;
    const state = patchColonist(patchColonist(base, "c1", { inConflictUntilTick: untilTick }), "zeke", {
      inConflictUntilTick: untilTick,
    });

    const parity = continuationParity(state, 3, 20);
    // ADR-25: an unexpired window is live state at the save point, not a decoration.
    expect(parity.midpoint.summary.tick).toBeLessThan(untilTick);
    expect(parity.midpoint.summary.colonists.every((c) => c.ambientState === "inConflict")).toBe(true);
    expectSameContinuedState(parity);
    // The window expires on schedule after the round trip rather than being re-based on load.
    expect(deserialize(parity.continued.save).colonists.every((r) => r.inConflictUntilTick === untilTick)).toBe(true);
  });

  it("continues identically from a save taken mid-suspended-goal", () => {
    // Organic rather than hand-posed: run until a higher-tier need actually interrupts the
    // voluntary goal, so the suspended pair under test is one the simulation really produced.
    let state = freeStartPair(7);
    state = patchColonist(state, "c1", {
      colonist: withNeeds(runtimeOf(state, "c1").colonist, {
        ...createNeeds(),
        hunger: { level: 0.402, ticksBelowLow: 0 },
      } as ReturnType<typeof createNeeds>),
    });
    state = { ...state, hasBootstrapped: false };
    // The split point itself has to land inside the suspension, so it is measured rather than
    // guessed: advance from the origin until the suspended pair exists, and split exactly there.
    let splitAt = -1;
    let probe = state;
    for (let i = 1; i <= 200 && splitAt < 0; i++) {
      probe = tick(probe, 1).state;
      if (probe.colonists.some((r) => r.suspendedExecution !== null)) splitAt = i;
    }
    expect(splitAt).toBeGreaterThan(0);
    expect(runtimeOf(probe, "c1").colonist.suspendedGoal?.status).toBe("suspended");

    const parity = continuationParity(state, splitAt, splitAt + 20);
    const saved = parity.midpoint.summary.colonists.find((c) => c.identity.id === "c1")!;
    expect(saved.suspendedGoal?.status).toBe("suspended");
    expect(saved.suspendedExecution?.status).toBe("interrupted");
    expectSameContinuedState(parity);
  });
});

describe("Stage 2 Slice 9 — issue #163: serialize() is byte-stable across a MemoryEntry round trip", () => {
  it("a save string survives serialize→deserialize→serialize unchanged once a colonist holds memories", () => {
    // Regression test for issue #163 (core/serialization.ts). serialize is JSON.stringify, so it
    // records key insertion order; deserialize used to rebuild a MemoryEntry in a different key
    // order than memory.ts uses when forming one live, so two encodings of the same state differed
    // as strings while comparing equal as states. readMemory now rebuilds entries in memory.ts's
    // formation order, so the round trip must reproduce the save byte for byte.
    const base = withIdleZeke(freeStartPair(7));
    const live = run(base, 5).finalState;
    expect(live.colonists.some((r) => r.colonist.memory.length > 0)).toBe(true);

    const save = serialize(live);
    const roundTripped = deserialize(save);
    expect(roundTripped).toEqual(live);
    expect(serialize(roundTripped)).toBe(save);
  });
});

describe("issue #186 — byte-stable save round trip at 8 colonists", () => {
  it("an 8-colonist one-day save survives serialize→deserialize→serialize unchanged, with the live decisionLog", () => {
    // ADR-27 Validation: the round trip must hold at 3 and 8 colonists. Same roster shape as the
    // #186 size measurement (colonist-1..8, traits cycling after an untraited first colonist),
    // kept to one in-game day so the suite stays fast.
    const traits = ["driven", "resilient", "gregarious", "wary"] as const;
    const roster = Array.from({ length: 7 }, (_, i) => ({
      id: `colonist-${i + 2}`,
      name: `C${i + 2}`,
      skills: [],
      baseTraits: [traits[(i + 1) % 4]!],
    }));
    const live = run(createInitialState(1, "colonist-1", "C1", [], [], roster), 1440).finalState;
    expect(live.colonists).toHaveLength(8);
    expect(live.decisionLog.length).toBeGreaterThan(0);

    const save = serialize(live);
    const loaded = deserialize(save);
    expect(loaded.decisionLog).toEqual(live.decisionLog);
    expect(serialize(loaded)).toBe(save);
  });
});

describe("Stage 2 Slice 9 — multi-action fixed-seed replay integration (validation plan §5)", () => {
  // Seed chosen by the same seed-hunt pattern tick.test.ts's Confrontation block already uses,
  // and for the same reason: a fired Confrontation and social activity both have to appear in one
  // organic multi-colonist run for the replay/determinism half of §5.
  const SEED = 17;
  // Just under two in-game days. #176 C1 changed this seed's trace: its only relational memory
  // before day 6 (ada about maya, tick 1931) is evicted from ada's bounded pool by tick 2880, and
  // the #163 guard below needs all three memory types in the final save, so the run stops at 2640.
  const TICKS = 2640;
  const initial = () => createInitialState(SEED, "maya", "Maya", [], [], [ZEKE, ADA]);

  it("a fixed-seed three-colonist run reproduces byte-identically and verifies as a replay match", () => {
    const first = run(initial(), TICKS);
    const second = run(initial(), TICKS);

    // Byte-identical event and decision logs across two independent runs from the same state.
    expect(serialize(first.finalState)).toBe(serialize(second.finalState));
    expect(first.finalState.eventLog).toEqual(second.finalState.eventLog);
    expect(first.finalState.decisionLog).toEqual(second.finalState.decisionLog);
    expect(first.events).toEqual(second.events);

    // Terminal state matches through replay.ts's generic STATE_FIELDS diff — zero divergence.
    expect(verifyReplay(initial(), first.finalState).kind).toBe("match");
    // And through the save-level entry point a caller would actually use.
    expect(verifySaveReplay(serialize(first.finalState), SEED).kind).toBe("match");

    // Issue #163 guard across every memory reader: this run's final state holds deprivation,
    // condition and relational memories, and its save must survive a load round trip unchanged.
    const memoryTypes = new Set(first.finalState.colonists.flatMap((r) => r.colonist.memory.map((m) => m.type)));
    expect([...memoryTypes].sort()).toEqual(["condition", "deprivation", "relational"]);
    const save = serialize(first.finalState);
    expect(serialize(deserialize(save))).toBe(save);
  });

/**
   * One hand-authored initial state, then a single continuous `run()` — one seed, one clock,
   * one event/decision log. No mid-run rewrites. Starts a few ticks before free→work so the
   * parallel pending offers (distinct responders) accept during free time, Shared Meal is the
   * eating overlay already in progress, and Confrontation can fire in the same trace once the
   * hostile pair lands on the shared workstation module at work start.
   *
   * Offer id order is Comfort → Conversation → Shared Downtime: ascending-id acceptance draws
   * consume the PRNG in that order. Seed 1's first three draws sit under Comfort's acquainted
   * band (0.65) and Conversation/Shared-Downtime's (0.55); putting Comfort last (as id 2) would
   * land on a failing draw for several nearby seeds including 7.
   */
  function continuousMultiActionInitial(seed: number): SimulationState {
    const policy = createDefaultPolicy();
    // Leave a short free window for offers to accept, then cross into work in the same run.
    const t = FREE_START + policy.freeTicks - 4;
    const socialGoal = (
      initiatorId: string,
      action: "conversation" | "sharedDowntime" | "comfort",
      responderId: string,
    ) =>
      commitGoal(
        {
          source: "voluntary",
          tier: 5,
          key: `voluntary:social:${action}:${responderId}`,
          baseUrgency: 0.2,
          relatedColonistId: responderId,
          relatedSocialTaskId: action,
        },
        `${initiatorId} ${action}`,
        t,
      );
    const idle = (id: string) =>
      commitGoal({ source: "voluntary", tier: 5, key: `voluntary:idle:${id}`, baseUrgency: 0.2 }, "idle", t);

    const mk = (
      id: string,
      name: string,
      goal: ReturnType<typeof commitGoal>,
      opts: { stress?: number; executionTask?: "eatAtFoodStation" | "idlePresence" | null; hunger?: number } = {},
    ): ColonistRuntime => {
      const stress = opts.stress ?? 0;
      const hunger = opts.hunger ?? 1;
      const needs = {
        ...createNeeds(),
        hunger: { level: hunger, ticksBelowLow: hunger < 0.5 ? 20 : 0 },
        social: { level: 0.45, ticksBelowLow: 0 },
        purpose: { level: 0.5, ticksBelowLow: 0 },
      } as ReturnType<typeof createNeeds>;
      const colonist = withStress(withNeeds(withCurrentGoal(createColonist(id, name), goal), needs), { level: stress });
      const execution =
        opts.executionTask === undefined || opts.executionTask === null
          ? null
          : beginExecution(taskDefinition(opts.executionTask), goal, t);
      return {
        colonist,
        execution,
        suspendedExecution: null,
        ...createFreshMemoryBaselines(),
        stressBaseline: stress,
      };
    };

    const adaConv = socialGoal("ada", "conversation", "maya");
    const boDown = socialGoal("bo", "sharedDowntime", "zeke");
    const novaComfort = socialGoal("nova", "comfort", "sam");
    const mayaEat = commitGoal(
      { source: "criticalNeed", tier: 1, key: "criticalNeed:hunger", baseUrgency: 1, relatedNeed: "hunger" },
      "shared meal eat",
      t,
    );

    // Ada/Bo start high-stress Hostile so the free→work handoff still clears the combined-stress
    // bar once both are on workAtWorkstation (moduleId "workstation").
    const colonists = [
      mk("ada", "Ada", adaConv, { stress: 0.85, executionTask: null }),
      mk("bo", "Bo", boDown, { stress: 0.85, executionTask: null }),
      mk("maya", "Maya", mayaEat, { executionTask: "eatAtFoodStation", hunger: 0.35 }),
      mk("nova", "Nova", novaComfort, { executionTask: null }),
      mk("sam", "Sam", idle("sam"), { stress: 0.9, executionTask: "idlePresence" }),
      mk("zeke", "Zeke", idle("zeke"), { executionTask: "idlePresence" }),
    ].sort((a, b) => (a.colonist.identity.id < b.colonist.identity.id ? -1 : 1));

    // Hand-authored Hostile pair with no Confrontation history (#176 C1: a `directConflict`
    // entry here would put the pair inside its refractory window for the whole run).
    const relationships = applyInteraction(createRelationshipStore(), {
      colonistAId: "ada",
      colonistBId: "bo",
      tick: 0,
      changeSource: "forcedProximityMutualStress",
      initiatorId: null,
      responderId: null,
      aTowardBDelta: -60,
      bTowardADelta: -60,
    }).store;

    return {
      clock: advance(createClock(), t),
      world: createWorld(),
      policy,
      colonists,
      prng: createPrng(seed),
      hasBootstrapped: true,
      eventLog: createEventLog(),
      decisionLog: createDecisionLog(),
      relationships,
      socialOffers: {
        offers: [
          {
            id: 0,
            initiatorId: "nova",
            responderId: "sam",
            action: "comfort",
            createdAtTick: t,
            respondableAtTick: t + 1,
            expiresAtTick: t + 8,
            status: "pending",
            resolvedAtTick: null,
            reason: null,
          },
          {
            id: 1,
            initiatorId: "ada",
            responderId: "maya",
            action: "conversation",
            createdAtTick: t,
            respondableAtTick: t + 1,
            expiresAtTick: t + 8,
            status: "pending",
            resolvedAtTick: null,
            reason: null,
          },
          {
            id: 2,
            initiatorId: "bo",
            responderId: "zeke",
            action: "sharedDowntime",
            createdAtTick: t,
            respondableAtTick: t + 1,
            expiresAtTick: t + 8,
            status: "pending",
            resolvedAtTick: null,
            reason: null,
          },
        ],
        nextOfferSequence: 3,
      },
    };
  }

  it("one continuous fixed-seed run exercises Conversation, Shared Downtime, Shared Meal, accepted Comfort, and Confrontation", () => {
    // Seed 1: first three draws clear Comfort (0.65) and Conversation/Shared-Downtime (0.55);
    // the same continuous free→work handoff also fires Confrontation for the Hostile ada/bo pair.
    const MULTI_SEED = 1;
    const TOTAL = 4 + 240; // remaining free window in the fixture + work-period runway
    const start = continuousMultiActionInitial(MULTI_SEED);

    const first = run(start, TOTAL);
    const second = run(continuousMultiActionInitial(MULTI_SEED), TOTAL);
    const { events } = first;

    expect(first.events).toEqual(second.events);
    expect(first.finalState.eventLog).toEqual(second.finalState.eventLog);
    expect(first.finalState.decisionLog).toEqual(second.finalState.decisionLog);
    expect(verifyReplay(start, first.finalState).kind).toBe("match");

    const acceptedById = new Map<number, string>();
    // Initial offers are posed pending (ids 0/1/2); resolve events carry id+status only, so map
    // back through the initial store before retention can evict the resolved rows.
    const initialActions = new Map(start.socialOffers.offers.map((o) => [o.id, o.action]));
    for (const e of events) {
      if (e.kind === "socialOfferResolved" && e.status === "accepted") {
        const action = initialActions.get(e.offerId);
        if (action !== undefined) acceptedById.set(e.offerId, action);
      }
    }
    expect([...acceptedById.values()].sort()).toEqual(["comfort", "conversation", "sharedDowntime"]);

    expect(events.some((e) => e.kind === "executionBegun" && e.taskId === "conversation")).toBe(true);
    expect(events.some((e) => e.kind === "executionBegun" && e.taskId === "sharedDowntime")).toBe(true);
    expect(events.some((e) => e.kind === "executionBegun" && e.taskId === "comfort")).toBe(true);

    expect(events.some((e) => e.kind === "executionProgressed" && e.taskId === "eatAtFoodStation")).toBe(true);
    const afterOne = tick(start, 1).state;
    expect(perspective(afterOne.relationships, "maya", "ada").affinity).toBeCloseTo(
      TASK_TUNING.sharedMealAffinityDeltaPerTick,
      9,
    );

    expect(events.some((e) => e.kind === "confrontationOccurred")).toBe(true);
    expect(CONFLICT_TUNING.conflictFireProbability).toBeGreaterThan(0);

    expect(events.some((e) => e.kind === "executionBegun" && e.taskId === "assist")).toBe(false);
    expect([...acceptedById.values()] as string[]).not.toContain("assist");
  });
});

describe("#170 — an interaction-formed relational memory changes a later choice in a real run", () => {
  // design/relational-memory-influence.md §7 F2 / §8 (counterfactual + save/load), re-pinned for
  // #176 C1 (design/confrontation-runaway-fix.md §6.6 route (b)). Default three-colonist roster,
  // seed 31, current tuning — nothing hand-authored and no tuning change; found by searching
  // seeds 1–50 over 14 days. C1's refractory window means a pair now confronts at most once per W,
  // so the memory forms the cumulative way: c3's memory about c2 at tick 5666 resets c3's baseline
  // for c2; the pair then confronts at 10064 and again at 14404 (≥ W apart), and those two −12
  // deltas alone (−24 ≥ 15) form a negative relational memory at 14404. One tick before c3's
  // free-time decision at 15732, removing exactly that one memory flips c3's choice from talking
  // with c1 to talking with c2: the remembered aggressor is avoided (ADR-18 D9).
  const roster = [
    { id: "c2", name: "Zeke", skills: [] as string[], baseTraits: [] as const },
    { id: "c3", name: "Ana", skills: [] as string[], baseTraits: [] as const },
  ];
  const PREVIOUS_FORMATION = 5666; // c3's earlier memory about c2 — the baseline the next one is measured from
  const FIRST_CONFRONTATION = 10064;
  const FORMED_AT = 14404;
  const DECISION_TICK = 15732;
  const initial = createInitialState(31, "c1", "Maya", [], [], roster);
  const atPrevious = run(initial, PREVIOUS_FORMATION).finalState;
  const atFormation = run(atPrevious, FORMED_AT - PREVIOUS_FORMATION).finalState;
  const beforeDecision = run(atFormation, DECISION_TICK - 1 - FORMED_AT).finalState;

  const isTarget = (m: MemoryEntry): boolean => m.type === "relational" && m.context.otherId === "c2" && m.formedAtTick === FORMED_AT;
  const owner = (state: SimulationState) => state.colonists.find((c) => c.colonist.identity.id === "c3")!;
  const ownerPool = (state: SimulationState): readonly MemoryEntry[] => owner(state).colonist.memory;
  const target = ownerPool(beforeDecision).find(isTarget)!;
  const withoutTarget: SimulationState = {
    ...beforeDecision,
    colonists: beforeDecision.colonists.map((c) =>
      c.colonist.identity.id !== "c3" ? c : { ...c, colonist: { ...c.colonist, memory: c.colonist.memory.filter((m) => m.id !== target.id) } },
    ),
  };
  const withMemory = run(beforeDecision, 1).finalState;
  const withoutMemory = run(withoutTarget, 1).finalState;

  it("the memory is relational, negative, about c2, and formed by two Confrontations at least W apart alone", () => {
    expect(ownerPool(atFormation).filter(isTarget)).toHaveLength(1);
    expect(target).toBeDefined();
    if (target.type !== "relational") throw new Error("expected a relational memory");
    expect(target.context.direction).toBe("negative");
    // c3's previous memory about c2 formed at PREVIOUS_FORMATION and reset the per-partner baseline there.
    expect(
      ownerPool(atPrevious).some((m) => m.type === "relational" && m.context.otherId === "c2" && m.formedAtTick === PREVIOUS_FORMATION),
    ).toBe(true);
    const baseline = owner(atPrevious).relationshipAffinityBaselines.c2!;
    expect(baseline).toBe(perspective(atPrevious.relationships, "c3", "c2").affinity);
    // The only Confrontations on the pair in the formation window are the two below, W or more apart.
    const confrontations = atFormation.eventLog
      .filter(
        (r) =>
          r.tick > PREVIOUS_FORMATION &&
          r.tick <= FORMED_AT &&
          r.event.kind === "confrontationOccurred" &&
          [r.event.colonistAId, r.event.colonistBId].sort().join() === "c2,c3",
      )
      .map((r) => r.tick);
    expect(confrontations).toEqual([FIRST_CONFRONTATION, FORMED_AT]);
    expect(FORMED_AT - FIRST_CONFRONTATION).toBeGreaterThanOrEqual(CONFLICT_TUNING.confrontationRefractoryTicks);
    // Nothing else moved c3's view of c2 in the window — no atrophy (the pair sits below the −40
    // floor), no declines, no positive offset: the movement is exactly the two full −12 deltas.
    const beforeFormation = run(atPrevious, FORMED_AT - 1 - PREVIOUS_FORMATION).finalState;
    expect(owner(beforeFormation).relationshipAffinityBaselines.c2).toBe(baseline);
    expect(perspective(beforeFormation.relationships, "c3", "c2").affinity - baseline).toBe(CONFLICT_TUNING.directConflictAffinityDelta);
    expect(perspective(atFormation.relationships, "c3", "c2").affinity - baseline).toBe(2 * CONFLICT_TUNING.directConflictAffinityDelta);
    expect(2 * Math.abs(CONFLICT_TUNING.directConflictAffinityDelta)).toBeGreaterThanOrEqual(MEMORY_TUNING.relationshipChangeSignificance);
  });

  it("tick by tick from the previous formation to this one, c3's view of c2 moves only at the two Confrontations, by a full −12 each, from Confrontation alone", () => {
    // Review of PR #194, P1: the net −12/−24 above could hide offsetting moves (atrophy, declines,
    // positive interactions) or a clamped Confrontation. Step the real seed-31 run one tick at a
    // time and pin every movement of c3→c2 (and c2→c3), its source, and c3's baseline for c2.
    const delta = CONFLICT_TUNING.directConflictAffinityDelta;
    const baseline = owner(atPrevious).relationshipAffinityBaselines.c2!;
    let state = atPrevious;
    const moves: { tick: number; c3ToC2: number; c2ToC3: number }[] = [];
    for (let t = PREVIOUS_FORMATION + 1; t <= FORMED_AT; t++) {
      const beforeC3 = perspective(state.relationships, "c3", "c2").affinity;
      const beforeC2 = perspective(state.relationships, "c2", "c3").affinity;
      const historyBefore = pairView(state.relationships, "c2", "c3").history.length;
      const result = tick(state, 1);
      state = result.state;
      expect(state.clock.tick).toBe(t);
      const afterC3 = perspective(state.relationships, "c3", "c2").affinity;
      const afterC2 = perspective(state.relationships, "c2", "c3").affinity;
      if (t < FORMED_AT) {
        // The baseline is never reset in between (it resets only when a memory about c2 forms).
        expect(owner(state).relationshipAffinityBaselines.c2).toBe(baseline);
      }
      if (afterC3 === beforeC3 && afterC2 === beforeC2) {
        expect(pairView(state.relationships, "c2", "c3").history.length).toBe(historyBefore);
        continue;
      }
      moves.push({ tick: t, c3ToC2: afterC3 - beforeC3, c2ToC3: afterC2 - beforeC2 });
      // Every movement is a Confrontation on this pair this tick: its event, and exactly one new
      // directConflict history entry carrying the full delta in both directions (nothing clamped).
      expect(
        result.events.filter(
          (e) => e.kind === "confrontationOccurred" && [e.colonistAId, e.colonistBId].sort().join() === "c2,c3",
        ),
      ).toHaveLength(1);
      const history = pairView(state.relationships, "c2", "c3").history;
      const entry = history[history.length - 1]!; // written this tick (tick === t below)
      expect(entry).toMatchObject({ tick: t, changeSource: "directConflict", minTowardMaxDelta: delta, maxTowardMinDelta: delta });
      expect(beforeC3 + delta).toBeGreaterThan(-100);
      expect(beforeC2 + delta).toBeGreaterThan(-100);
    }
    expect(moves).toEqual([
      { tick: FIRST_CONFRONTATION, c3ToC2: delta, c2ToC3: delta },
      { tick: FORMED_AT, c3ToC2: delta, c2ToC3: delta },
    ]);
    // Same end state as the run the other tests use, and the memory forms on the second Confrontation.
    expect(serialize(state)).toBe(serialize(atFormation));
    expect(perspective(state.relationships, "c3", "c2").affinity - baseline).toBe(2 * delta);
    expect(owner(state).relationshipAffinityBaselines.c2).toBe(perspective(state.relationships, "c3", "c2").affinity);
  }, 60_000);

  it("removing only that memory flips c3's later choice; everything else in the decision is identical", () => {
    const start = beforeDecision.decisionLog.length;
    const a = withMemory.decisionLog.slice(start);
    const b = withoutMemory.decisionLog.slice(start);
    expect(a.map((r) => r.tick)).toEqual(b.map((r) => r.tick));
    const diverging = a.map((r, i) => [r, b[i]!] as const).filter(([ra, rb]) => JSON.stringify(ra) !== JSON.stringify(rb));
    expect(diverging).toHaveLength(1); // only c3's decision differs
    const [ra, rb] = diverging[0]!;
    expect(ra.tick).toBe(DECISION_TICK);
    if (ra.outcome.kind !== "commit" || rb.outcome.kind !== "commit") throw new Error("expected commits");
    expect(ra.outcome.goal.key).toBe("voluntary:social:conversation:c1");
    expect(rb.outcome.goal.key).toBe("voluntary:social:conversation:c2"); // the flip
    // Same candidates in the same order, same draw.
    expect(ra.outcome.composedWeights.map((w) => w.key)).toEqual(rb.outcome.composedWeights.map((w) => w.key));
    expect(ra.outcome.draws.map((d) => d.value)).toEqual(rb.outcome.draws.map((d) => d.value));
    // Only candidates naming c2 carry the removed memory, with a negative sign; every other
    // candidate composes to exactly the same weight in both runs.
    ra.outcome.composedWeights.forEach((wa, i) => {
      const wb = rb.outcome.kind === "commit" ? rb.outcome.composedWeights[i]! : wa;
      const hit = wa.memoryContributions.find((c) => c.memoryId === target.id);
      expect(wb.memoryContributions.some((c) => c.memoryId === target.id)).toBe(false);
      if (wa.key.endsWith(":c2")) {
        expect(hit?.influence).toBeLessThan(0);
        expect(wa.composed).toBeLessThan(wb.composed);
      } else {
        expect(hit).toBeUndefined();
        expect(wa.composed).toBe(wb.composed);
      }
    });
  });

  it("a negative memory whose influence has faded to zero still replays from a save as a match (no −0 in the log)", () => {
    // ChatGPT implementation review of PR #175, P1: −1 × 0 is −0 in JavaScript, which JSON
    // writes as 0, and the replay comparator uses Object.is — so a faded negative memory would
    // make a same-build replay from a save report a false divergence. Inject a negative memory
    // about c1 aged past full fade (recency 0 after 1/recencyDecayPerTick ticks) into c3's pool,
    // replacing one entry so the pool stays at capacity, then let c3's decision at DECISION_TICK run.
    const fadeTicks = Math.ceil(1 / MEMORY_TUNING.recencyDecayPerTick);
    expect(fadeTicks).toBeLessThanOrEqual(2000);
    const pool = ownerPool(beforeDecision);
    const nextId = pool.reduce((max, m) => Math.max(max, m.id), -1) + 1;
    const faded: MemoryEntry = {
      id: nextId,
      type: "relational",
      context: { otherId: "c1", direction: "negative" },
      formedAtTick: DECISION_TICK - 2000,
      impact: 0.2,
    };
    const injected: SimulationState = {
      ...beforeDecision,
      colonists: beforeDecision.colonists.map((c) =>
        c.colonist.identity.id !== "c3" ? c : { ...c, colonist: { ...c.colonist, memory: [...c.colonist.memory.slice(1), faded] } },
      ),
    };
    const final = run(injected, 1).finalState;
    // Memory ids are per colonist, so pick the contributions by id, value and the c1-naming key
    // together: only c3's faded memory contributes a zero-magnitude entry to a ":c1" candidate.
    const fadedContributions = final.decisionLog
      .slice(beforeDecision.decisionLog.length)
      .flatMap((r) => (r.outcome.kind === "commit" ? r.outcome.composedWeights : []))
      .filter((w) => w.key.endsWith(":c1"))
      .flatMap((w) => w.memoryContributions)
      .filter((c) => c.memoryId === faded.id && c.influence === 0); // === matches both +0 and −0
    expect(fadedContributions.length).toBeGreaterThan(0); // the faded memory still person-matches at the decision
    for (const c of fadedContributions) expect(Object.is(c.influence, 0)).toBe(true); // +0, never −0
    expect(verifyReplay(injected, deserialize(serialize(final))).kind).toBe("match");
  });

  it("save/load after formation and before the decision keeps the memory and the choice byte-identical", () => {
    const span = DECISION_TICK - FORMED_AT;
    const uninterrupted = run(atFormation, span).finalState;
    const continued = continueRun(serialize(atFormation), span);
    expect(continued.save).toBe(serialize(uninterrupted));
    expect(continued.replay.kind).toBe("match");
    // The continued run ends in exactly the state the in-memory run reached, which holds c3's
    // memory-tilted choice (talking with c1, not c2) at the decision tick.
    expect(continued.save).toBe(serialize(withMemory));
    const reloaded = deserialize(continued.save);
    const start = beforeDecision.decisionLog.length;
    const flipped = withMemory.decisionLog.slice(start).find((r, i) => JSON.stringify(r) !== JSON.stringify(withoutMemory.decisionLog[start + i]))!;
    const reloadedRecord = reloaded.decisionLog.find((r) => r.seq === flipped.seq)!;
    expect(reloadedRecord).toEqual(flipped);
    expect(reloadedRecord.outcome.kind === "commit" && reloadedRecord.outcome.goal.key).toBe("voluntary:social:conversation:c1");
  });
});
