// ADR-26 (Accepted, #176 C2) — the hostility cool-off through real tick() calls: the D4 memory
// rule (test g), save/load mid-cooling (test i), the strict threshold edge in both signs (test j,
// tick half; Human Decision 9) and the no-anchor v9 pair (test k, tick half). Two-colonist
// fixtures with a hand-authored Confrontation at tick 0; every later movement is the real run's.

import { describe, expect, it } from "vitest";
import { MEMORY_TUNING, RELATIONSHIP_TUNING } from "../config/tuning.js";
import { applyInteraction, type RelationshipStore } from "../colonist/relationships.js";
import { deserialize, serialize } from "../core/serialization.js";
import { createInitialState } from "./run.js";
import { tick, type SimulationState } from "./tick.js";

const CAP = RELATIONSHIP_TUNING.coolOffCapAffinity;
const SIGNIFICANCE = MEMORY_TUNING.relationshipChangeSignificance;

/** c1 and c2 at `pre` in both directions, then a Confrontation (−12 each) at tick 0. Optionally seeds c1's baseline for c2. */
function confrontedPair(seed: number, pre: number, c1Baseline?: number): SimulationState {
  const initial = createInitialState(seed, "c1", "Maya", [], [], [{ id: "c2", name: "Zeke", skills: [], baseTraits: [] }]);
  const before: RelationshipStore = {
    pairs: { c1: { c2: { pair: ["c1", "c2"], minTowardMaxAffinity: pre, maxTowardMinAffinity: pre, history: [], lastInteractionTick: 0 } } },
  };
  const relationships = applyInteraction(before, {
    colonistAId: "c1",
    colonistBId: "c2",
    tick: 0,
    changeSource: "directConflict",
    initiatorId: null,
    responderId: null,
    aTowardBDelta: -12,
    bTowardADelta: -12,
  }).store;
  const colonists =
    c1Baseline === undefined
      ? initial.colonists
      : initial.colonists.map((rt) => (rt.colonist.identity.id !== "c1" ? rt : { ...rt, relationshipAffinityBaselines: { c2: c1Baseline } }));
  return { ...initial, relationships, colonists };
}

interface Sample {
  readonly tick: number;
  readonly c1ToC2: number;
  readonly c2ToC1: number;
  readonly lastInteractionTick: number | null;
  readonly c1Baseline: number | undefined;
  readonly c2Baseline: number | undefined;
  /** Relational memories formed this tick: "c1" = c1's memory about c2, "c2" = c2's about c1. */
  readonly formed: readonly ("c1" | "c2")[];
}

function sample(state: SimulationState, formed: readonly ("c1" | "c2")[]): Sample {
  const pair = state.relationships.pairs.c1!.c2!;
  const rt = (id: string) => state.colonists.find((c) => c.colonist.identity.id === id)!;
  return {
    tick: state.clock.tick,
    c1ToC2: pair.minTowardMaxAffinity,
    c2ToC1: pair.maxTowardMinAffinity,
    lastInteractionTick: pair.lastInteractionTick,
    c1Baseline: rt("c1").relationshipAffinityBaselines.c2,
    c2Baseline: rt("c2").relationshipAffinityBaselines.c1,
    formed,
  };
}

function runSamples(state: SimulationState, ticks: number): { samples: Sample[]; final: SimulationState } {
  const samples: Sample[] = [sample(state, [])];
  for (let i = 0; i < ticks; i++) {
    const result = tick(state, 1);
    state = result.state;
    const formed = result.events.flatMap((e) =>
      e.kind === "memoryFormed" && e.memoryType === "relational" ? [e.otherId === "c2" ? ("c1" as const) : ("c2" as const)] : [],
    );
    samples.push(sample(state, formed));
  }
  return { samples, final: state };
}

/** A tick on which the only thing that moved the pair is the cool-off: affinity rose, no interaction was recorded, and a direction was below the cap before. */
function isCoolOffOnly(prev: Sample, cur: Sample): boolean {
  if (cur.lastInteractionTick !== prev.lastInteractionTick) return false;
  const moved = cur.c1ToC2 !== prev.c1ToC2 || cur.c2ToC1 !== prev.c2ToC1;
  return moved && (prev.c1ToC2 < CAP || prev.c2ToC1 < CAP) && cur.c1ToC2 >= prev.c1ToC2 && cur.c2ToC1 >= prev.c2ToC1;
}

