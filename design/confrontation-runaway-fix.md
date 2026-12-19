# Design — Confrontation Runaway Fix (#176)

**Version:** 0.2.0 (Human chose Option C — see Changelog)
**Phase:** Phase 3 — Stage 3 prerequisite (blocks #177's multi-day measurements)
**Status:** Option C chosen by Human (2026-12-19, #176 thread), to ship as C1 then C2. Awaiting ChatGPT design review, then Human approval of the design. C1 implementation (§9) starts only after both and after finding F1 is fixed; C2 also waits for ADR-26 Accepted. No `prototype/src` change is made by this document.
**Author:** Claude (Planner)
**Tracks:** GitHub issue #176 (found by the Stage 3 spike; #177 waits on it)
**Authority (treated as authoritative):** ADR-18 D3/D4/D6/D8 and its Revisit Trigger (`ai-studio/adr/0018-social-action-space.md`, Accepted); ADR-20 D4/D7 (`ai-studio/adr/0020-relationship-record-storage.md`, Accepted); ADR-25 (`ai-studio/adr/0025-conflict-runtime-state-and-save-format-v8.md`, Accepted); `design/confrontation-conflict-protocol.md` v0.2.0 D1–D10 (Human-approved); `design/engineering-specification.md` v0.4.0 §10 ("conflict as punctuation" is a binding calibration target); `design/relational-memory-influence.md` v0.2.2 (person-match, #170)

**Traceability rule:** every claim about current code below was checked by reading the named file on `main` at `5e17387`. Every number comes from a local spike run against `main` or a scratch copy; the scripts are in the project files under `ai-space-colony-sim/issue-176/spike/` (not committed).

---

## 1. Symptom

Local runs on `main` (seed 1–3, 17; 3 and 8 colonists; no code change):

| Colonists | Day 1 | Day 2 | Day 3 | Day 4 | Day 7 |
|---|---|---|---|---|---|
| 3 — confrontations per colonist | 0 | 0–4 | 102–121 | 133–152 | 173–205 |
| 8 — confrontations per colonist | 0 | 0.6–5 | 224–271 | 256–284 | 329–368 |
| 8 — pairs Hostile or worse | 0/28 | 5–7/28 | 11–12/28 | 18/28 | 20–23/28 |

From day 3 every colonist sits at stress 1.00, every confronting pair sits at affinity −100, and a confronting pair fires again with a median gap of 3 ticks. This contradicts the binding target "conflict events must be exceptional punctuation, not daily noise" (ADR-18 "Deferred to engineering", engineering spec §10).

## 2. Root cause — four mechanisms that stack

Each one alone would be survivable. Together they turn every relationship into a permanent, per-minute fight.

### RC1 — Atrophy runs every tick on every pair that ever interacted, and it dominates

- Code: `colonist/relationships.ts` `applyAtrophy` subtracts `atrophyPerTick = 0.02` from both directions of every pair with a non-null `lastInteractionTick`, every tick. `simulation/tick.ts` (atrophy block, ~L630–663) exempts only a pair that is inside an active companionship/meal/comfort task that tick.
- Magnitude: 0.02 × 1,440 = **−28.8 affinity per day** per pair. Measured positive sources for the same pairs: **+0.4 to +2.3 per day**. Measured on seed 1, 3 colonists: c1|c2 went −15.8 → −38.5 → −100 with zero negative events before day 3 (otherNeg −17.3, −24.9 on days 1–2 was all atrophy).
- Authority says otherwise: ADR-18 (Consequences) "extended-avoidance atrophy continues to operate on **pairs that never interact**"; the ADR-12 change-source table restated in ADR-18 D6 calls it "Extended avoidance … Negative drift … **Low**"; ADR-20 D4 leaves "atrophy duration" as a prototype tuning value. The implementation has no "extended" (no grace window) and is not "low" relative to the positive sources; it even runs on pairs that work side by side at the workstation all shift.
- Effect: every pair that ever spoke once crosses into Hostile (< −40) in about 2 days without any real negative event.

### RC2 — Stress saturates at 1.0 for everyone by day 3 (context, not fixed here)

- Measured (`spike/stress.ts`, 3 colonists): day 2 `psychNeedDeprivation` +1.90, day 3 +3.82 (summed over colonists); Purpose and Social reach 0. Purpose has no serving task in Stage 2 (known, `tasks.ts`), and relief channels are at most 0.0008/tick.
- Effect: Confrontation's stress conjunct (D1c, combined ≥ 0.9 or 1.3) is always true from day 3, so the gate reduces to "Hostile pair + same module".
- Scope: this is a Stage 2/3 need-calibration matter, not #176. The fix below must hold **even when stress is saturated**, because that is the condition Stage 3 will run in until needs are recalibrated. Flagged as follow-up F3 (§7).

### RC3 — No refractory period: the conjunction is re-drawn every tick at p = 0.25

- Design `confrontation-conflict-protocol.md` D4 says explicitly: "there is no 'cooldown' state — the conjunction itself … is the only gate".
- Code: `simulation/conflictDetection.ts` `detectConfrontations` draws once per eligible pair per tick; `CONFLICT_TUNING.conflictFireProbability = 0.25`. A Hostile pair shares a module 650–800 ticks a day (shift at the workstation, then the bunk), so the expected rate is one fire every 4 ticks while co-located.
- Each fire adds the `hostileProximityConflict` spike (+0.15) to both participants, which keeps stress pinned at 1.0 even if RC2 were fixed. Positive feedback.

### RC4 — Hostile and Fractured are absorbing states: there is no way back

- Every repair path ADR-18 D6 names is gated off for Hostile pairs by construction: sought offers need both directions non-hostile (protocol D4 sought gate); Shared Meal needs a non-hostile partner (`sharedMealPartnerId`); Comfort/Conversation/Shared Downtime are offer-backed. Atrophy only pulls down. No source moves a Hostile pair up.
- ADR-18 D6 says repair happens "through later positive interactions" — those can never happen for a Hostile pair. Once a pair reaches −100, it stays there for the rest of the run (every baseline seed, days 3–7).

### How they combine

RC1 makes every pair Hostile within ~2 days → RC2 removes the stress gate → RC3 turns eligibility into a fire every few ticks, and its spike keeps stress pinned → RC4 makes the result permanent. ADR-18's own Revisit Trigger anticipated this: "Confrontation rates cannot be tuned into the exceptional-punctuation band … → revisit D4's conjunction structure." Plain retuning cannot fix it: thresholds are irrelevant once stress saturates, and a lower `conflictFireProbability` only changes "every 4 ticks" into "every 40 ticks".

## 3. Evidence — counterfactual spikes

Scratch copy of `main` with three toggles (`spike/experiments.ts`): per-pair refractory window **W**, atrophy grace **G** since `lastInteractionTick` plus an atrophy floor **F**, and a cool-off drift **r** toward −40 that starts **Q** ticks after the pair's last Confrontation. Day = 1,440 ticks.

**8 colonists, 7 days, seeds 1–3 (confrontations per colonist per day on day 7; pairs Hostile+ on day 7; lowest affinity):**

| Variant | Day 7 conf/col | Hostile+ pairs | Lowest affinity |
|---|---|---|---|
| Baseline `main` | 329–368 | 20–23/28 | −100 |
| A: W = 1 day | 2.5–2.9 | 20–23/28 | −100 |
| B without W: G = 1 day, F = −40 | 21–52 (runaway resumes day 6–7) | 3–6/28 | −100 |
| B: G = 1 day, F = −40, W = 1 day | 0.3–1.0 | 3–8/28 (rising) | −65 |
| C: B + Q = 0.5 day, r = 0.02/tick, W = 2 days (seeds 1–2) | 0.3–0.4 | 1–3/28 | −52 |

**3 colonists, 14 days, seeds 1–3:**

| Variant | Confrontations over 14 days | Pairs still Hostile on day 14 |
|---|---|---|
| Baseline `main` (7-day runs only) | 400–600 per day from day 4 | 3/3 at −100 from day 4 |
| B (G, F, W = 1 day) | seed 1: 5 (one per day, days 10–14); seed 3: 9 (one per day, days 7–14) | 1/3, never recovers |
| C (B + cool-off) | seed 1: 1 (day 10, recovered day 11); seed 3: 2 (days 10, 12) | 0/3 |

**8 colonists, 12 days, seeds 1–2 (B uses W = 1 day; C uses W = 2 days, Q = 0.5 day, r = 0.02):**

| Variant | Conf/col/day, mean days 3–12 | Conf/col/day, days 10–12 | Hostile+ pairs, days 10–12 | Trend |
|---|---|---|---|---|
| B | 0.50–0.80 | 0.9–1.6 | 8–13/28 | rising every day, no pair recovers |
| C | 0.11–0.14 | 0.1–0.4 | 1–3/28 | flat; pairs come and go |

Colony-wide under C that is 0–3 Confrontations per day among 8 people, none before day 6, each pair back at Tense within about a day.

Reading: A caps the rate but leaves the colony permanently hostile (daily noise, not punctuation). B removes the cause of mass hostility, but any pair that does become Hostile then confronts once per window forever (RC4 untouched). C is the only variant where a conflict is an episode with an end.

Side finding during the spikes — see F1 (§7): with conflicts reduced, seed 2 (3 colonists) hits a pre-existing invariant crash on day 6–7. It is not caused by these toggles; it is exposed by them.

## 4. Options

### Option A — Refractory window only

- **Change:** a pair is not conjunction-eligible for **W** ticks after its last Confrontation (ineligible pairs consume zero PRNG draws, keeping protocol D4's draw discipline). Last-Confrontation tick derived from the pair's persisted history (§6.2), so no new persisted field.
- **Fixes:** RC3 only.
- **Result:** ~2.5–2.9 confrontations per colonist per day at 8 colonists; 70–80% of pairs at −100 by day 7, permanently.
- **Authority:** design revision of protocol D4 (v0.3.0). No ADR. Save stays v8.
- **Verdict:** stops the per-minute symptom but still fails "punctuation". Not recommended alone.

### Option B — Atrophy that matches "extended avoidance" + refractory window

- **Change 1 (RC1):** atrophy applies only to a pair whose `lastInteractionTick` is at least **G** ticks ago (extended avoidance), and it cannot push a direction below the Tense/Hostile boundary **F = −40**. Avoidance alone can make a pair Tense, never Hostile; Hostility needs real negative events (declined offers, Confrontation).
- **Change 2 (RC3):** Option A's window **W**.
- **Fixes:** RC1 and RC3.
- **Result:** no confrontation at all for the first 5 days; afterwards 0.1–1 per colonist per day at 8 colonists, but the number of Hostile pairs keeps rising and none recovers. At 3 colonists a single Hostile pair confronts once a day from then on.
- **Authority:** atrophy grace/floor is an implementation alignment with ADR-18 and ADR-20 D4 (atrophy duration is a tuning value) — no ADR. W is a protocol D4 revision. Save stays v8.
- **Verdict:** a large improvement, but the rate drifts upward over time because RC4 is untouched.

### Option C — Option B + a cool-off path out of Hostile (chosen)

- **Change 3 (RC4):** a pair whose last Confrontation is at least **Q** ticks ago, and that is below −40 in a direction, drifts back up toward −40 at **r** per tick in that direction, until it reaches −40 (Tense). It never drifts above −40: a cooled pair is still Tense, and real repair above that still needs the positive interactions ADR-18 D6 names (which become reachable again once both directions are above −40). W is set longer than Q so a pair cools off before it is eligible again.
- **Fixes:** RC1, RC3, RC4.
- **Result:** at 3 colonists, 1–2 confrontations in 14 days per seed, each followed by recovery within a day or two; 0 pairs Hostile at day 14. At 8 colonists over 12 days, 0.11–0.14 confrontations per colonist per day (days 3–12), Hostile pairs flat at 1–3 of 28.
- **Authority:** the cool-off is a new upward affinity movement that ADR-12/ADR-18 D6 do not list. ADR-18's Revisit Trigger says "a new affinity source … → a new ADR against this one". So **Option C needs an ADR** (proposed ADR-26, §6.4). Save can stay v8 (all state is derived, §6.2).
- **Verdict:** the only option that meets "punctuation" with an end to each episode. Can ship in two PRs: C1 = Option B (no ADR) first, then C2 = cool-off once ADR-26 is accepted.

### Considered and not recommended now

| Option | Why not now |
|---|---|
| Retune only (lower p, higher thresholds) | Stress is saturated (RC2), so thresholds do nothing; lower p only stretches the gap. ADR-18's Revisit Trigger names this exact failure. |
| Avoidance behavior (ADR-18 "Avoidance" as a candidate weight away from a hostile partner) | Stage 2 colonists cannot avoid the shift workstation, so co-location barely changes; touches perception and the decision family. Good Stage 3 texture, not the fix. |
| Fix stress saturation (RC2) instead | Needs a Purpose-serving task and need recalibration — a Stage 3 design question of its own. Without it the conflict gate must hold under saturated stress anyway. |
| One confrontation per colonist at a time (reuse `inConflictUntilTick`) | Mixes the 3-tick display overlay (ADR-25) with a rate limit; still no exit from Hostile. |

## 5. Recommendation and Human choice

**Chosen by Human 2026-12-19: Option C.** The recommendation was Option C, shipped as C1 (atrophy alignment + refractory, no ADR) then C2 (cool-off, ADR-26).** C1 alone already stops the runaway for Stage 3's first measurements; C2 removes the slow upward drift that B shows over longer runs.

Provisional starting values (calibration, not architecture): G = 1 day (1,440 ticks), F = −40, W = 2 days (2,880), Q = 0.5 day (720), r = 0.02/tick. These are the values the spikes used.

## 6. Design details

### 6.1 Atrophy (C1, RC1)

- `applyAtrophy` eligibility gains: `clock.tick − lastInteractionTick ≥ atrophyGraceTicks`. The current exemption for pairs inside an active social task stays.
- Floor: atrophy never moves a direction below `atrophyFloorAffinity` (−40). A direction already below the floor is left unchanged by atrophy (atrophy never moves it up either).
- `applyAtrophy` needs the current tick (it now only receives `elapsedDuration`); signature change inside M10, ADR-20 D7's interface sketch shows `applyAtrophy(store, elapsedDuration)` — adding the tick is an interface detail, not a shape change. Flagged for review.
- Tuning moves from the module-local `RELATIONSHIP_TUNING` into `config/tuning.ts` (the existing "ponytail" note in `relationships.ts` already asks for this when the file is touched).

### 6.2 Refractory window (C1, RC3) — derived, not persisted

- Rule: a pair is not conjunction-eligible while `clock.tick − lastConfrontationTick(pair) < confrontationRefractoryTicks`. Ineligible pairs consume zero `confrontationTrigger` draws (protocol D4 unchanged in spirit).
- `lastConfrontationTick(pair)` = the newest entry in the pair's persisted bounded history (ADR-20 D6) whose `changeSource` is `"directConflict"`. A Confrontation's delta (−12) is above the significance threshold (5), so it always enters history.
- Eviction: history keeps the newest 12 significant entries. A `directConflict` entry can be evicted only by 12 later significant interactions on the same pair; then the window is treated as elapsed. For a Hostile pair nothing else is significant today (declines are −0.5; companionship deltas are per-tick and small), so in practice the newest conflict is always present. Accepted as a documented limit; the alternative is a persisted `lastConflictTick` field (ADR-20 shape amendment + save v9), listed as F4.
- Detection reads history from the same fixed relationship store it already reads for D1a, so no observability or phase change.

### 6.3 Cool-off drift (C2, RC4)

- Phase: Phase 3, inside M10's existing continuous-state step, in canonical pair order, after atrophy (same ordering ADR-20 already fixes for atrophy).
- Rule: for each pair with a `directConflict` in history, if `clock.tick − lastConfrontationTick ≥ coolOffDelayTicks`, each direction below −40 moves up by `coolOffPerTick × elapsed`, capped at −40.
- Consequence: emitted as an M10 fact-only consequence (new kind `"coolOff"`, alongside `"atrophy"`), so relational memory formation sees it the same way it sees atrophy. Per-tick deltas are tiny, so it never enters history by itself.
- Constraint: `confrontationRefractoryTicks > coolOffDelayTicks` (a constants test), so a pair cannot be re-eligible before it starts cooling.

### 6.4 ADR determination

| Part | ADR needed? | Why |
|---|---|---|
| Atrophy grace + floor (6.1) | No | Aligns code with ADR-18 ("pairs that never interact") and ADR-12 ("Low"); ADR-20 D4 leaves atrophy duration to tuning. |
| Refractory window (6.2) | No | Revises protocol D4's "no cooldown" sentence (design v0.3.0, Human approval). No new persisted state, no new event, no union widening. |
| Cool-off drift (6.3) | **Yes — ADR-26** | A new upward affinity movement not in ADR-12's source table; ADR-18's Revisit Trigger requires a new ADR for a new affinity source. ADR-26 amends ADR-18 D6 (adds cool-off as the one non-interaction repair path, capped at −40) and ADR-20 D7 (M10 owns it, Phase 3, canonical order). If it is modelled as a new `RelationshipChangeSource` member it also widens ADR-20's closed union; the draft keeps it as a consequence kind instead, so the persisted union stays unchanged. |

### 6.5 Determinism, save and replay

- **Determinism:** all three rules are pure functions of persisted state (`lastInteractionTick`, pair history, clock). Same seed → identical run; canonical pair order unchanged; input-order independence holds.
- **PRNG stream:** refractory pairs stop drawing, so the draw sequence differs from today's `main` after the first Confrontation. Any test that pins a seed-specific trace past that point needs a new pin.
- **Save format:** stays v8; no new field, no new event kind, no closed-union widening (if 6.3 uses a consequence kind). ADR-25 is unchanged.
- **Replay:** same-build replay only (the rule already used for #170). A v8 save made before the change loads fine but replays under the new rules, so it is not expected to match its old trace.

### 6.6 Tests that will change (known today)

Atrophy currently starts one tick after the first interaction, and several tests rely on that to form a relational memory within 800 ticks:
- `decision/decide.test.ts` #170 real-tick pin "a relational memory formed by real ticks flips which candidate a later decision selects" (`atrophyStateThatFormsRelationalMemory`, 800 ticks).
- `replay/replay.test.ts` "replay stays deterministic once cumulative atrophy actually forms a Relational memory".
- `simulation/tick.test.ts` "a real run path forms a Relational memory once cumulative atrophy drift becomes significant", and the atrophy-exclusion tests.
- `colonist/relationships.test.ts` atrophy eligibility tests.

These need new fixtures (start past the grace window, or use a Confrontation as the negative source). The #170 evidence itself (person-match) is unaffected; only how the test produces its memory changes. This is a P1 review point: the re-pinned #170 test must still show a natural run, not a hand-authored memory.

## 7. Findings and open questions

- **F1 — Pre-existing crash exposed by fewer conflicts (separate bug, blocks implementation).** With a 1-day refractory window, seed 2 at 3 colonists throws `Invalid SimulationState: suspendedGoal and suspendedExecution must both be null or both be present` at tick 9,604. State before the crash: colonist-1 holds the same goal key (`voluntary:social:sharedDowntime:colonist-3`) as both current and suspended goal; colonist-2's suspended goal is backed by offer 82, which expires at 9,604; `abandonInitiatorGoal` clears only the current slot when the keys match (`else if`), so the suspended copy loses its offer and fails validation. Not reproduced on `main` for seeds 1–8 and 17 over 7 days (there, permanent conflict keeps colonists out of offers). Any option above will make this reachable, so it needs its own issue and fix before or with C1. Repro script: `spike/crash.ts`.
- **F2 — Values for G, F, W, Q, r** are provisional calibration (§5). The Human may prefer a different F (e.g. −10, which in spikes produced no conflict at all in 7 days at 3 colonists — too quiet).
- **F3 — Stress saturation (RC2)** should get its own Stage 3 issue (Purpose has no serving task; Social reaches 0). Out of #176's scope.
- **F4 — Persisted `lastConflictTick` instead of history-derived.** Cleaner semantics, costs an ADR-20 shape amendment and save v9. Recommended only if the reviewer rejects the eviction limit in 6.2.
- **F5 — Avoidance behavior** (ADR-18 "Avoidance") stays unimplemented; candidate for Stage 3 texture.

## 8. Acceptance criteria and metrics

Measured with the Stage 3 Slice 1 harness (#177) or the spike scripts, seeds 1, 2, 3, 17; 3 and 8 colonists; 14 days. Thresholds are proposals for the Human to confirm.

| # | Metric | Target |
|---|---|---|
| M1 | Confrontations per colonist per day, mean over days 3–14 | ≤ 0.25 (one every 4 days or rarer) |
| M2 | Same pair firing twice within W ticks | never (hard invariant, unit test) |
| M3 | A pair entering Hostile with no negative event (decline or Confrontation) since it was last above −40 | never (atrophy alone cannot make Hostility) |
| M4 | (C2) A Hostile/Fractured pair with no Confrontation for Q + 3 days | back at ≥ −40 |
| M5 | Pairs at −100 on day 14 | 0 with C2; reported with C1 |
| M6 | Conflict still happens | ≥ 1 Confrontation across the 4 seeds at 8 colonists within 14 days |
| M7 | Determinism | same seed bit-identical, replay passes, input-order independent (existing spike checks) |
| M8 | Regression | full `npm --prefix prototype test` green after the §6.6 re-pins |

## 9. Implementation scope after approval

- **PR C1 (no ADR):** `colonist/relationships.ts` (atrophy grace + floor, tuning moved to `config/tuning.ts`), `simulation/conflictDetection.ts` (refractory eligibility from history), `simulation/tick.ts` (pass tick into atrophy), protocol design v0.3.0 (D4 sentence), tests per §6.6 and §8. Requires F1 fixed first.
- **PR C2 (after ADR-26 Accepted):** M10 cool-off step + consequence kind, constants test W > Q, tests for M4/M5.

## 10. Required validation commands

```powershell
npm --prefix prototype test
npm exec --prefix prototype -- tsc --noEmit -p prototype/tsconfig.json
node tools/ai-workflow/validate-workflow-pack.mjs .
git diff --check
```

## 11. Decision Log

| Decision | Rationale | Alternatives rejected |
|---|---|---|
| Treat #176 as four stacked causes, not one bad constant | Spikes show each cause alone is survivable and any single fix leaves a failure mode | Retune p/thresholds only |
| Option C (C1 then C2) — Human-chosen 2026-12-19 | Only variant where each conflict episode ends | A (still daily noise), B (absorbing Hostility drifts upward) |
| Derive refractory and cool-off timing from persisted history | No save bump, no ADR-25 change | New persisted field (F4) |
| Keep stress saturation out of scope | Separate Stage 3 calibration question | Folding need recalibration into #176 |

## 12. Kanban Update

**Card:** #176 Confrontation runaway (design first)
**Status:** Review — Option C chosen by Human; ChatGPT design review required, then Human approval.
**Completed:** Root cause (RC1–RC4) traced in code and ADRs; counterfactual spikes at 3 and 8 colonists; options A/B/C with data; ADR determination; metrics.
**Changed Files:** none in the repo (draft in project files).
**Risks:** F1 crash blocks implementation; §6.6 re-pins touch #170's evidence test.
**Follow-up Tasks:** ChatGPT design review of v0.2.0 → Human approval → F1 issue and fix → C1 implementation → ADR-26 draft and acceptance → C2 implementation.
**Exact Next Step:** ChatGPT (Reviewer) reviews this document v0.2.0. Push/PR/issue changes only on the Human's ask.

## Changelog

**v0.2.0** — Recorded the Human's choice of Option C (C1 then C2) in Status, §4, §5, §11 and §12. Filled the 8-colonist 12-day results in §3. No design content changed from 0.1.0.

**v0.1.0** — initial draft for #176.
