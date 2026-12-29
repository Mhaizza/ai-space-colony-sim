// Stage 3 Slice 1 (#177) — shared N-colonist test fixture. Test support only: nothing under
// src/simulation, src/colonist, src/decision or src/core imports this module.
//
// The roster is fixed so every Stage 3 measurement runs the same colony:
//   colonist-1 has no base trait; colonist-k (k >= 2) takes STAGE3_TRAIT_CYCLE[(k - 1) % 4].
// For 8 colonists that is: [], resilient, gregarious, wary, driven, resilient, gregarious, wary.
// This is the same spread the #176, #180, #186 and #193 spikes used, so their numbers stay
// comparable with this harness. Skills stay empty: no shipped task declares a requiredSkill,
// so a skill spread would change the save bytes and nothing else.
//
// Kept apart from the existing 3-colonist fixtures (run.test.ts, tick.test.ts, ...) on
// purpose: no current seed-hunt test changes because of this file.

import type { ColonistIdentity } from "../colonist/colonist.js";
import type { TraitId } from "../colonist/traits.js";
import { createInitialState } from "../simulation/run.js";
import type { SimulationState } from "../simulation/tick.js";

/** Trait cycle for colonists 2..N (colonist-1 has none). Order is part of the fixture contract. */
export const STAGE3_TRAIT_CYCLE: readonly TraitId[] = ["driven", "resilient", "gregarious", "wary"];

/** Colony sizes this slice measures: Stage 2 runtime size and the Stage 3 target (spec §10). */
export const STAGE3_COLONY_SIZES = [3, 8] as const;

/**
 * The fixed roster for an N-colonist colony, in id order (`colonist-1` .. `colonist-N`).
 * Ids are zero-free decimal suffixes, so for N <= 9 ordinal id order equals numeric order.
 */
export function buildColonyRoster(size: number): readonly ColonistIdentity[] {
  if (!Number.isInteger(size) || size < 1 || size > 9) {
    throw new Error(`colony size must be an integer from 1 to 9, got ${String(size)}`);
  }
  return Array.from({ length: size }, (_, i) => ({
    id: `colonist-${i + 1}`,
    name: `C${i + 1}`,
    skills: [],
    baseTraits: i === 0 ? [] : [STAGE3_TRAIT_CYCLE[i % STAGE3_TRAIT_CYCLE.length]!],
  }));
}

/**
 * A fresh simulation for the fixed N-colonist roster. `rosterOrder` lets a test feed the same
 * colonists to createInitialState in another order; ADR-22 D1 sorts them, so the result must
 * not depend on it (that is one of the determinism checks).
 */
export function createColonyState(seed: number, size: number, rosterOrder: "id" | "reversed" = "id"): SimulationState {
  const roster = buildColonyRoster(size);
  const ordered = rosterOrder === "id" ? roster : [...roster].reverse();
  const [first, ...rest] = ordered;
  return createInitialState(seed, first!.id, first!.name, first!.skills, first!.baseTraits, rest);
}