/** The cool-off's share of one direction's movement on a tick: one step (capped), if the direction was below the cap and the pair was out of Q. */
function coolShare(prevAffinity: number, tickNumber: number, anchor: number): number {
  if (prevAffinity >= CAP || tickNumber - anchor < RELATIONSHIP_TUNING.coolOffDelayTicks) return 0;
  return Math.min(CAP, prevAffinity + RELATIONSHIP_TUNING.coolOffPerTick) - prevAffinity;
}

/**
 * Over samples (from, to], the movement of one direction that came from interactions alone: on
 * each tick that recorded an interaction, the affinity change minus that tick's cool-off share.
 */
function interactionMovement(samples: readonly Sample[], from: number, to: number, view: "c1" | "c2", anchor = 0): number {
  let total = 0;
  for (let i = from + 1; i <= to; i++) {
    const prev = samples[i - 1]!;
    const cur = samples[i]!;
    if (cur.lastInteractionTick === prev.lastInteractionTick) continue;
    const before = view === "c1" ? prev.c1ToC2 : prev.c2ToC1;
    const after = view === "c1" ? cur.c1ToC2 : cur.c2ToC1;
    total += after - before - coolShare(before, cur.tick, anchor);
  }
  return total;
}

describe("ADR-26 cool-off through tick() — D4 memory rule and save/load (tests g, i)", () => {
  const T0 = 4000;
  // ADR-30 (#199) changes the run from tick 1747: a critical meal now runs to its satisfaction point.
  // Seed 1 is the lowest of 1–50 that passes every test on this fixture (seed 5 ends at the cap).
  const fixture = confrontedPair(1, -88);
  const { samples, final } = runSamples(fixture, T0);

  it("(g) a full cool-off from −100 forms no Relational memory; every cool-off-only tick keeps (affinity − baseline) unchanged to 1e-10", () => {
    expect(samples[0]!.c1ToC2).toBe(-100);
    let coolOffOnlyTicks = 0;
    let worstDrift = 0;
    for (let i = 1; i < samples.length; i++) {
      const prev = samples[i - 1]!;
      const cur = samples[i]!;
      if (!isCoolOffOnly(prev, cur)) continue;
      coolOffOnlyTicks++;
      expect(cur.formed).toEqual([]); // M4c: never a memory from time alone
      if (prev.c1Baseline !== undefined) worstDrift = Math.max(worstDrift, Math.abs(cur.c1ToC2 - cur.c1Baseline! - (prev.c1ToC2 - prev.c1Baseline)));
      if (prev.c2Baseline !== undefined) worstDrift = Math.max(worstDrift, Math.abs(cur.c2ToC1 - cur.c2Baseline! - (prev.c2ToC1 - prev.c2Baseline)));
    }
    expect(coolOffOnlyTicks).toBeGreaterThan(2900);
    expect(worstDrift).toBeLessThan(1e-10);
    // The pair gets back to Tense, and the real run's later positive interactions are reachable again.
    expect(samples.some((s) => s.c1ToC2 >= CAP && s.c2ToC1 >= CAP)).toBe(true);
    expect(final.relationships.pairs.c1!.c2!.minTowardMaxAffinity).toBeGreaterThan(CAP);
    // Nothing formed before the pair recovered: the only movements below the cap were cool-off steps and declines.
    const recoveredAt = samples.findIndex((s) => s.c1ToC2 >= CAP && s.c2ToC1 >= CAP);
    expect(samples.slice(0, recoveredAt).flatMap((s) => s.formed)).toEqual([]);
  });

  it("(g) over the whole episode, Q to recovery, the cool-off moves neither owner's (affinity − baseline): the gap changes by the declines alone, to 1e-10", () => {
    const Q = RELATIONSHIP_TUNING.coolOffDelayTicks;
    const recoveredAt = samples.findIndex((s) => s.c1ToC2 >= CAP && s.c2ToC1 >= CAP);
    expect(recoveredAt).toBeGreaterThan(Q + 3000); // a full episode from −100, plus the declines' delay
    const start = samples[Q]!; // first cool-off step; both baselines are seeded here (first sighting)
    const end = samples[recoveredAt]!;
    expect(start.c1ToC2 - start.c1Baseline!).toBe(0);
    expect(start.c2ToC1 - start.c2Baseline!).toBe(0);
    const c1Declines = interactionMovement(samples, Q, recoveredAt, "c1");
    const c2Declines = interactionMovement(samples, Q, recoveredAt, "c2");
    expect(c1Declines).toBeLessThan(0); // the run's declines while Hostile
    expect(Math.abs(end.c1ToC2 - end.c1Baseline! - c1Declines)).toBeLessThan(1e-10);
    expect(Math.abs(end.c2ToC1 - end.c2Baseline! - c2Declines)).toBeLessThan(1e-10);
  });

  it("(g) first sighting: a cool-off seeds the owner's baseline at the resulting affinity, so the step counts for nothing", () => {
    expect(samples[0]!.c1Baseline).toBeUndefined();
    expect(samples[0]!.c2Baseline).toBeUndefined();
    const first = samples.find((s) => s.c1Baseline !== undefined)!;
    expect(first.tick).toBe(RELATIONSHIP_TUNING.coolOffDelayTicks); // the first consequence on this pair is the first cool-off step
    expect(first.c1Baseline).toBe(first.c1ToC2);
    expect(first.c2Baseline).toBe(first.c2ToC1);
  });

  it("(i) save after the pair has partly cooled, load, continue: byte-identical to the uninterrupted run", () => {
    let state = fixture;
    for (let i = 0; i < 1500; i++) state = tick(state, 1).state;
    expect(state.relationships.pairs.c1!.c2!.minTowardMaxAffinity).toBeGreaterThan(-100);
    expect(state.relationships.pairs.c1!.c2!.minTowardMaxAffinity).toBeLessThan(CAP);
    const saved = serialize(state);
    let resumed = deserialize(saved);
    expect(serialize(resumed)).toBe(saved);
    for (let i = 1500; i < T0; i++) resumed = tick(resumed, 1).state;
    expect(serialize(resumed)).toBe(serialize(final));
  });
});

