# Stage 3 — Colony Health Re-measure after #193 and C2

**Version:** 0.1.0
**Phase:** Phase 3 — Stage 3 (measurement only)
**Status:** Draft — awaiting review and Human approval. No card yet: this is the re-run that `design/stage-3-slice-1-results.md` §7 asks for; a tracking issue is needed before it goes to a PR. No simulation behavior, tuning value, save format, test or CLI surface changed.
**Author:** Claude (Implementer)
**Tracks:** follow-up of #177 (closed); measures the effect of #193 (PR #201) and #176 C2 (PR #202)
**Build measured:** `main` at `5e972de` (C1 #194, save v9 #195, #193 / ADR-28 #201, C2 / ADR-26 #202, docs #203 and #204). Save format version in every save: 9.
**Raw data:** `prototype/reports/stage-3-remeasure-5e972de.json` (same harness and schema as the first round).

---

## 1. What was run

The first round's report, unchanged, on the newer `main`:

| Item | Value |
|---|---|
| Base commit | `main` `5e972de` |
| Harness | `prototype/src/testing/colonyHealth.ts` and `colonyHealthReport.test.ts`, unchanged since #197 |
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
- **C2 changes only conflict numbers.** Every per-day count is identical to the #193 build until the first day a pair cools off (day 6–9), as expected from ADR-26.

## 4. Conflict after C2

Whole run, per colonist per day, baseline → #193 → now:

| Colonists | Seed | Confrontations | Worst day (per colonist) | Hostile/fractured directions on the last day | Lowest affinity on the last day |
|---|---|---|---|---|---|
| 3 | 1 | 0.048 → 0.048 → 0.024 | 0.333 → 0.333 → 0.333 | 2 → 2 → 0 | −67.0 → −66.0 → −40.0 |
| 3 | 2 | 0.048 → 0.071 → 0.024 | 0.333 → 0.333 → 0.333 | 2 → 2 → 0 | −67.0 → −79.5 → −40.0 |
| 3 | 3 | 0.071 → 0.048 → 0.024 | 0.333 → 0.333 → 0.333 | 2 → 2 → 0 | −79.5 → −65.5 → −40.0 |
| 8 | 1 | 0.087 → 0.237 → 0.175 | 0.250 → 0.625 → 0.625 | 12 → 28 → 4 | −65.5 → −65.5 → −52.5 |
| 8 | 2 | 0.163 → 0.075 → 0.075 | 0.500 → 0.250 → 0.250 | 20 → 12 → 0 | −65.5 → −53.0 → −40.0 |
| 8 | 3 | 0.150 → 0.175 → 0.138 | 0.375 → 0.500 → 0.375 | 16 → 24 → 8 | −66.0 → −65.5 → −52.5 |

A read-only probe (project files, not committed) ran the same fixture and `tick()` loop and recorded every Confrontation by pair:

| Colonists | Seed | Days | Confrontations | Pairs confronting | Pairs confronting twice | Recovered to −40 (ticks after the Confrontation) | Not recovered at end |
|---|---|---|---|---|---|---|---|
| 3 | 1–3 | 14 | 1 each | 1 each | 0 | 1/1 each, 1344–1369 | 0 |
| 8 | 1 | 10 | 14 | 14 of 28 | 0 | 12/14, 1344–1369 | 2, both confronted 12–16 ticks before the end |
| 8 | 2 | 10 | 6 | 6 of 28 | 0 | 6/6, 1344 | 0 |
| 8 | 3 | 10 | 11 | 11 of 28 | 0 | 8/11, 1344–1394 | 3, all confronted 14–15 ticks before the end |
| 8 | 1 / 2 / 3 | 14 | 18 / 18 / 18 | 18 / 18 / 18 | 0 | 18/18, 17/18, 17/18 | 0, 1, 1 (13 and 16 ticks before the end) |

- **"Conflict as punctuation" holds on every day of every run.** The worst day is 5 Confrontations among 8 colonists (0.625 per colonist, against C1's ≤ 1). No pair confronts twice; every Confrontation that has had time to cool has cooled.
- **The hostile directions and the −52.5 left on the last day are fresh episodes**, not stuck ones: each belongs to a pair that confronted in the last 16 ticks of the run.
- **The 8-colonist × 14-day probe matches the Gate C2 measurement** recorded in PR #202 (made on `0925acd`): 18/18, 17/18, 17/18 recovered, in 1344–1369, 1344, 1344–1394 ticks. #204 is docs-only, so `5e972de` reproduces the gate result.
- **Food-out-phase rate at 8 colonists, seed 1: 0.292 per colonist per day** (days 5–10). This is above Gate C2's M1 bar of 0.25, but M1 is measured over days 3–14 of a 14-day run; over days 3–10 of this run it is 0.219, and over days 3–14 of the 14-day probe 0.188 (the gate's figure). Reported, not judged.

## 5. Run cost

Per-day wall time still grows with the retained event log (#196, design approved in #204, not implemented):

| Colonists | Wall on day 5 → last day (s), seeds 1–3 | Event-log records, day 5 → last day |
|---|---|---|
| 3 (day 14) | 0.11 → 1.50, 0.11 → 1.21, 0.10 → 1.17 | ~37k → ~105–110k |
| 8 (day 10) | 0.30 → 2.50, 0.28 → 2.49, 0.33 → 2.85 | ~92–94k → ~192–196k |

Per-day event counts are flat (≈ 20k per day at 8 colonists), so the growth is the per-tick whole-log copy, as in the first round's finding 4. It is smaller than the first round (8 colonists, day 10: 6.2 s) only because #193 halved the events per day. Wall times are one Bun run on a shared container: use them for shape, not as benchmarks.

## 6. Findings

1. **Determinism holds** at 3 and 8 colonists, across the food-out point and a mid-run save/load, on all six runs.
2. **#193 is fixed on `main`.** Decisions after food runs out drop from ~390–433 to 20–33 per colonist per day, and the final save from 92 MB to 23 MB at 8 colonists × 10 days.
3. **C2 is working on `main`.** Every Confrontation that had time to cool came back to −40 in 1344–1394 ticks; no pair confronted twice; hostile directions at the end are only pairs that confronted in the last 16 ticks. Gate C2's 8-colonist recovery numbers reproduce on `5e972de`.
4. **Run cost (#196) remains.** Wall time per day still grows with the event log. Nothing to change here; #196 already has an approved plan.
5. **Stale label in the report output.** The report test writes `conflictNumbers: "pre-C2, not for tuning"` on every build. On `main` after #202 that label is wrong. It is a one-line test-only change; it is not made here (measurement only). Proposed as a small follow-up or as part of the #196 PR.

No finding here asks for a simulation code change.

## 7. Limits

- **Bun, not Vitest**, as in the first round. CI runs Vitest on Node 22; it does not run this report (the test is skipped unless `COLONY_HEALTH_REPORT` is set).
- **One run.** Counts are deterministic; wall times are not.
- **Same matrix as the first round** (3 × 14 days, 8 × 10 days, seeds 1–3), so the 8-colonist runs here are shorter than Gate C2's 14 days and do not include seed 17. The 14-day probe covers seeds 1–3 only.
- **The probe is not part of the repository.** It imports the repository's own modules and writes nothing into the simulation; it lives in the project files with its output.
- Food is never restocked on `main`, so every run after day 3.5 (8 colonists) or day 9.5 (3 colonists) is a starvation run, as in the first round.
- One fixed roster; no trait or skill sweep.

## 8. Follow-ups (not done here)

- A tracking issue for this re-measure, if the Human wants it merged.
- #196 — per-tick whole-log copy (design approved, implementation not approved yet).
- #199 — critical need eat/sleep just past the threshold (open, not started).
- Report label `pre-C2` (finding 5).

## Changelog

- 0.1.0 (2026-12-26) — re-measure on `main` `5e972de`, compared with `ed5ec5b` (baseline) and `9fdc7ec` (#193).
