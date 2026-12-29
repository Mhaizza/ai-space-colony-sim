# Stage 3 Slice 1 — Baseline Results (#177)

**Version:** 0.1.0
**Phase:** Phase 3 — Stage 3, Slice 1 (measurement only)
**Status:** Merged to `main` via PR #197 (`e67ce05`, 2026-12-24); #177 closed as completed on 2026-12-24. No simulation behavior, tuning value, save format or CLI surface changed. The numbers describe `ed5ec5b` only (before #193 and C2); the re-measure on later `main` is `design/stage-3-remeasure-results.md`.
**Author:** Claude (Implementer)
**Tracks:** GitHub issue #177
**Build measured:** `main` at `ed5ec5b` (includes #176 C1, PR #194, and save format v9, PR #195). Save format version in every save: 9.
**Raw data:** `prototype/reports/stage-3-slice-1-baseline.json` (every per-day row, phase split and determinism result below).

> **Conflict numbers are pre-C2.** #176 C1 is on `main`; C2 waits for ADR-26. Confrontation counts, hostile/fractured directions and affinity extremes in this note describe the current build. They are not calibration targets and must not be used to tune anything.

---

## 1. What was run

**Run setup at a glance**

| Item | Value |
|---|---|
| Base commit | `main` `ed5ec5b` = #176 C1 (PR #194, squash) on top of save v9 (PR #195, `f30251d`) |
| Save format | v9 (ADR-27) |
| Roster | `colonist-1..N`: `[]`, then `resilient, gregarious, wary, driven` repeating; no skills |
| Seeds | 1, 2, 3 for each size |
| Length | 3 colonists × 14 days (20,160 ticks); 8 colonists × 10 days (14,400 ticks) |
| Save/load split | after day 10 (3 colonists) / day 5 (8 colonists) |
| Normal suite | 8 colonists × 5 days, seed 1 (determinism); 3 colonists × 4 days, seed 1 (harness) |
| Runner | Bun 1.4.5, one run of the report, shared cloud container |

- **Fixture:** `prototype/src/testing/colonyFixture.ts`. Roster `colonist-1..N`; colonist-1 has no base trait, colonist-k takes `[driven, resilient, gregarious, wary][(k-1) mod 4]`, so 8 colonists are `[], resilient, gregarious, wary, driven, resilient, gregarious, wary`. No skills (no shipped task declares a `requiredSkill`). Same spread as the #176, #180, #186 and #193 spikes. The 3-colonist roster is the first three of the 8.
- **Harness:** `prototype/src/testing/colonyHealth.ts`. Calls the real `tick()` once per step exactly as `run()` does (a test checks the final state equals `run()`'s), counts events per in-game day, and reads the relationship store, `world.foodStock` and the save size at each day end. It writes nothing into the simulation.
- **Report run:** `prototype/src/testing/colonyHealthReport.test.ts`, skipped unless `COLONY_HEALTH_REPORT` is set. Matrix: 3 colonists × 14 days and 8 colonists × 10 days, seeds 1, 2, 3. Run once with Bun 1.4.5 on the cloud container (8 min 36 s for the whole matrix including all determinism runs).
- **Day:** clock ticks `((day-1)·1440, day·1440]`. **Food phase:** `fed` = food above 0 at day end; `transition` = food reached 0 during the day; `food out` = 0 all day. Nothing restocks food on `main` (`restockFood` has no caller), so every run has at most one transition day. Phase averages never include the transition day.

## 2. Determinism (all pass)

Five checks per run: two independent runs byte-identical; `serialize(deserialize(save)) === save`; `verifyReplay(initial, final)`; roster fed in reverse gives the same save; save at day *k*, load, run the rest gives the same save as running straight through.

| Colonists | Seed | Days | Food reaches 0 (tick / day) | Double run | Save round trip | Replay | Roster order | Save/load at day | Final save (MB) | Wall total (s) |
|---|---|---|---|---|---|---|---|---|---|---|
| 3 | 1 | 14 | 12720 / 8.83 | identical | stable | match | identical | 10: identical | 28.1 | 8.1 |
| 3 | 2 | 14 | 12727 / 8.84 | identical | stable | match | identical | 10: identical | 27.5 | 9.0 |
| 3 | 3 | 14 | 12714 / 8.83 | identical | stable | match | identical | 10: identical | 28.0 | 8.9 |
| 8 | 1 | 10 | 4799 / 3.33 | identical | stable | match | identical | 5: identical | 92.5 | 24.4 |
| 8 | 2 | 10 | 4831 / 3.35 | identical | stable | match | identical | 5: identical | 92.5 | 22.5 |
| 8 | 3 | 10 | 5055 / 3.51 | identical | stable | match | identical | 5: identical | 92.4 | 26.2 |

The normal test suite repeats these five checks at 8 colonists × 5 days, seed 1, which crosses the food-out point (food reaches 0 at tick 4,799).

## 3. Before and after food runs out (per colonist per day)

| Colonists | Seed | Phase | Days | Decisions | Events | Higher-priority interrupts | Suspension overflows | Confrontations (pre-C2) | Wall ms/day |
|---|---|---|---|---|---|---|---|---|---|
| 3 | 1 | fed | 8 | 31.5 | 2398 | 23.7 | 4.3 | 0.00 | 145 |
| 3 | 1 | transition (day 9) | 1 | 34.0 | 2529 | 26.7 | 7.7 | 0.00 | 173 |
| 3 | 1 | food out | 5 | 405.7 | 5150 | 373.9 | 360.2 | 0.13 | 1363 |
| 3 | 2 | fed | 8 | 28.8 | 2356 | 21.0 | 4.5 | 0.00 | 127 |
| 3 | 2 | transition (day 9) | 1 | 41.7 | 2607 | 34.3 | 5.7 | 0.00 | 213 |
| 3 | 2 | food out | 5 | 389.5 | 5044 | 358.3 | 345.2 | 0.13 | 1548 |
| 3 | 3 | fed | 8 | 30.7 | 2409 | 22.8 | 3.7 | 0.04 | 108 |
| 3 | 3 | transition (day 9) | 1 | 41.0 | 2599 | 33.3 | 3.3 | 0.33 | 204 |
| 3 | 3 | food out | 5 | 415.1 | 5203 | 384.8 | 372.8 | 0.07 | 1562 |
| 8 | 1 | fed | 3 | 24.3 | 2108 | 16.3 | 1.8 | 0.00 | 211 |
| 8 | 1 | transition (day 4) | 1 | 28.6 | 2430 | 21.1 | 7.0 | 0.00 | 294 |
| 8 | 1 | food out | 6 | 432.7 | 5285 | 400.3 | 386.2 | 0.15 | 3912 |
| 8 | 2 | fed | 3 | 25.3 | 2132 | 17.4 | 3.4 | 0.00 | 175 |
| 8 | 2 | transition (day 4) | 1 | 25.3 | 2406 | 18.0 | 6.0 | 0.00 | 301 |
| 8 | 2 | food out | 6 | 432.2 | 5280 | 399.7 | 386.3 | 0.27 | 3614 |
| 8 | 3 | fed | 3 | 25.1 | 2113 | 17.2 | 3.3 | 0.00 | 157 |
| 8 | 3 | transition (day 4) | 1 | 26.4 | 2417 | 19.3 | 7.0 | 0.00 | 386 |
| 8 | 3 | food out | 6 | 431.8 | 5274 | 398.8 | 384.4 | 0.25 | 4230 |

- **Before food runs out the colony is quiet.** 3 colonists: 29–32 decisions and 0–0.04 confrontations per colonist per day over 8 days. 8 colonists: 24–25 decisions and no confrontations over 3 days.
- **After food runs out, decisions jump about 13–18× and stay there.** This is #193 (a blocked tier-2 hunger candidate re-interrupts every tick): higher-priority interrupts and suspension overflows go from 2–24 to 345–400 per colonist per day. This note only measures it; #193 has its own design thread.
- **Food runs out much earlier at 8 colonists** (day 3.3–3.5) than at 3 (day 8.8), because the same 100-unit stock is shared by more colonists. So an 8-colonist run of more than 3 days is mostly a starvation run on `main` today.

## 4. Per-day rows, seed 1

**3 colonists, seed 1** (totals per day, whole colony)

| Day | Phase | Decisions | Events | Confrontations (pre-C2) | Pairs confronting | Hostile/fractured directions | Lowest affinity | Offers created / accepted | Event-log records | Save (MB) | Wall (s) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | fed | 27 | 4142 | 0 | 0 | 0 | 0.0 | 2 / 0 | 4142 | 0.4 | 0.12 |
| 2 | fed | 86 | 7472 | 0 | 0 | 0 | 0.0 | 18 / 0 | 11614 | 1.4 | 0.12 |
| 3 | fed | 113 | 7708 | 0 | 0 | 0 | 0.0 | 15 / 0 | 19322 | 2.3 | 0.13 |
| 4 | fed | 93 | 7500 | 0 | 0 | 0 | 0.0 | 16 / 0 | 26822 | 3.3 | 0.14 |
| 5 | fed | 108 | 7677 | 0 | 0 | 0 | 0.0 | 13 / 0 | 34499 | 4.2 | 0.14 |
| 6 | fed | 110 | 7667 | 0 | 0 | 0 | -0.5 | 16 / 0 | 42166 | 5.2 | 0.16 |
| 7 | fed | 132 | 7896 | 0 | 0 | 0 | -1.9 | 24 / 0 | 50062 | 6.3 | 0.17 |
| 8 | fed | 88 | 7487 | 0 | 0 | 0 | -30.0 | 21 / 0 | 57549 | 7.3 | 0.18 |
| 9 | transition | 102 | 7588 | 0 | 0 | 0 | -31.2 | 22 / 1 | 65137 | 8.3 | 0.17 |
| 10 | foodOut | 724 | 11960 | 1 | 1 | 2 | -52.5 | 162 / 1 | 77097 | 11.1 | 0.24 |
| 11 | foodOut | 1346 | 16391 | 0 | 0 | 2 | -53.5 | 202 / 1 | 93488 | 15.4 | 0.35 |
| 12 | foodOut | 1341 | 16291 | 0 | 0 | 2 | -53.5 | 207 / 1 | 109779 | 19.6 | 1.61 |
| 13 | foodOut | 1340 | 16339 | 1 | 1 | 2 | -66.0 | 208 / 0 | 126118 | 23.9 | 2.13 |
| 14 | foodOut | 1335 | 16273 | 0 | 0 | 2 | -67.0 | 206 / 1 | 142391 | 28.1 | 2.49 |

**8 colonists, seed 1** (totals per day, whole colony)

| Day | Phase | Decisions | Events | Confrontations (pre-C2) | Pairs confronting | Hostile/fractured directions | Lowest affinity | Offers created / accepted | Event-log records | Save (MB) | Wall (s) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | fed | 87 | 10513 | 0 | 0 | 0 | -0.5 | 8 / 1 | 10513 | 1.2 | 0.13 |
| 2 | fed | 191 | 19430 | 0 | 0 | 0 | -9.1 | 56 / 0 | 29943 | 3.8 | 0.19 |
| 3 | fed | 304 | 20657 | 0 | 0 | 0 | -37.9 | 34 / 0 | 50600 | 6.6 | 0.31 |
| 4 | transition | 229 | 19443 | 0 | 0 | 0 | -40.0 | 72 / 0 | 70043 | 9.5 | 0.29 |
| 5 | foodOut | 3508 | 42677 | 0 | 0 | 0 | -40.0 | 514 / 2 | 112720 | 23.4 | 1.04 |
| 6 | foodOut | 3482 | 42429 | 1 | 1 | 4 | -52.5 | 512 / 2 | 155149 | 37.2 | 2.63 |
| 7 | foodOut | 3475 | 42410 | 2 | 2 | 6 | -53.0 | 524 / 1 | 197559 | 51.2 | 4.05 |
| 8 | foodOut | 3441 | 42100 | 1 | 1 | 8 | -53.0 | 516 / 3 | 239659 | 64.9 | 4.76 |
| 9 | foodOut | 3436 | 42072 | 2 | 2 | 10 | -65.0 | 516 / 1 | 281731 | 78.7 | 4.85 |
| 10 | foodOut | 3427 | 41995 | 1 | 1 | 12 | -65.5 | 507 / 1 | 323726 | 92.5 | 6.15 |


## 5. Findings

1. **Determinism holds at 3 and 8 colonists**, across the food-out point and across a mid-run save/load, for all six runs.
2. **Confrontation runaway (#176) is gone before food runs out.** C1's gate (≤ 1 Confrontation per colonist per day) holds on every day of every run, including starvation days: the highest day is 4 Confrontations among 8 colonists (seed 2, day 10). Pre-C2 numbers; C2 is still open on #176.
3. **Hostile directions still grow during starvation** (8 colonists, seed 2: 0 → 20 of 56 directions by day 10; lowest affinity −65 to −66 in every 8-colonist run). Reported, not judged: it is pre-C2 and runs under the #193 churn.
4. **Run cost: the #180 per-event copy is fixed, but each tick still copies the whole event log.** `appendTickRecords` (`records/logs.ts`) concatenates once per tick, so a day costs time in proportion to the records already retained. With flat events per day (≈ 42,000/day at 8 colonists during starvation), wall time per day still grows: seed 1, day 5 → day 10 goes 1.0 s → 6.2 s while the event log grows 113k → 324k records. A separate probe run of the same harness without per-day saves, on `main` and on a scratch copy (not committed) that appends in place, gave the same per-day counts on both, and the scratch copy took a flat ~0.2 s per day (10 days: ~1.9 s against ~19.9 s on `main`, Bun, same machine). In-place append breaks the logs' purity contract, so a fix is a design question for its own issue (#196), not this slice.
5. **Save size grows with the retained log**: 8 colonists reach ~9.5–9.8 MB by the end of day 4 and 92.4–92.5 MB by day 10; 3 colonists 8.1–8.3 MB by day 9 and 27.5–28.1 MB by day 14. Most of the growth after food runs out is #193 churn (≈ 14 MB per day at 8 colonists against ≈ 1.2–3.0 MB per fed day).

## 6. Limits

- **Bun, not Vitest.** Everything here was run with `bun test` (Bun 1.4.5), because the project's Vitest install (`npm ci`) was not run in this session. Bun runs the same test files, but Vitest on Node 22 (what CI runs) was not used for these numbers. CI runs the normal suite with Vitest and `tsc` on the PR; the report itself has only been run with Bun.
- **The report is a skipped test.** `colonyHealthReport.test.ts` is skipped in every normal run (CI included) and only runs when `COLONY_HEALTH_REPORT` is set, so CI does not re-check these numbers.
- **One run only.** The report ran once. Counts are deterministic and would repeat exactly; wall times would not.
- Wall times are from one Bun run in a shared cloud container. They include garbage collection, and the report serializes the save every day in the same process, which adds heap pressure that can land in the next day's time. Use them for shape (flat vs growing), not as benchmarks; CI runs Vitest on Node 22 and will differ.
- Three seeds per size; one fixed roster. No trait or skill sweep.
- Starvation dominates every 8-colonist day after day 4 and every 3-colonist day after day 9, so post-food-out numbers mix #193's churn with everything else. Re-measure after #193.
- Conflict numbers are pre-C2 (see top).
- The normal test suite does not pin any count: it checks the harness and determinism only. Counts live here and in the JSON, so a later behavior change updates this note rather than breaking a test.

## 7. Follow-ups (not done here)

- #193 — blocked tier-2 hunger re-interrupts every tick (design in its own thread).
- #196 — per-tick whole-log copy in `appendTickRecords` (finding 4), design first; no code in this PR.
- #176 C2 — waits for ADR-26 Accepted.
- Re-run this report after #193 and C2 merge (`COLONY_HEALTH_REPORT=<path> npx vitest run src/testing/colonyHealthReport.test.ts`).

## Changelog

- 0.1.0 (2026-12-24) — first baseline on `main` `ed5ec5b`.