describe("ADR-26 D4 strict threshold after a cool-off phase, through tick() (test j; Human Decision 9)", () => {
  /** The movement compared on tick t for c1's view: the interaction's affinity against the baseline as shifted by that tick's own cool-off step. */
  function firstFormationOfC1(samples: readonly Sample[]): Sample | undefined {
    return samples.find((s) => s.formed.includes("c1"));
  }

  // Negative sign. Seed 5's run puts two declines (−1.0 in total) on the pair at tick 1012 and
  // seed 7's at tick 2401, each on a tick that also carries a cool-off step. c1's baseline is set
  // 14 above its post-Confrontation affinity, so exact arithmetic reaches −15 on that tick. The
  // pinned outcome is the strict-double result on this build. For these start values the doubles
  // reach the threshold and the memory forms on the crossing tick, never before it; the next
  // describe block pins start values where the doubles fall short and no memory forms.
  const negativeCases = [
    { seed: 5, crossingTick: 1012, starts: [-87.5, -88, -86.75, -85.25, -84.3] },
    { seed: 7, crossingTick: 2401, starts: [-87.5, -86.3] },
  ];
  for (const { seed, crossingTick, starts } of negativeCases) {
    for (const pre of starts) {
      it(`negative: seed ${seed}, ${pre} → ${pre - 12} with c1's baseline 14 above it — strict forms on tick ${crossingTick}, nothing from time alone`, () => {
        const { samples } = runSamples(confrontedPair(seed, pre, pre - 12 + 14), crossingTick + 5);
        const formed = firstFormationOfC1(samples);
        expect(formed?.tick).toBe(crossingTick);
        const before = samples[crossingTick - 1]!;
        const at = samples[crossingTick]!;
        expect(at.lastInteractionTick).toBe(crossingTick); // a real interaction, not time
        expect(before.c1ToC2 - before.c1Baseline!).toBeCloseTo(-14, 9); // the cool-off phase kept the gap
        expect(before.tick - RELATIONSHIP_TUNING.coolOffDelayTicks).toBeGreaterThan(250); // after a real cool-off phase
        expect(at.c1Baseline).toBe(at.c1ToC2); // formation resets the baseline
      });
    }
  }

  // Negative sign, strict miss (review round 1, P1). Same seed-7 run and crossing tick 2401,
  // after 1,680 cool-off steps. Exact arithmetic gives −15 again, but for these start values the
  // doubles give −14.999999999999993, so under the strict comparison (Human Decision 9) no memory
  // forms and the baseline is not reset. The fixture is loaded from its own v9 save first.
  for (const pre of [-85.6299, -85.5477, -85.4792]) {
    it(`negative, strict miss: seed 7, ${pre} → ${pre - 12}, loaded from a v9 save — exact −15 on tick 2401, doubles −14.999999999999993, no memory, baseline kept`, () => {
      const fixture = confrontedPair(7, pre, pre - 12 + 14);
      const text = serialize(fixture);
      const loaded = deserialize(text);
      expect(serialize(loaded)).toBe(text); // a valid v9 document under the existing load rules
      const { samples, final } = runSamples(loaded, 2401 + 5);
      const before = samples[2400]!;
      const at = samples[2401]!;
      expect(at.lastInteractionTick).toBe(2401); // the run's own declines, not time
      expect(before.c1ToC2 - before.c1Baseline!).toBeCloseTo(-14, 9); // the cool-off phase kept the gap
      expect(before.tick - RELATIONSHIP_TUNING.coolOffDelayTicks).toBe(1680);
      // The tick's own cool-off step moved the baseline with the affinity; the declines moved only the affinity.
      expect(at.c1Baseline! - before.c1Baseline!).toBeCloseTo(RELATIONSHIP_TUNING.coolOffPerTick, 12);
      expect(at.c1ToC2 - before.c1ToC2).toBeCloseTo(RELATIONSHIP_TUNING.coolOffPerTick - 1, 12);
      const movement = at.c1ToC2 - at.c1Baseline!;
      expect(movement).toBe(-14.999999999999993);
      expect(Math.abs(movement)).toBeLessThan(SIGNIFICANCE);
      expect(samples.flatMap((s) => s.formed)).toEqual([]); // no memory, from time or from the declines
      expect(at.c1Baseline).not.toBe(at.c1ToC2); // the baseline was not reset
      const c1 = final.colonists.find((c) => c.colonist.identity.id === "c1")!;
      expect(c1.colonist.memory.filter((m) => m.type === "relational")).toEqual([]);
    });
  }

  // ADR-30 (#199): seed 10 is the lowest of 1–50 that passes every assertion here (seed 11 no longer forms within 3000 ticks).
  it("positive: a baseline set at −52 (as a Confrontation-formed memory would), cooled to −40, then the run's positive interactions — forms on the first tick the strict comparison is met, on seed 10", () => {
    const { samples } = runSamples(confrontedPair(10, -40, -52), 3000);
    const formed = firstFormationOfC1(samples)!;
    expect(formed.tick).toBe(2840);
    // The cool-off phase carried c1 from −52 to the cap without moving the gap: at the cap, the
    // gap is exactly what the run's interactions (declines) moved it, cool-off shares removed.
    const capIndex = samples.findIndex((s) => s.c1ToC2 === CAP);
    const declines = interactionMovement(samples, 0, capIndex, "c1");
    const atCap = samples[capIndex]!;
    expect(declines).toBeLessThan(0); // the run's declines while Hostile
    expect(Math.abs(atCap.c1ToC2 - atCap.c1Baseline! - (samples[0]!.c1ToC2 - -52) - declines)).toBeLessThan(1e-10);
    // Up to formation, every sampled gap stayed strictly under the threshold; on the formation
    // tick the movement against the previous baseline meets it (no cool-off at that affinity).
    for (const s of samples.slice(0, formed.tick)) expect(Math.abs(s.c1ToC2 - s.c1Baseline!)).toBeLessThan(SIGNIFICANCE);
    const prev = samples[formed.tick - 1]!;
    expect(prev.c1ToC2).toBeGreaterThanOrEqual(CAP);
    expect(formed.c1ToC2 - prev.c1Baseline!).toBeGreaterThanOrEqual(SIGNIFICANCE);
    expect(samples[formed.tick]!.lastInteractionTick).toBe(formed.tick);
  });
});

