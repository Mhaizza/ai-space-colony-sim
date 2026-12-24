// ADR-26 (Accepted, #176 C2) — the hostility cool-off, M10's third write path, module level.
// Validation tests (a)-(f‴), (h), the constants test (e), the no-anchor rule (k, module half),
// and the D4 numeric rule at the memory threshold (j, arithmetic half). The tick()-driven halves
// of (g), (i), (j), (k) are in simulation/coolOff.tick.test.ts.

import { describe, expect, it } from "vitest";
import { CONFLICT_TUNING, MEMORY_TUNING, RELATIONSHIP_TUNING, TASK_TUNING } from "../config/tuning.js";
import { isConfrontationRefractory } from "../simulation/conflictDetection.js";
import { considerRelationalFormation } from "./memory.js";
import {
  applyAtrophy,
  applyCoolOff,
  applyInteraction,
  coolOffAnchor,
  type PairKey,
  type PairRecord,
  type RelationshipStore,
} from "./relationships.js";

const Q = RELATIONSHIP_TUNING.coolOffDelayTicks;
const R = RELATIONSHIP_TUNING.coolOffPerTick;
const CAP = RELATIONSHIP_TUNING.coolOffCapAffinity;
const W = CONFLICT_TUNING.confrontationRefractoryTicks;
const A = "a";
const B = "b";

const rec = (s: RelationshipStore): PairRecord => s.pairs[A]![B]!;
const start = (affinity: number, lastInteractionTick: number | null): RelationshipStore => ({
  pairs: { [A]: { [B]: { pair: [A, B], minTowardMaxAffinity: affinity, maxTowardMinAffinity: affinity, history: [], lastInteractionTick } } },
});
const confront = (s: RelationshipStore, t: number): RelationshipStore =>
  applyInteraction(s, { colonistAId: A, colonistBId: B, tick: t, changeSource: "directConflict", initiatorId: null, responderId: null, aTowardBDelta: -12, bTowardADelta: -12 }).store;
/** A decline's friction (−0.5 each direction, below the history threshold, so it moves only `lastInteractionTick`). */
const decline = (s: RelationshipStore, t: number): RelationshipStore =>
  applyInteraction(s, { colonistAId: A, colonistBId: B, tick: t, changeSource: "forcedProximityMutualStress", initiatorId: A, responderId: B, aTowardBDelta: -0.5, bTowardADelta: -0.5 }).store;
const hostile = (s: RelationshipStore): boolean => rec(s).minTowardMaxAffinity < CAP || rec(s).maxTowardMinAffinity < CAP;

/**
 * Steps the cool-off one tick at a time over (from, to]. A decline scheduled for tick t is applied
 * after that tick's cool-off step, the same order tick() uses (Phase 3 cool-off, then Phase 6).
 */
function step(
  s: RelationshipStore,
  from: number,
  to: number,
  declineAt: ReadonlySet<number> = new Set(),
  onTick?: (t: number, store: RelationshipStore, cooled: boolean) => void,
): RelationshipStore {
  for (let t = from + 1; t <= to; t++) {
    const r = applyCoolOff(s, t, 1);
    s = r.store;
    if (declineAt.has(t)) s = decline(s, t);
    onTick?.(t, s, r.consequences.length > 0);
  }
  return s;
}
function firstCooled(s: RelationshipStore, from: number, to: number): number | null {
  let first: number | null = null;
  step(s, from, to, new Set(), (t, _x, cooled) => {
    if (cooled && first === null) first = t;
  });
  return first;
}
function firstRecovery(s: RelationshipStore, from: number, to: number, declineAt?: ReadonlySet<number>): number | null {
  let hit: number | null = null;
  step(s, from, to, declineAt, (t, x) => {
    if (hit === null && !hostile(x)) hit = t;
  });
  return hit;
}

/** firstRecovery that fails the test when the pair never recovers, so a missing recovery can never pass a "≤ tick" check (review round 1, P2). */
function recoveryTick(s: RelationshipStore, from: number, to: number, declineAt?: ReadonlySet<number>): number {
  const hit = firstRecovery(s, from, to, declineAt);
  expect(hit).not.toBeNull();
  return hit as number;
}

describe("ADR-26 cool-off — constants (test e, D6 item 2)", () => {
  it("W ≥ Q + (−40 − (−100)) / r + declineMargin (600), with Human Decision 10's values", () => {
    expect(Q).toBe(720);
    expect(R).toBe(0.02);
    expect(CAP).toBe(-40);
    expect(CAP).toBe(RELATIONSHIP_TUNING.atrophyFloorAffinity); // the same Tense/Hostile boundary
    expect(W).toBe(4320);
    expect(W).toBeGreaterThanOrEqual(Q + 60 / R + 600);
  });
});

