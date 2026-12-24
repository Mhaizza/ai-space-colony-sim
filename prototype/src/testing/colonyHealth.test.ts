// Stage 3 Slice 1 (#177) — N-colonist fixture, long-run health harness and 8-colonist
// determinism. Measurement only: these tests check that the harness reads the run correctly and
// that the run is deterministic. They pin no behavior counts (confrontations, decisions, ...):
// those live in the checked-in report (design/stage-3-slice-1-results.md), because they are
// pre-C2 numbers and must not turn into tuning targets.
//
// Test-time budget: one 8-colonist × 5-day reference run, four more runs for the determinism
// checks, and one 3-colonist × 4-day run. 5 days at 8 colonists reaches the food-out day
// (food runs out during day 4 for seed 1), so determinism is checked across that point too.

import { beforeAll, describe, expect, it } from "vitest";
import { TICKS_PER_DAY } from "../config/constants.js";
import { serialize } from "../core/serialization.js";
import { run } from "../simulation/run.js";
import { buildColonyRoster, createColonyState, STAGE3_TRAIT_CYCLE } from "./colonyFixture.js";
import {
  checkColonyDeterminism,
  runColonyHealth,
  saveByteLength,
  summarizeByFoodPhase,
  type ColonyHealthRun,
  type DeterminismReport,
} from "./colonyHealth.js";

const LONG = 120_000;

describe("colony fixture (#177)", () => {
  it("builds colonist-1..N with the fixed trait cycle and no skills", () => {
    const roster = buildColonyRoster(8);
    expect(roster.map((c) => c.id)).toEqual(Array.from({ length: 8 }, (_, i) => `colonist-${i + 1}`));
    expect(roster.map((c) => c.baseTraits)).toEqual([
      [], ["resilient"], ["gregarious"], ["wary"], ["driven"], ["resilient"], ["gregarious"], ["wary"],
    ]);
    expect(roster.every((c) => c.skills.length === 0)).toBe(true);
    expect(STAGE3_TRAIT_CYCLE).toEqual(["driven", "resilient", "gregarious", "wary"]);
  });

  it("3 colonists are the first three of the 8-colonist roster", () => {
    expect(buildColonyRoster(3)).toEqual(buildColonyRoster(8).slice(0, 3));
  });

  it("rejects sizes outside 1..9", () => {
    for (const bad of [0, 10, 2.5, -1]) expect(() => buildColonyRoster(bad)).toThrow();
  });

  it("creates a fresh state in canonical id order whichever order the roster is fed", () => {
    const byId = createColonyState(7, 8);
    const reversed = createColonyState(7, 8, "reversed");
    expect(byId.colonists.map((c) => c.colonist.identity.id)).toEqual(buildColonyRoster(8).map((c) => c.id));
    expect(serialize(reversed)).toBe(serialize(byId));
  });
});

describe("colony health harness (#177)", () => {
  let three: ColonyHealthRun;

  beforeAll(() => {
    three = runColonyHealth(createColonyState(1, 3), { days: 4, measureSaveEachDay: true });
  }, LONG);

  it("leaves the run unchanged: final state equals run() over the same ticks", () => {
    const plain = run(createColonyState(1, 3), 4 * TICKS_PER_DAY).finalState;
    expect(serialize(three.finalState)).toBe(serialize(plain));
  }, LONG);

  it("reports one row per day with consistent counts", () => {
    expect(three.days.map((d) => d.day)).toEqual([1, 2, 3, 4]);
    expect(three.colonists).toBe(3);
    // Every event lands in the event log, so per-day event counts sum to the log length.
    expect(three.days.reduce((s, d) => s + d.events, 0)).toBe(three.finalState.eventLog.length);
    expect(three.days.reduce((s, d) => s + d.decisions, 0)).toBe(three.finalState.decisionLog.length);
    expect(three.days.at(-1)!.eventLogRecords).toBe(three.finalState.eventLog.length);
    for (const d of three.days) {
      expect(d.saveBytes).toBeGreaterThan(0);
      expect(d.wallMs).toBeNull(); // no clock passed: nothing non-deterministic in the result
      expect(d.pairsConfronting).toBeLessThanOrEqual(d.confrontations);
      expect(d.minAffinity).toBeLessThanOrEqual(d.maxAffinity);
    }
    expect(three.days.at(-1)!.saveBytes).toBe(saveByteLength(serialize(three.finalState)));
  });

  it("is deterministic itself: the same run gives the same rows", () => {
    const again = runColonyHealth(createColonyState(1, 3), { days: 4, measureSaveEachDay: true });
    expect(again.days).toEqual(three.days);
    expect(again.foodOutTick).toBe(three.foodOutTick);
  }, LONG);

  it("records wall time only when a clock is passed in", () => {
    let t = 0;
    const timed = runColonyHealth(createColonyState(1, 3), { days: 1, now: () => (t += 5) });
    expect(timed.days[0]!.wallMs).toBe(5);
    expect(timed.days[0]!.saveBytes).toBeNull();
  }, LONG);

  it("starts only on a day boundary and needs at least one day", () => {
    const mid = run(createColonyState(1, 3), 10).finalState;
    expect(() => runColonyHealth(mid, { days: 1 })).toThrow(/day boundary/);
    expect(() => runColonyHealth(createColonyState(1, 3), { days: 0 })).toThrow();
  });

  it("splits a run at the food-out point and keeps the transition day apart", () => {
    // 3 colonists, seed 1: food lasts past day 4, so every day is "fed".
    expect(three.foodOutTick).toBeNull();
    const split = summarizeByFoodPhase(three);
    expect(split.fed?.days).toBe(4);
    expect(split.transition).toBeNull();
    expect(split.foodOut).toBeNull();
  });
});

describe("8-colonist determinism across food-out (#177)", () => {
  let eight: ColonyHealthRun;
  let report: DeterminismReport;

  beforeAll(() => {
    eight = runColonyHealth(createColonyState(1, 8), { days: 5 });
    report = checkColonyDeterminism(1, 8, 5, 2, eight.finalState);
  }, LONG);

  it("the 5-day run crosses the food-out point (so the checks cover both sides of it)", () => {
    expect(eight.foodOutTick).not.toBeNull();
    const split = summarizeByFoodPhase(eight);
    expect(split.fed).not.toBeNull();
    expect(split.transition).not.toBeNull();
    expect(split.foodOut).not.toBeNull();
  });

  it("double run is byte-identical", () => {
    expect(report.doubleRunIdentical).toBe(true);
  });

  it("save round trip is byte-stable", () => {
    expect(report.saveRoundTripStable).toBe(true);
  });

  it("verifyReplay matches", () => {
    expect(report.replay.kind).toBe("match");
  });

  it("roster input order does not change the result", () => {
    expect(report.rosterOrderIndependent).toBe(true);
  });

  it("save at day 2, load and continue gives the same save as running straight through", () => {
    expect(report.saveLoadContinuationIdentical).toBe(true);
  });
});