describe("ADR-26 no-anchor pair from a valid v9 save, through tick() (test k; D3, D6 item 3)", () => {
  it("a pair at −60 with empty history and lastInteractionTick null loads under the existing v9 rules, round-trips byte-identical, and is never moved until a real interaction gives it an anchor", () => {
    const initial = createInitialState(7, "c1", "Maya", [], [], [{ id: "c2", name: "Zeke", skills: [], baseTraits: [] }]);
    const state: SimulationState = {
      ...initial,
      relationships: { pairs: { c1: { c2: { pair: ["c1", "c2"], minTowardMaxAffinity: -60, maxTowardMinAffinity: -60, history: [], lastInteractionTick: null } } } },
    };
    const text = serialize(state);
    let loaded = deserialize(text);
    expect(serialize(loaded)).toBe(text);
    let checked = 0;
    for (let i = 0; i < 2000; i++) {
      loaded = tick(loaded, 1).state;
      const pair = loaded.relationships.pairs.c1!.c2!;
      if (pair.lastInteractionTick !== null) break;
      expect(pair.minTowardMaxAffinity).toBe(-60);
      expect(pair.maxTowardMinAffinity).toBe(-60);
      checked++;
    }
    expect(checked).toBeGreaterThan(RELATIONSHIP_TUNING.coolOffDelayTicks); // well past Q with no anchor
  });
});