describe("ADR-26 cool-off — boundary ticks (test a)", () => {
  it("a Confrontation-made pair at −100: first step at exactly T + Q, Tense at T + Q + 3,000, refractory until T + W − 1", () => {
    const T = 1000;
    const s0 = confront(start(-88, 900), T);
    expect(rec(s0).minTowardMaxAffinity).toBe(-100);
    expect(coolOffAnchor(rec(s0))).toBe(T);
    expect(firstCooled(s0, T, T + Q + 10)).toBe(T + Q);
    // 3,000 steps of 0.02 from −100 land just short of −40 in doubles; the 3,001st lands on the cap.
    expect(firstRecovery(s0, T, T + W)).toBe(T + Q + 3000);
    expect(isConfrontationRefractory(s0, A, B, T + W - 1)).toBe(true);
    expect(isConfrontationRefractory(s0, A, B, T + W)).toBe(false);
  });
});

describe("ADR-26 cool-off — anchor and declines (tests b, c, d, f, f′, f″, f‴)", () => {
  it("(b) decline-made Hostile pair with empty history cools from lastInteractionTick, and each decline restarts Q", () => {
    const s0 = decline(start(-40, 0), 100); // −40.5, history empty
    expect(rec(s0).history).toHaveLength(0);
    expect(coolOffAnchor(rec(s0))).toBe(100);
    expect(firstRecovery(s0, 100, 5000)).toBe(100 + Q + 24); // 25 steps of 0.02 cover 0.5
    const s1 = decline(s0, 600); // a second decline before Q ends: −41, anchor moves to 600
    expect(coolOffAnchor(rec(s1))).toBe(600);
    expect(firstRecovery(s1, 600, 5000)).toBe(600 + Q + 49);
  });

  it("(c) with a directConflict entry at T, a decline while cooling keeps the anchor at T and delays arrival by exactly 25 ticks", () => {
    const T = 1000;
    const s0 = confront(start(-60, 900), T); // −72, strictly between −100 and −40
    const control = recoveryTick(s0, T, T + W);
    const withDecline = recoveryTick(s0, T, T + W, new Set([T + 1500]));
    expect(withDecline - control).toBe(25);
    expect(coolOffAnchor(rec(step(s0, T, T + 1500, new Set([T + 1500]))))).toBe(T);
  });

  it("(d) a direction at or above −40 is never moved, up or down; the other direction stops at −40", () => {
    const s0: RelationshipStore = {
      pairs: { [A]: { [B]: { pair: [A, B], minTowardMaxAffinity: -30, maxTowardMinAffinity: -70, history: [], lastInteractionTick: 0 } } },
    };
    const end = step(s0, 0, 4000);
    expect(rec(end).minTowardMaxAffinity).toBe(-30);
    expect(rec(end).maxTowardMinAffinity).toBe(-40);
    const atCap = start(-40, 0);
    expect(applyCoolOff(atCap, 5000, 1)).toEqual({ store: atCap, consequences: [] });
  });

  it("(f) 30 declines from −100: never at ≥ −40 in (T, T + W]; −42.98 after tick T + W's own step; out of refractory at T + W", () => {
    const T = 1000;
    const s0 = confront(start(-88, 900), T);
    const declines = new Set(Array.from({ length: 30 }, (_, i) => T + Q + 100 * (i + 1)));
    let everRecovered = false;
    const end = step(s0, T, T + W, declines, (_t, x) => {
      if (!hostile(x)) everRecovered = true;
    });
    expect(everRecovered).toBe(false);
    expect(rec(end).minTowardMaxAffinity).toBeCloseTo(-42.98, 9);
    expect(rec(end).maxTowardMinAffinity).toBeCloseTo(-42.98, 9);
    expect(isConfrontationRefractory(end, A, B, T + W)).toBe(false);
  });

  it("(f′) the same 30 declines from −90 recover by T + 3,970 ≤ T + W", () => {
    const T = 1000;
    const s0 = confront(start(-78, 900), T);
    const declines = new Set(Array.from({ length: 30 }, (_, i) => T + Q + 100 * (i + 1)));
    const recovered = recoveryTick(s0, T, T + W, declines);
    expect(recovered).toBeLessThanOrEqual(T + 3970);
    expect(recovered).toBeLessThanOrEqual(T + W);
  });

  it("(f″) late decline at T + W − 1 on a recovered pair: Hostile and out of refractory at T + W, cools again with no new Q (anchor still T)", () => {
    const T = 1000;
    const s = step(confront(start(-88, 900), T), T, T + W - 1, new Set([T + W - 1]));
    expect(hostile(s)).toBe(true);
    expect(rec(s).minTowardMaxAffinity).toBe(-40.5);
    expect(isConfrontationRefractory(s, A, B, T + W)).toBe(false);
    expect(coolOffAnchor(rec(s))).toBe(T);
    expect(firstRecovery(s, T + W - 1, T + W + 100)).toBe(T + W + 24);
  });

  it("(f‴) a new Confrontation at T + W after a late decline moves the anchor to T + W: new Q before any step, new W", () => {
    const T = 1000;
    let s = step(confront(start(-88, 900), T), T, T + W - 1, new Set([T + W - 1]));
    s = applyCoolOff(s, T + W, 1).store; // tick T + W's own Phase 3 step (anchor still T)
    s = confront(s, T + W); // Phase 6 of the same tick
    expect(coolOffAnchor(rec(s))).toBe(T + W);
    expect(firstCooled(s, T + W, T + W + Q + 5)).toBe(T + W + Q);
    expect(isConfrontationRefractory(s, A, B, T + 2 * W - 1)).toBe(true);
    expect(isConfrontationRefractory(s, A, B, T + 2 * W)).toBe(false);
  });
});

