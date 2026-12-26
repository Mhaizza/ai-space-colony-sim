# Stage 3 — Colony Health Re-measure after #193 and C2

**Version:** 0.1.3
**Phase:** Phase 3 — Stage 3 (measurement only)
**Status:** Draft — in review as a Draft PR; not merged. This is the re-run that `design/stage-3-slice-1-results.md` §7 asks for. No simulation behavior, tuning value, save format, test or CLI surface changed.
**Author:** Claude (Implementer)
**Tracks:** GitHub issue #207 (follow-up of #177, closed); measures the effect of #193 (PR #201) and #176 C2 (PR #202)
**Build measured:** `main` at `5e972de` (C1 #194, save v9 #195, #193 / ADR-28 #201, C2 / ADR-26 #202, docs #203 and #204). Save format version in every save: 9.
**Historical base:** `5e972de` is the measured base and stays the base of every number here. `main` later gained #196's change (PR #206, `f9d11bc`), which also changed the report harness `colonyHealth.ts`; this note does not measure `main` after #196, and the matrix was not re-run for it.
**Raw data:** `prototype/reports/stage-3-remeasure-5e972de.json` (same harness and schema as the first round).

---

## 1. What was run

The first round's report, unchanged, on the newer `main`:

| Item | Value |
|---|---|
| Base commit | `main` `5e972de` |
| Harness | `prototype/src/testing/colonyHealth.ts` and `colonyHealthReport.test.ts`, unchanged from #197 to `5e972de` (PR #206 later changed `colonyHealth.ts`) |
| Roster | `colonist-1..N`: `[]`, then `resilient, gregarious, wary, driven` repeating; no skills (same as the first round) |
| Seeds | 1, 2, 3 for each size |
| Length | 3 colonists × 14 days; 8 colonists × 10 days |
| Save/load split | after day 10 (3 colonists) / day 5 (8 colonists) |
| Runner | Bun 1.4.5, one run, shared cloud container (4 min 9 s for the whole matrix) |

Command: `COLONY_HEALTH_REPORT=<path> bun test src/testing/colonyHealthReport.test.ts` (Bun, as in the first round; no `node_modules` were installed).

Compared with:

- **Baseline:** `prototype/reports/stage-3-slice-1-baseline.json`, `main` `ed5ec5b` (C1 + save v9), the first round (`design/stage-3-slice-1-results.md`).
- **After #193:** `prototype/reports/stage-3-193-after-adr28.json`, committed with PR #201 (`9fdc7ec`), the same harness on the #193 build before C2.

The JSON's `conflictNumbers` field still reads "pre-C2, not for tuning" because the label is fixed in the report test. On this build the conflict numbers are **post-C2**. They are still not tuning targets.

## 2. Determinism (all pass)

The same five checks per run as the first round: two runs byte-identical, save round trip stable, `verifyReplay` match, reversed roster gives the same save, save at day *k* + load + continue gives the same save.

| Colonists | Seed | Days | Food reaches 0 (tick / day) | All five checks | Final save (MB) |
|---|---|---|---|---|---|
| 3 | 1 | 14 | 13397 / 9.30 | pass | 13.4 |
| 3 | 2 | 14 | 12746 / 8.85 | pass | 12.9 |
| 3 | 3 | 14 | 13620 / 9.46 | pass | 12.6 |
| 8 | 1 | 10 | 4947 / 3.44 | pass | 23.2 |
| 8 | 2 | 10 | 5075 / 3.52 | pass | 23.8 |
| 8 | 3 | 10 | 5069 / 3.52 | pass | 23.1 |

Food-out ticks are the same as on the #193 build; C2 does not move them.

## 3. Before and after food runs out (per colonist per day, ranges over seeds 1–3)

| Colonists | Phase | Decisions: baseline → #193 → now | Confrontations: baseline → #193 → now | Final save MB: baseline → now |
|---|---|---|---|---|
| 3 | fed | 28.8–31.5 → 30.7–31.8 → 30.7–31.8 | 0.000–0.042 → 0.037–0.042 → 0.037–0.042 | |
| 3 | food out | **389.5–415.1** → 21.4–34.5 → 20.1–33.2 | 0.067–0.133 → 0.083–0.133 → **0.000** | 27.5–28.1 → 12.6–13.4 |
| 8 | fed | 24.2–25.3 → 21.6–24.2 → 21.6–24.2 | 0 → 0 → 0 | |
| 8 | food out | **431.8–432.7** → 21.6–26.7 → 22.0–26.7 | 0.146–0.271 → 0.125–0.396 → 0.125–0.292 | 92.4–92.5 → 23.1–23.8 |

Phase averages exclude the transition day, as in the first round.

- **#193 holds.** After food runs out, decisions stay at the fed level (20–33 per colonist per day) instead of jumping to ~400. Higher-priority interrupts and suspension overflows after food out are 16–29 and 0.5–0.8 per colonist per day (first round: 358–400 and 345–386).
- **Saves are about a quarter of the first round's size** at 8 colonists × 10 days (23 MB against 92 MB), and about half at 3 colonists × 14 days.
- **C2 changes the run from the first cool-off on, and only from then.** C2 deliberately changes affinity, so from the earliest tick a cool-off is eligible (first Confrontation + Q = 720 ticks), relationship state, the PRNG trace and therefore downstream decisions, events and logs can differ from the #193 build; the small decision changes in the table above (for example 3 colonists, seed 1, food out: 34.5 → 33.2) come from that. On the days before that, every per-day count field in the report (all fields except wall time) is identical to the #193 build; the report compares whole days, not single ticks:

| Colonists | Seed | First Confrontation (tick, day) | Earliest eligible cool-off tick T + Q (day) | Days identical to #193 | First field(s) that differ |
|---|---|---|---|---|---|
| 3 | 1 | 11527, 9 | 12247 (9) | 1–8 | min affinity, hostile/fractured directions, save bytes |
| 3 | 2 | 8641, 7 | 9361 (7) | 1–6 | min and max affinity, hostile/fractured directions, save bytes |
| 3 | 3 | 11521, 9 | 12241 (9) | 1–8 | min affinity, hostile/fractured directions, save bytes |
| 8 | 1 | 7201, 6 | 7921 (6) | 1–5 | hostile/fractured directions, save bytes |
| 8 | 2 | 10079, 7 | 10799 (8) | 1–7 | hostile/fractured directions, save bytes |
| 8 | 3 | 8626, 6 | 9346 (7) | 1–6 | hostile/fractured directions, save bytes |

  T is the clock tick the probe reads after the `tick()` call that emitted the Confrontation event (`state.clock.tick`); `applyCoolOff` skips a pair while `currentTick − anchor < Q`, so T + Q is the earliest eligible tick by this Confrontation's anchor, assuming the pair is not in that tick's `excludedPairs`. The probe does not record the tick a cool-off actually first applied, and this table says nothing about pairs that never confronted. In every run the first differing day is the day of T + Q. First Confrontation ticks come from the read-only probe (§4); the daily comparison is `compare-r1.md` in the evidence (its last table used T + 721; this table corrects that to T + Q, with the same days).

## 4. Conflict after C2

Terms used here: a **pair** is two colonists; each pair has two **directions** (each one's affinity toward the other). "Worst day" is plan §8's M1a measure: the colony's Confrontations on its worst single day divided by the number of colonists. It is a colony rate, not the most any one colonist had. None of this is a new Gate C2 run: Gate C2 was measured and passed in PR #202 on `0925acd` (14 days, seeds 1, 2, 3, 17, baseline and C2 side by side) and that result stands; this note measures a different matrix (8 colonists × 10 days, seeds 1–3, no baseline arm).

Whole run, per colonist per day, baseline → #193 → now:

| Colonists | Seed | Confrontations | Worst day (per colonist) | Hostile/fractured directions on the last day | Lowest affinity on the last day |
|---|---|---|---|---|---|
| 3 | 1 | 0.048 → 0.048 → 0.024 | 0.333 → 0.333 → 0.333 | 2 → 2 → 0 | −67.0 → −66.0 → −40.0 |
| 3 | 2 | 0.048 → 0.071 → 0.024 | 0.333 → 0.333 → 0.333 | 2 → 2 → 0 | −67.0 → −79.5 → −40.0 |
| 3 | 3 | 0.071 → 0.048 → 0.024 | 0.333 → 0.333 → 0.333 | 2 → 2 → 0 | −79.5 → −65.5 → −40.0 |
| 8 | 1 | 0.087 → 0.237 → 0.175 | 0.250 → 0.625 → 0.625 | 12 → 28 → 4 | −65.5 → −65.5 → −52.5 |
| 8 | 2 | 0.163 → 0.075 → 0.075 | 0.500 → 0.250 → 0.250 | 20 → 12 → 0 | −65.5 → −53.0 → −40.0 |
| 8 | 3 | 0.150 → 0.175 → 0.138 | 0.375 → 0.500 → 0.375 | 16 → 24 → 8 | −66.0 → −65.5 → −52.5 |

A read-only probe (project files, not committed) ran the same fixture and `tick()` loop and recorded every Confrontation by pair. "Recovered" is the **first recovery**: the first tick after the Confrontation at which both directions of the pair are at or above −40. The probe does not record the pair's state at T + W (Confrontation tick + refractory window), which Gate C2 also reported; that is not measured here.

| Colonists | Seed | Days | Confrontations | Pairs confronting | Pairs confronting twice | Pairs with a first recovery (ticks after the Confrontation) | Pairs not recovered at end |
|---|---|---|---|---|---|---|---|
| 3 | 1–3 | 14 | 1 each | 1 each | 0 | 1/1 each, 1344–1369 | 0 |
| 8 | 1 | 10 | 14 | 14 of 28 | 0 | 12/14, 1344–1369 | 2, both confronted 12–16 ticks before the end |
| 8 | 2 | 10 | 6 | 6 of 28 | 0 | 6/6, 1344 | 0 |
| 8 | 3 | 10 | 11 | 11 of 28 | 0 | 8/11, 1344–1394 | 3, all confronted 14–15 ticks before the end |
| 8 | 1 / 2 / 3 | 14 | 18 / 18 / 18 | 18 / 18 / 18 | 0 | 18/18, 17/18, 17/18 | 0, 1, 1 (13 and 16 ticks before the end) |

- **M1a (worst day ≤ 1 per colonist) holds in every run.** The worst day is 5 Confrontations among 8 colonists (8 colonists, seed 1, day 8: 0.625). No pair confronts twice, and every pair whose Confrontation was more than 1394 ticks before the end had its first recovery.
- **The hostile/fractured directions and the −52.5 left on the last day are recent, not stuck.** A read-only end-state check (8 colonists, day 10) lists every direction below −40:
  - seed 1: 4 directions = 2 pairs, both confronted 12–16 ticks before the end (−52.5 each way);
  - seed 3: 8 directions = 3 pairs that confronted 14–15 ticks before the end (−52.5), plus 1 pair at −40.5 both ways that never confronted and has no history entry. Its last interaction was 479 ticks before the end, less than Q = 720, so its cool-off (anchored on the last interaction when there is no history, ADR-26) has not started yet.
  - Seed 2 ends with none.
- **The 8-colonist × 14-day probe's first-recovery numbers match those recorded in PR #202** for seeds 1–3 (made on `0925acd`): 18/18, 17/18, 17/18 pairs, in 1344–1369, 1344, 1344–1394 ticks. #204 is docs-only. This reproduces that one reported line for seeds 1–3 only; it does not re-run Gate C2 (no seed 17, no baseline arm, no T + W, no M2–M5).
- **Food-out-phase rate at 8 colonists, seed 1: 0.292 per colonist per day** (days 5–10). This is above Gate C2's M1 bar of 0.25, but M1 is the mean over days 3–14 of a 14-day run; over days 3–10 of this run the same mean is 0.219, and over days 3–14 of the 14-day probe 0.188 (the figure in PR #202). Reported, not judged; no tuning.

## 5. Run cost

Per-day wall time still grows with the retained event log on the measured base (#196: design recorded in #204; implementation merged later as PR #206, `f9d11bc`, after `5e972de`, and not measured here):

| Colonists | Wall on day 5 → last day (s), seeds 1–3 | Event-log records, day 5 → last day |
|---|---|---|
| 3 (day 14) | 0.11 → 1.50, 0.11 → 1.21, 0.10 → 1.17 | ~37k → ~105–110k |
| 8 (day 10) | 0.30 → 2.50, 0.28 → 2.49, 0.33 → 2.85 | ~92–94k → ~192–196k |

Per-day event counts are flat (≈ 20k per day at 8 colonists), which is consistent with the per-tick whole-log copy found in the first round's finding 4. Day-10 wall time at 8 colonists is lower than in the first round (2.5–2.9 s against 5.7–6.2 s), which is consistent with the smaller event log after #193 (about 20k against 42k events per food-out day); one timing run cannot isolate the cause. Wall times are one Bun run on a shared container: directional only, not benchmarks.

## 6. Findings

1. **Determinism holds** at 3 and 8 colonists, across the food-out point and a mid-run save/load, on all six runs.
2. **#193 is fixed on `main`.** Decisions after food runs out drop from ~390–433 to 20–33 per colonist per day, and the final save from 92 MB to 23 MB at 8 colonists × 10 days.
3. **C2 is working on `main`.** Every pair whose Confrontation had time to cool had its first recovery to −40 within 1344–1394 ticks; no pair confronted twice; the hostile/fractured directions at the end belong to pairs whose anchor is younger than Q (Confrontations 12–16 ticks before the end, and one non-confronting pair at −40.5 whose last interaction was 479 ticks before the end). PR #202's first-recovery line for seeds 1–3 reproduces on `5e972de`. This is not a new Gate C2 result.
4. **Run cost (#196) remains on the measured base.** Wall time per day still grows with the event log at `5e972de`. #196 has since merged as PR #206 (`f9d11bc`); its effect is not measured in this note.
5. **Stale label in the report output.** The report test writes `conflictNumbers: "pre-C2, not for tuning"` on every build. On `main` after #202 that label is wrong. It is a one-line test-only change; it is not made here (measurement only). Proposed as its own small follow-up, outside #196's scope.

No finding here asks for a simulation code change.

## 7. Limits

- **Bun, not Vitest**, as in the first round. CI runs Vitest on Node 22; it does not run this report (the test is skipped unless `COLONY_HEALTH_REPORT` is set).
- **One run.** Counts are deterministic; wall times are not.
- **Same matrix as the first round** (3 × 14 days, 8 × 10 days, seeds 1–3), so the 8-colonist runs here are shorter than Gate C2's 14 days and do not include seed 17. The 14-day probe covers seeds 1–3 only.
- **The probe and the end-state check are not part of the repository.** They import the repository's own modules and write nothing into the simulation; they live in the project files with their output (`conflict-probe.ts`, `below-at-end.ts`).
- Food is never restocked on `main`, so every run after day 3.5 (8 colonists) or day 9.5 (3 colonists) is a starvation run, as in the first round.
- One fixed roster; no trait or skill sweep.

## 8. Follow-ups (not done here)

- #196 — per-tick whole-log copy: merged as PR #206 (`f9d11bc`) after the measured base; not measured here.
- #199 — critical need eat/sleep just past the threshold (open, not started).
- Report label `pre-C2` (finding 5), its own small change.

## Changelog

- 0.1.0 (2026-12-26) — re-measure on `main` `5e972de`, compared with `ed5ec5b` (baseline) and `9fdc7ec` (#193).
- 0.1.1 (2026-12-26) — review R1 (Jarvis): §3 states what C2 changes and from which day, with the identical-day table; §4 defines pair, direction, M1a and first recovery, keeps PR #202's Gate C2 as the gate result, and corrects 0.1.0's claim that every hostile direction at the end came from a fresh Confrontation (seed 3 also has one non-confronting pair at −40.5, found by a read-only end-state check); §5 and §8 wording on #196 and on timing cause. No matrix rerun; added a read-only end-state probe.
- 0.1.2 (2026-12-26) — review R2 (Jarvis) P3: §3 cool-off column is the earliest eligible tick T + Q (was T + 721), with its convention and limits stated. No matrix rerun.
- 0.1.3 (2026-12-26) — integrated with `main` `f9d11bc` (#196, PR #206) for the PR: tracking issue #207, and the measured base `5e972de` is marked as the historical base, not a measurement after #196. Numbers unchanged; no matrix rerun.
