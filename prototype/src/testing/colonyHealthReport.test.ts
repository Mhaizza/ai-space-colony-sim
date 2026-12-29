// Stage 3 Slice 1 (#177) — long-run baseline report. SKIPPED in the normal test run.
//
// Set COLONY_HEALTH_REPORT to an output path to run it (several minutes):
//   COLONY_HEALTH_REPORT=/tmp/colony-health.json npx vitest run src/testing/colonyHealthReport.test.ts
// It writes per-day rows (with wall time and save size), the food-phase split and the
// determinism checks for 3 colonists × 14 days and 8 colonists × 10 days, seeds 1–3.
// design/stage-3-slice-1-results.md is written from that file.
//
// Wall time comes from performance.now and differs between machines and runs; it is reported,
// never asserted. Conflict numbers are pre-C2 (#176 C2 waits for ADR-26) — not tuning targets.

// @ts-expect-error — no @types/node in this zero-runtime-dependency prototype (Stage 1 plan);
// Node/Vitest resolve this builtin at runtime regardless of the missing type declarations.
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SAVE_FORMAT_VERSION } from "../core/serialization.js";
import { createColonyState } from "./colonyFixture.js";
import { checkColonyDeterminism, runColonyHealth, summarizeByFoodPhase } from "./colonyHealth.js";

const outPath = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.COLONY_HEALTH_REPORT;

/** The baseline matrix: colony size, days, and the day after which the save/load check splits the run. */
const MATRIX = [
  { colonists: 3, days: 14, loadAtDay: 10 },
  { colonists: 8, days: 10, loadAtDay: 5 },
] as const;
const SEEDS = [1, 2, 3] as const;

describe.skipIf(!outPath)("colony health baseline report (#177)", () => {
  it("runs the baseline matrix and writes the report", () => {
    const runs = [];
    for (const { colonists, days, loadAtDay } of MATRIX) {
      for (const seed of SEEDS) {
        const health = runColonyHealth(createColonyState(seed, colonists), {
          days,
          measureSaveEachDay: true,
          now: () => performance.now(),
        });
        const determinism = checkColonyDeterminism(seed, colonists, days, loadAtDay, health.finalState);
        runs.push({
          colonists,
          seed,
          days: health.days,
          foodOutTick: health.foodOutTick,
          byFoodPhase: summarizeByFoodPhase(health),
          determinism,
        });
        expect(determinism.doubleRunIdentical && determinism.saveRoundTripStable && determinism.rosterOrderIndependent
          && determinism.saveLoadContinuationIdentical && determinism.replay.kind === "match").toBe(true);
      }
    }
    writeFileSync(outPath!, JSON.stringify({ saveFormatVersion: SAVE_FORMAT_VERSION, conflictNumbers: "pre-C2, not for tuning", runs }, null, 2));
  }, 60 * 60 * 1000);
});