describe("ADR-26 cool-off — write-path discipline (test h, Required Invariants 11, 12, 14)", () => {
  it("never writes pair history and never changes lastInteractionTick", () => {
    const s0 = confront(start(-88, 900), 1000);
    const end = step(s0, 1000, 1000 + W);
    expect(rec(end).history).toEqual(rec(s0).history);
    expect(rec(end).lastInteractionTick).toBe(rec(s0).lastInteractionTick);
  });

  it("is pure: the input store is not mutated, and the consequence reports each direction's delta and result", () => {
    const s0 = confront(start(-88, 900), 0);
    const snapshot = JSON.stringify(s0);
    const r = applyCoolOff(s0, Q, 1);
    expect(JSON.stringify(s0)).toBe(snapshot);
    expect(r.consequences).toEqual([
      {
        kind: "coolOff",
        pair: [A, B],
        minTowardMaxDelta: rec(r.store).minTowardMaxAffinity - -100,
        maxTowardMinDelta: rec(r.store).maxTowardMinAffinity - -100,
        resultingMinTowardMaxAffinity: rec(r.store).minTowardMaxAffinity,
        resultingMaxTowardMinAffinity: rec(r.store).maxTowardMinAffinity,
      },
    ]);
    expect(rec(r.store).minTowardMaxAffinity).toBeCloseTo(-100 + R, 12);
  });

  it("no-ops on a non-positive elapsed duration and on an empty store; never materializes a pair", () => {
    const s0 = confront(start(-88, 900), 0);
    expect(applyCoolOff(s0, 5000, 0)).toEqual({ store: s0, consequences: [] });
    expect(applyCoolOff(s0, 5000, -1)).toEqual({ store: s0, consequences: [] });
    const empty: RelationshipStore = { pairs: {} };
    expect(applyCoolOff(empty, 5000, 1)).toEqual({ store: empty, consequences: [] });
  });

  it("scales by elapsedDuration and never passes the cap in one large step", () => {
    const s0 = confront(start(-88, 900), 0);
    expect(rec(applyCoolOff(s0, 5000, 10).store).minTowardMaxAffinity).toBeCloseTo(-100 + 10 * R, 12);
    expect(rec(applyCoolOff(s0, 5000, 100_000).store).minTowardMaxAffinity).toBe(CAP);
  });

  it("skips excludedPairs, exactly as atrophy does", () => {
    const s0 = confront(start(-88, 900), 0);
    const excluded: PairKey[] = [[A, B]];
    expect(applyCoolOff(s0, 5000, 1, excluded)).toEqual({ store: s0, consequences: [] });
  });

  it("visits pairs in canonical order and acts on a set of directions disjoint from atrophy's", () => {
    const pairs: RelationshipStore = {
      pairs: {
        x: { z: { pair: ["x", "z"], minTowardMaxAffinity: -70, maxTowardMinAffinity: -70, history: [], lastInteractionTick: 0 } },
        a: {
          y: { pair: ["a", "y"], minTowardMaxAffinity: -70, maxTowardMinAffinity: -20, history: [], lastInteractionTick: 0 },
          b: { pair: ["a", "b"], minTowardMaxAffinity: -70, maxTowardMinAffinity: -70, history: [], lastInteractionTick: 0 },
        },
      },
    };
    const t = RELATIONSHIP_TUNING.atrophyGraceTicks + Q + 1; // past both atrophy's grace and Q
    const cool = applyCoolOff(pairs, t, 1);
    expect(cool.consequences.map((c) => c.pair)).toEqual([
      ["a", "b"],
      ["a", "y"],
      ["x", "z"],
    ]);
    // a|y: the cool-off moves only the direction below −40; atrophy moves only the one at or above it.
    const ay = cool.consequences[1]!;
    if (ay.kind !== "coolOff") throw new Error("expected a cool-off consequence");
    expect(ay.maxTowardMinDelta).toBe(0);
    const atrophyFirst = applyCoolOff(applyAtrophy(pairs, t, 1).store, t, 1).store;
    const coolFirst = applyAtrophy(applyCoolOff(pairs, t, 1).store, t, 1).store;
    expect(atrophyFirst).toEqual(coolFirst);
  });
});

describe("ADR-26 cool-off — no-anchor pair (test k, module half; D3, D6 item 3)", () => {
  it("a pair below −40 with empty history and lastInteractionTick null has no anchor and is never moved", () => {
    const s0 = start(-60, null);
    expect(coolOffAnchor(rec(s0))).toBeNull();
    expect(applyCoolOff(s0, 1_000_000, 1)).toEqual({ store: s0, consequences: [] });
  });

  it("a pair with empty history but a lastInteractionTick anchors on that tick", () => {
    const s0 = start(-60, 500);
    expect(coolOffAnchor(rec(s0))).toBe(500);
    expect(firstCooled(s0, 500, 500 + Q + 3)).toBe(500 + Q);
  });
});

describe("ADR-26 D4 numeric rule at the memory threshold (test j, arithmetic half; Human Decision 9)", () => {
  /** The exact arithmetic tick.ts applies on a cool-off-only tick: affinity steps up, the owner's baseline moves by the same actual delta. */
  function coolWithBaseline(affinity: number, baseline: number, steps: number): { affinity: number; baseline: number } {
    for (let i = 0; i < steps; i++) {
      const next = Math.min(CAP, affinity + R);
      baseline = baseline + (next - affinity);
      affinity = next;
    }
    return { affinity, baseline };
  }

  it("the reviewer's case (−99.5 / −85, 1,778 steps, then −0.5): exact arithmetic gives −15, strict double comparison gives −14.999999999999993, so no memory forms", () => {
    expect(MEMORY_TUNING.relationshipChangeSignificance).toBe(15);
    const r = coolWithBaseline(-99.5, -85, 1778);
    const movement = r.affinity - 0.5 - r.baseline;
    expect(movement).toBe(-14.999999999999993);
    expect(considerRelationalFormation([], 1, "b", movement)).toEqual([]);
  });

  it("the −114 mirror is arithmetic only (a running game cannot hold that baseline); strict comparison also misses there", () => {
    const r = coolWithBaseline(-99.5, -114, 1778);
    const movement = r.affinity + 0.5 - r.baseline;
    expect(movement).toBe(14.999999999999993);
    expect(considerRelationalFormation([], 1, "b", movement)).toEqual([]);
  });

  it("the positive runtime path matches a control with no cool-off: from −52 reset to −40, conversation ticks (+0.05) form on the 301st tick", () => {
    const conversationStep = TASK_TUNING.conversationAffinityDeltaPerTick;
    expect(conversationStep).toBe(0.05);
    const ticksToForm = (affinity: number, baseline: number): number => {
      for (let k = 1; k < 1000; k++) {
        affinity += conversationStep;
        if (considerRelationalFormation([], k, "b", affinity - baseline).length > 0) return k;
      }
      throw new Error("never formed");
    };
    for (let startAffinity = -100; startAffinity < -40; startAffinity += 0.5) {
      const cooled = coolWithBaseline(startAffinity, startAffinity, 4000);
      expect(cooled.affinity).toBe(CAP);
      expect(cooled.affinity - cooled.baseline).toBe(0);
      expect(ticksToForm(cooled.affinity, cooled.baseline)).toBe(ticksToForm(CAP, CAP));
    }
    // 300 × 0.05 summed in doubles is 14.999999999999147, so today's strict rule forms on the
    // 301st tick, with or without the cool-off (Option I: not the cool-off's doing).
    expect(ticksToForm(CAP, CAP)).toBe(301);
  });

  it("pure cool-off never forms a memory and drifts (affinity − baseline) by < 1e-10 over ten full episodes from −100", () => {
    let worst = 0;
    for (let episode = 0; episode < 10; episode++) {
      const gap0 = -(10 + 0.4 * episode); // every start gap below the threshold
      const r = coolWithBaseline(-100, -100 - gap0, 3001);
      worst = Math.max(worst, Math.abs(r.affinity - r.baseline - gap0));
      expect(considerRelationalFormation([], 1, "b", r.affinity - r.baseline)).toEqual([]);
    }
    expect(worst).toBeLessThan(1e-10);
  });
});
