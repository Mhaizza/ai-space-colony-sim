# Design — Confrontation Runaway Fix (#176)

**Version:** 0.2.7 (status only: C1 and C2 are on `main` at `74965bf`; see Changelog)
**Phase:** Phase 3 — Stage 3 prerequisite (it blocked #177's multi-day measurements until C1 merged; #177 has since merged and closed)
**Status:** Option C chosen by Human (2026-12-19, #176 thread), to ship as C1 then C2. ChatGPT design review round 1 (PR #178 at `a1136be`) returned Revisions Required (P1 ×2, P2 ×1; Option C kept); v0.2.1 addressed them. Round 2 (at `afa1ef7`) closed those and found one new P1 (refractory and cool-off counted from different ticks); v0.2.2 addressed it. Round 3 (at `64cc672`) closed that in §6.3 and found a stale §9 instruction (P1) and an under-specified test (f) / M4b (P2); v0.2.3 addressed them. Human merged v0.2.3 as PR #178 (`6e22143`, 2026-12-20). v0.2.4 corrects one §6.6 claim flagged by Codex on that PR; v0.2.5 closes the ChatGPT review of that correction (PR #191). F1 is fixed on `main` (#184, 2026-12-20). C1 implementation (§9) starts only after both (F1, its other prerequisite, is fixed: #184); C2 also waits for ADR-26 Accepted. (The two previous sentences are the plan's history; both conditions were met, see below.) No `prototype/src` change is made by this document. **Implementation status (v0.2.7, `main` at `74965bf`):** C1 merged as PR #194 (`ed5ec5b`, 2026-12-24), Gate C1 met, #170's evidence re-pinned to seed 31 (that is C1's historical evidence; #201 later moved it to seed 26, the current evidence, which passes under C2). ADR-26 Accepted, structure only, merged as PR #200 (`0925acd`, 2026-12-25). Gate C2 re-measured on `0925acd` and met. C2 merged as PR #202 (`74965bf`, 2026-12-25), CI on `main` green. Both PRs say Refs #176. #176 stays open until the Human closes it.
**Author:** Claude (Planner)
**Tracks:** GitHub issue #176 (found by the Stage 3 spike; #177 waited on it until C1 merged)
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

Scratch copy of `main` with three toggles (`spike/experiments.ts`): per-pair refractory window **W**, atrophy grace **G** since `lastInteractionTick` plus an atrophy floor **F**, and a cool-off drift **r** toward −40 that starts **Q** ticks after the pair's last Confrontation (v0.1.0 exploration; §3.1 reruns with the v0.2.1 rules and values). Day = 1,440 ticks.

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

### 3.1 v0.2.1 rerun — C1 and C2 at the same W (review P2)

The tables above mix two changes (B used W = 1 day, C used W = 2 days plus cool-off). This rerun separates them: both arms use the v0.2.1 values (G = 1 day, F = −40, **W = 3 days**), and C2 adds the cool-off with the v0.2.1 trigger (Q = 0.5 day after the pair's last interaction, r = 0.02/tick, cap −40; §6.3). Raw outputs: `spike/out/r1-*`.

**3 colonists, 14 days, seeds 1, 3, 17:**

| Arm | Confrontations in 14 days (per seed) | Conf/col/day, days 3–14 | Lowest affinity on day 14 |
|---|---|---|---|
| C1 | 2, 3, 2 | 0.06–0.08 | −66, −82, −68 (still falling) |
| C2 | 2, 3, 3 | 0.06–0.08 | −42, −42, −53 (held near Tense) |

**8 colonists, 12 days, seeds 1–2:**

| Arm | Conf/col/day, mean days 3–12 | Conf/col/day, days 10–12 | Worst single day | Hostile+ pairs, day 12 | Lowest affinity, day 12 | Trend |
|---|---|---|---|---|---|---|
| C1 | 0.25–0.34 | 0.50–0.54 | 0.88 | 13–14/28 | −78 | rising every day; no pair recovers |
| C2 | 0.13–0.26 | 0.17–0.33 | 0.63 | 1–3/28 | −53 | flat; pairs return to −40 between episodes |

Reading (this corrects v0.2.0's claim that C1 "already stops the runaway for Stage 3"):
- **C1 removes the runaway** — from 300+ to under 1 Confrontation per colonist per day on every day, none before day 6 — and at 3 colonists it already sits at 0.06–0.08.
- **C1 alone does not hold at 8 colonists.** Declines keep tipping Tense pairs into Hostile, nothing brings them back, so the Hostile count and the rate both climb every day (0.5 per colonist per day by days 10–12, lowest affinity still falling). The punctuation target (M1) is a C2 result, not a C1 result.
- **C2 keeps it flat:** 1–3 Hostile pairs, pairs back at −40 between episodes. Seed 2 at 0.26 is just over the proposed 0.25; that is a calibration question for C2 (F2), not a reason to change the structure.

This is why §8 lets #177's measurement harness start after C1 on a "no runaway" gate, and puts the punctuation and recovery criteria on C2.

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

- **Change 3 (RC4):** a pair whose last Confrontation is at least **Q** ticks ago, and that is below −40 in a direction, drifts back up toward −40 at **r** per tick in that direction, until it reaches −40 (Tense). It never drifts above −40: a cooled pair is still Tense, and real repair above that still needs the positive interactions ADR-18 D6 names (which become reachable again once both directions are above −40). Cooling and the refractory window W are counted from the same tick after a Confrontation, and W ≥ Q + 60 / r plus a margin, so a pair has cooled back to −40 before it is eligible again unless repeated decline friction slows it; that limit is stated and tested (§6.3).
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

**Chosen by Human 2026-12-19: Option C.** The recommendation was Option C, shipped as C1 (atrophy alignment + refractory, no ADR) then C2 (cool-off, ADR-26).** C1 removes the runaway; C2 is what holds the rate at punctuation level at 8 colonists (§3.1).

Provisional starting values (calibration, not architecture): G = 1 day (1,440 ticks), F = −40, **W = 3 days (4,320)**, Q = 0.5 day (720), r = 0.02/tick. v0.2.1 raises W from 2 days: from the lowest score (−100) a pair needs Q + (−40 − (−100)) / r = 720 + 3,000 = 3,720 ticks to cool back to −40, so W must be at least that (§6.3, review P1-1). The extra 600 ticks over 3,720 are the decline margin added in v0.2.2: they absorb up to 24 declines on the cooling pair (§6.3). The §3.1 rerun uses these values.

## 6. Design details

### 6.1 Atrophy (C1, RC1)

- `applyAtrophy` eligibility gains: `clock.tick − lastInteractionTick ≥ atrophyGraceTicks`. The current exemption for pairs inside an active social task stays.
- Floor: atrophy never moves a direction below `atrophyFloorAffinity` (−40). A direction already below the floor is left unchanged by atrophy (atrophy never moves it up either).
- `applyAtrophy` needs the current tick (it now only receives `elapsedDuration`); signature change inside M10, ADR-20 D7's interface sketch shows `applyAtrophy(store, elapsedDuration)` — adding the tick is an interface detail, not a shape change. Flagged for review.
- Tuning moves from the module-local `RELATIONSHIP_TUNING` into `config/tuning.ts` (the existing "ponytail" note in `relationships.ts` already asks for this when the file is touched).

### 6.2 Refractory window (C1, RC3) — derived, not persisted

- Rule: a pair is not conjunction-eligible while `clock.tick − lastConfrontationTick(pair) < confrontationRefractoryTicks` (W). Ineligible pairs consume zero `confrontationTrigger` draws (protocol D4 draw discipline kept).
- `lastConfrontationTick(pair)` = the newest entry in the pair's persisted bounded history (ADR-20 D6) whose `changeSource` is `"directConflict"`. A Confrontation's delta (|−12|) is above the history significance threshold (`significantChangeThreshold` = 5), so it always enters history.
- **M2 is a hard invariant: the same pair never fires twice within W.** It holds because the `directConflict` entry cannot be evicted inside W: eviction needs 12 later significant entries on the same pair, a pair cannot have another `directConflict` inside W (that is the rule itself), and no other source can write a significant entry today — every other per-application delta is below 5 (decline −0.5; conversation +0.05, shared downtime +0.03, shared meal +0.03, comfort +0.04 per tick; atrophy and cool-off never write history).
- **Guard test (required in C1):** a constants test asserts that every non-`directConflict` per-application affinity delta in tuning is below `significantChangeThreshold`. If a future change breaks it, the guard fails and the Human chooses between a persisted `lastConflictTick` (F4: ADR-20 shape amendment, save v9) or a looser M2. The invariant is never silently weakened.
- Detection reads history from the same fixed relationship store it already reads for D1a, so no observability or phase change.

### 6.3 Cool-off drift (C2, RC4)

- Phase: Phase 3, inside M10's existing continuous-state step, in canonical pair order, after atrophy (same ordering ADR-20 already fixes for atrophy).
- **Anchor (v0.2.2, review round 2 P1):** `coolOffAnchor(pair)` = the tick of the newest entry in the pair's persisted history (any change source); if the history is empty, `lastInteractionTick`. Under the §6.2 guard (only `directConflict` writes history), within W of a Confrontation the newest history entry *is* that Confrontation, so **the refractory window and cooling count from the same tick T**. v0.2.1 used `lastInteractionTick`, which later declines can move; that left W and cooling on different clocks.
- **What can still touch a cooling pair:** offers to a Hostile partner are still created and are declined at the response step (`relationshipGate`, `responderNotInterruptible`, `acceptanceDraw`), each applying decline friction (−0.5 both directions, ADR-18 D6 decline row) and moving `lastInteractionTick`. v0.2.1 wrongly said only the tipping decline could happen. Declines do not enter history (below the significance threshold), so they no longer move the anchor; they only push affinity down by 0.5 each, which costs 25 ticks of cooling (0.5 / r). Measured (C2 toggles, 3 colonists, seeds 1 and 3, 14 days): 0–1 `relationshipGate` declines per day colony-wide, 0–12 declines of any reason per day colony-wide (`spike/declines.ts`).
- **Trigger:** any materialized pair with a direction below −40 whose `clock.tick − coolOffAnchor ≥ coolOffDelayTicks` (Q). Covers both routes into Hostility: Confrontation-made (anchor = the Confrontation) and decline-made with no Confrontation (anchor = the last significant entry, or `lastInteractionTick` if there is none).
- Rule: each direction below −40 moves up by `coolOffPerTick × elapsed` (r), capped at −40. It never moves a direction above −40 and never touches a direction already at or above −40.
- **Guarantee, stated narrowly:** a pair that confronted at T, and then receives k declines while cooling, reaches ≥ −40 in both directions by T + Q + (60 + 0.5k) / r. With v0.2.2 values (Q = 720, r = 0.02, W = 4,320) that is ≤ T + W for k ≤ 24. Beyond 24 declines on that one pair inside W the pair can still be Hostile when W ends and may confront again — accepted, not hidden: it is measured (M4b-1) and tested (f). The bound is a guarantee, not a failure threshold: more than 24 declines can still recover in time when the pair starts above −100 (test f′).
- **Ordering constraint (constants test):** `W ≥ Q + 60 / r + declineMargin`, with `declineMargin = 600` ticks (24 declines) in v0.2.2.
- Consequence: emitted as an M10 fact-only consequence (new kind `"coolOff"`, alongside `"atrophy"`). Per-tick deltas are tiny, so it never enters history by itself.
- **No memory from cool-off (review round 2):** cool-off is time passing, not an interaction, so it must never form a relational memory (a positive memory of a former aggressor would be wrong, and #170 only counts interaction-formed memories). Rule: in the relational-formation phase a `"coolOff"` consequence moves the owner's per-partner baseline by its own delta and is never passed to `considerRelationalFormation`. Atrophy keeps today's behavior (it can form memories; #170 already rates those as partial evidence). ADR-26 states this.
- **Tests (C2):**
  - (a) Confrontation-made Fractured pair at −100 → reaches −40 by T + Q + 3,000 and is not eligible before T + W.
  - (b) Decline-made Hostile pair with **empty history** → cools from `lastInteractionTick`; a decline on it restarts Q (its anchor is `lastInteractionTick`, which declines move — documented, no W is involved for a pair that never confronted).
  - (c) Pair **with an existing `directConflict` history entry** at T: a decline during cooling does not move the anchor (still T) and delays its arrival at −40 by exactly 25 ticks. Fixture keeps every value strictly between −100 and −40 so neither the floor clamp nor the −40 cap hides the delay.
  - (d) A direction at or above −40 is never moved.
  - (e) The ordering constraint above.
  - (f) **Continuous failure, deterministic and non-clamped.** Pair at −88/−88, Confrontation at T → −100/−100 (exactly the floor, no clamping beyond it). Declines at T + Q + 100·i for i = 1…30 (30 declines, both directions −0.5). Affinity is then −100 + 0.02·(t − T − Q) − 0.5·n(t), which only rises (+1.5 net per 100 ticks), so no value is ever clamped and the pair never touches −40. At T + W it is −100 + 72 − 15 = **−43** in both directions: still Hostile, and the refractory has ended, so detection evaluates it normally (eligible if the module and stress conjuncts hold). Test asserts: no tick in (T, T + W] has either direction ≥ −40, and the pair is eligible at T + W.
  - (f′) **More than 24 declines does not mean failure.** Same schedule (30 declines) but the pair starts at −78/−78 → −90 at T. It reaches −40 at T + Q + (50 + 15) / 0.02 = T + 3,970 ≤ T + W. Test asserts recovery by T + W. This pins that "≤ 24" is the guarantee bound from −100, not a failure threshold.
  - (g) A full cool-off from −100 to −40 forms no relational memory for either side, and a real interaction after it still forms one from the shifted baseline.

### 6.4 ADR determination

| Part | ADR needed? | Why |
|---|---|---|
| Atrophy grace + floor (6.1) | No | Aligns code with ADR-18 ("pairs that never interact") and ADR-12 ("Low"); ADR-20 D4 leaves atrophy duration to tuning. |
| Refractory window (6.2) | No | Revises protocol D4's "no cooldown" sentence (design v0.3.0, Human approval). No new persisted state, no new event, no union widening. |
| Cool-off drift (6.3) | **Yes — ADR-26** | A new upward affinity movement not in ADR-12's source table; ADR-18's Revisit Trigger requires a new ADR for a new affinity source. ADR-26 amends ADR-18 D6 (adds cool-off as the one non-interaction repair path, capped at −40, anchored as in §6.3), ADR-20 D7 (M10 owns it, Phase 3, canonical order), and states that cool-off never forms a relational memory (ADR-16 formation reads interactions and existing background sources; cool-off only moves the baseline). If it is modelled as a new `RelationshipChangeSource` member it also widens ADR-20's closed union; the draft keeps it as a consequence kind instead, so the persisted union stays unchanged. |

### 6.5 Determinism, save and replay

- **Determinism:** all three rules are pure functions of persisted state (`lastInteractionTick`, pair history, clock). Same seed → identical run; canonical pair order unchanged; input-order independence holds.
- **PRNG stream:** refractory pairs stop drawing, so the draw sequence differs from today's `main` after the first Confrontation. Any test that pins a seed-specific trace past that point needs a new pin.
- **Save format:** stays v9 (ADR-27; this line said v8 before ADR-27 and was corrected when ADR-26 was accepted); no new field, no new event kind, no closed-union widening (if 6.3 uses a consequence kind). ADR-25 is unchanged.
- **Replay:** same-build replay only (the rule already used for #170). A v9 save made before the change loads fine but replays under the new rules, so it is not expected to match its old trace.

### 6.6 Tests that will change (known today)

**Atrophy-based tests (C1 changes when atrophy starts):**
- `decision/decide.test.ts` #170 real-tick pin "a relational memory formed by real ticks flips which candidate a later decision selects" (`atrophyStateThatFormsRelationalMemory`, 800 ticks).
- `replay/replay.test.ts` "replay stays deterministic once cumulative atrophy actually forms a Relational memory".
- `simulation/tick.test.ts` "a real run path forms a Relational memory once cumulative atrophy drift becomes significant", and the atrophy-exclusion tests.
- `colonist/relationships.test.ts` atrophy eligibility tests.

These need new fixtures that start past the grace window G; they are mechanism tests, not #170's acceptance evidence.

**#170's acceptance evidence (review P1-2):** `main.test.ts` "#170 — an interaction-formed relational memory changes a later choice in a real run" (default roster, seed 2) relies on c3 forming a negative memory about c1 at tick 2,827 from Confrontations at 2,825 and 2,827 — the same pair twice within 2 ticks. C1's refractory window forbids that, and one Confrontation alone (|−12|) is below `relationshipChangeSignificance` (15), so the test cannot be re-pinned by moving ticks; it needs a replacement scenario. **A Confrontation-only memory is still possible under C1** (corrected in v0.2.4; v0.2.3 wrongly said it was not): the per-partner baseline in `simulation/tick.ts`'s relational-formation phase resets only when a memory forms and does not expire when W ends, and atrophy does not move a direction already below the −40 floor. So two Confrontations on the same pair at least W apart **can** add up to |−24| = 24 ≥ 15 and form a memory — when both apply the full −12 (neither is clamped at −100), both are measured from the same baseline, and nothing in between offsets the movement or resets the baseline (another memory forming for that partner, or positive interactions). Under C2 the cool-off between them shifts the baseline instead of counting (§6.3), so the interaction deltas still add up the same way.

Requirements for the replacement (the same bar #170 was closed on, `design/relational-memory-influence.md` §7 F2 / §8):
1. The memory forms inside `run()` from a real interaction: the formation tick carries an interaction on that pair, and the interaction deltas inside the formation window reach the significance threshold on their own (no atrophy or cool-off share).
2. Counterfactual: removing exactly that one memory, one tick before the later decision, flips that decision; every other decision-log row is identical.
3. Save/load: save after formation and before the decision, load, continue — byte-identical to the uninterrupted run.
4. Nothing hand-authored: default roster, default tuning, seed found by search.

Search order, done inside C1 before it can merge:
- (a) A **positive** interaction-formed memory (Conversation / Shared Downtime / Comfort / Shared Meal) that flips a later choice toward the remembered colonist ("the remembered supporter is sought", ADR-18 D9). Feasibility seen in the spike (`spike/memsearch.ts`, C1 toggles, default roster, seeds 1–8, 5 days): seed 3 forms a positive relational memory c1→c2 at tick 2,128; the flip is not yet checked.
- (b) A **negative** Confrontation-formed memory, including the cumulative route: two or more Confrontations on the same pair, at least W apart, which can reach |−24| = 24 ≥ 15 under the conditions above (full −12 each, same baseline, no offset or reset in between), optionally with declines in the same window adding to it. This is the closest match to the current #170 test ("formed by Confrontations alone"), and needs runs long enough for a second Confrontation after W (the first ones appear around day 5–6, so at least 10 days).
- (c) If seeds 1–50 give neither: stop and bring it to the Human (options: raise `directConflictAffinityDelta` to ≥ 15, which is calibration; or re-scope). C1 does not merge with #170's evidence weakened or hand-authored.

Search (a) and (b) together and take the first scenario that meets all four requirements. The 5-day spike only saw atrophy-formed negative memories (pairs exactly 751 ticks apart, which #170 already ruled partial evidence), but 5 days is too short for a second Confrontation after W = 3 days, so it says nothing about route (b).

**Other tests to check, expected unaffected:** `main.test.ts` "one continuous fixed-seed run exercises … Confrontation" starts from a hand-authored Hostile pair with no Confrontation history, so its first Confrontation is still allowed; it stays in the C1 test run as a regression check.

## 7. Findings and open questions

- **F1 — Pre-existing crash exposed by fewer conflicts (separate bug; fixed on `main` by #184 / issue #183, 2026-12-20).** With a 1-day refractory window, seed 2 at 3 colonists throws `Invalid SimulationState: suspendedGoal and suspendedExecution must both be null or both be present` at tick 9,604. State before the crash: colonist-1 holds the same goal key (`voluntary:social:sharedDowntime:colonist-3`) as both current and suspended goal; colonist-2's suspended goal is backed by offer 82, which expires at 9,604; `abandonInitiatorGoal` clears only the current slot when the keys match (`else if`), so the suspended copy loses its offer and fails validation. Not reproduced on `main` for seeds 1–8 and 17 over 7 days (there, permanent conflict keeps colonists out of offers). Any option above made this reachable, so it got its own issue and fix before C1 (#183, fixed by #184). Repro script: `spike/crash.ts`.
- **F2 — Values for G, F, W, Q, r** are provisional calibration (§5). The Human may prefer a different F (e.g. −10, which in spikes produced no conflict at all in 7 days at 3 colonists — too quiet).
- **F3 — Stress saturation (RC2)** should get its own Stage 3 issue (Purpose has no serving task; Social reaches 0). Out of #176's scope.
- **F4 — Persisted `lastConflictTick` instead of history-derived.** Cleaner semantics, costs an ADR-20 shape amendment and save v9. Needed only if the §6.2 guard test ever fails.
- **F5 — Avoidance behavior** (ADR-18 "Avoidance") stays unimplemented; candidate for Stage 3 texture.
- **F6 — Offers are still created toward Hostile/Fractured partners** and declined at the response gate with friction (§6.3). This is current ADR-18 D4/D6 behavior, not changed here. It slows cooling and keeps pushing Hostile pairs down; if M4b-1 shows it matters, the follow-up is to drop such candidates at creation (an ADR-18 "Avoidance" weight), not to change the cool-off.

## 8. Acceptance criteria and metrics

Measured with the Stage 3 Slice 1 harness (#177) or the spike scripts, seeds 1, 2, 3, 17; 3 and 8 colonists; 14 days. Thresholds are proposals for the Human to confirm. v0.2.1 splits them by gate (review P2).

**Gate C1 — "no runaway"; lets #177's measurement harness start:**

| # | Metric | Target |
|---|---|---|
| M1a | Confrontations per colonist on any single day, days 1–14 | ≤ 1 (§3.1: C1 worst day 0.88 at 8 colonists, day 12, still rising — see risk below) |
| M2 | Same pair firing twice within W ticks | never — hard invariant (§6.2), unit test plus the guard test |
| M3 | A pair entering Hostile with no negative event (decline or Confrontation) since it was last above −40 | never (atrophy alone cannot make Hostility) |
| M6 | Conflict still happens | ≥ 1 Confrontation across the 4 seeds at 8 colonists within 14 days |
| M7 | Determinism | same seed bit-identical, replay passes, input-order independent |
| M8 | Regression | full `npm --prefix prototype test` green after the §6.6 re-pins, with #170's replacement evidence meeting all four requirements |
| M9 | F1 | the exposed crash is fixed first, and seed 2 at 3 colonists runs 14 days under C1 without it |

Risk on Gate C1: the C1 rate rises every day at 8 colonists (§3.1), so M1a may fail on days 13–14. If it does, #177 waits for C2. Conflict-rate numbers that #177 measures before C2 are labelled "pre-cool-off" and are not used for calibration.

**Gate C2 — punctuation and recovery; after ADR-26 Accepted:**

| # | Metric | Target |
|---|---|---|
| M1 | Confrontations per colonist per day, mean over days 3–14 | ≤ 0.25 (§3.1: C2 measured 0.13–0.26 over days 3–12; tune W/Q/r within C2 if needed) |
| M4 | A pair below −40 with no new history entry for Q + 60 / r ticks and no declines (both routes) | at ≥ −40 in both directions (unit tests §6.3 a–c) |
| M4b-1 | Confrontations on a pair that has stayed below −40 in at least one direction continuously since its previous Confrontation (continuous failure to recover, the §6.3 (f) case) | reported with the pair's decline count since that Confrontation; expected 0 in the harness seeds |
| M4b-2 | Confrontations on a pair that got back to ≥ −40 in both directions after its previous Confrontation and later became Hostile again (a new episode) | reported; normal behavior, counted in M1, not a failure |
| M4c | Relational memories formed on a tick where the only consequence for that pair is `"coolOff"` | never (test §6.3 g) |
| M5 | Pairs at −100 on day 14 | 0 (C1 reports the count only) |
| M1a, M2, M3, M6–M9 | as above | still met with the cool-off on |

## 9. Implementation scope after approval

- **PR C1 (no ADR):** `colonist/relationships.ts` (atrophy grace + floor, tuning moved to `config/tuning.ts`), `simulation/conflictDetection.ts` (refractory eligibility from history), `simulation/tick.ts` (pass tick into atrophy), protocol design v0.3.0 (D4 sentence), the §6.2 guard test, tests per §6.6 including #170's replacement evidence, metrics per Gate C1. Requires F1 fixed first.
- **PR C2 (after ADR-26 Accepted):**
  - M10 cool-off step in Phase 3 after atrophy, canonical pair order, keyed to `coolOffAnchor(pair)` exactly as §6.3 defines it: the tick of the newest pair-history entry (any change source), or `lastInteractionTick` when the history is empty. Not `lastInteractionTick` alone.
  - New fact-only consequence kind `"coolOff"`.
  - Relational-formation phase in `simulation/tick.ts`: a `"coolOff"` consequence shifts the owner's per-partner baseline by its own delta and is never passed to `considerRelationalFormation`.
  - Constants test `W ≥ Q + 60 / r + declineMargin` (declineMargin = 600).
  - Tests §6.3 (a)–(g), including (f′).
  - Metrics per Gate C2 (M1, M4, M4b-1, M4b-2, M4c, M5).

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
| Cool-off keyed to `lastInteractionTick`, W ≥ Q + 60 / r (v0.2.1) | Covers decline-made Hostility; a pair has cooled before it is eligible again | Keying to `directConflict` history (v0.2.0: misses decline-made pairs; W < recovery time) |
| §9 C2 scope restated from §6.3; test (f) given a fixed non-clamped schedule; M4b split into continuous failure vs new episode (v0.2.3) | Round 3: §9 still said `lastInteractionTick`; "> 24 declines" is not the same as failed recovery | Leave §9 pointing at §6.3 only |
| Cool-off anchored on the newest history entry; guarantee narrowed by decline count; cool-off forms no memory (v0.2.2) | Same tick as W after a Confrontation; declines cannot move it; no positive memory of an aggressor from time alone | Keep `lastInteractionTick` and narrow only the wording (v0.2.1 anchor drifts with declines); extend W on every interaction (needs persisted chain state) |
| Gate #177 on C1 "no runaway", punctuation on C2 (v0.2.1) | §3.1: C1 alone rises at 8 colonists | Gating #177 on M1 after C1 (data does not support it) |
| Keep stress saturation out of scope | Separate Stage 3 calibration question | Folding need recalibration into #176 |

## 12. Kanban Update

**Card:** #176 Confrontation runaway (design first)
**Status:** Implementation complete on `main` at `74965bf`. #176 stays open until the Human closes it. (Earlier status, kept for history: design v0.2.3 merged as PR #178, `6e22143`; v0.2.6 merged as PR #191, `600eb20`.)
**Completed:** Root cause (RC1–RC4); spikes at 3 and 8 colonists; options A/B/C; Human chose C; ChatGPT design review rounds 1–3 closed; plan merged; F1 fixed (#184). C1 merged (PR #194, `ed5ec5b`): Gate C1 met, #170 evidence replaced (§6.6 route (b), seed 31; historical C1 evidence, now seed 26 since #201, which passes under C2). ADR-26 Accepted, structure only (PR #200, `0925acd`). Gate C2 re-measured on `0925acd` (baseline and cool-off on the same `main`, seeds 1, 2, 3, 17, 3 and 8 colonists, 14 days): every target met. C2 merged (PR #202, `74965bf`), with no tuning change beyond ADR-26's values, the strict double comparison and save v9.
**Changed Files (v0.2.7):** `design/confrontation-runaway-fix.md` only (status lines and changelog).
**Risks:** C1 must re-pin #170's evidence test with a real-run replacement (§6.6); C1 alone drifts up at 8 colonists (§3.1). Both were handled: #194 re-pinned #170 (seed 31 at the time; seed 26 since #201), and C2 holds the 8-colonist rate at 0.146–0.188 Confrontations per colonist per day over days 3–14. Known limits after C2: 2 of 68 cool-off episodes at 8 colonists had not recovered when the 14-day runs ended (their Confrontations came 13 and 16 ticks before the end); the input-order check at 3 colonists has one real permutation (reversed), since a rotation by 3 is the identity there; F3, F5 and F6 (§7) stay open and out of #176's scope.
**Gate kept:** C1 does not merge until #170's replacement evidence comes from a real run: an interaction forms the memory inside `run()`, removing only that memory flips the later choice, and save/load before the decision matches the uninterrupted run (§6.6 requirements 1–4). C2 waits for ADR-26 Accepted. (These gates are kept as written; both were met: the C1 gate in #194, the C2 gate in #202 after ADR-26 Accepted in #200.)
**Follow-up Tasks:** Merge #191 → C1 implementation (with the §6.6 replacement search) → Gate C1 metrics → ADR-26 draft and acceptance → C2 implementation. All done. Possible separate issues, only on the Human's ask: a uniform 1e-9 tolerance at the memory threshold (ADR-26 Option I, Human Decision 9), and F3, F5, F6 (§7).
**Exact Next Step:** Reviewer checks v0.2.7; then, on the Human's approval, push it, open a PR, run CI and merge it; only after that the Human decides whether to post the closeout comment and close #176. Push/PR/merge/issue changes only on the Human's ask.

## Changelog

**v0.2.7** — status only, no change to rules, thresholds, tuning or any ADR: the header Phase, Tracks and Status and §12 Kanban record that C1 (PR #194, `ed5ec5b`), ADR-26 Accepted (PR #200, `0925acd`) and C2 (PR #202, `74965bf`) are on `main`, that Gate C1 and Gate C2 were met, which #170 evidence belongs to which step (seed 31 for C1, seed 26 now), and the known limits after C2. Earlier status text is kept and marked as history where it still reads as pending.

**v0.2.6** — non-blocking note from the review of PR #191 at `1f92c8c` (Approved): the end of the §7 F1 entry now says in the past tense that F1 got its own issue and fix (#183, #184).

**v0.2.5** — closes the ChatGPT review of PR #191 (at `90f7730`, Revisions Required, P2 ×2):
- §6.6 route (b): written as |−24| = 24 ≥ 15, and as "can" form a memory, with its conditions (full −12 each, same baseline, no offset or reset in between).
- §12 Kanban, header Status and F1 entry: record that #178 merged the plan and #184 fixed F1; Exact Next Step points at v0.2.5; the C1 gate on real-run #170 evidence is kept.

**v0.2.4** — post-merge correction (Codex review comment on PR #178, P2, at `64cc672`): §6.6 no longer claims a Confrontation-only memory is impossible under C1. The relational baseline persists across W and atrophy stops at −40, so two spaced Confrontations (−24) can form one; this cumulative route is added to the replacement search as (b). No change to rules, values, gates or the C1 → C2 order.

**v0.2.3** — closes ChatGPT design review round 3 (PR #178 at `64cc672`, Revisions Required, P1 ×1, P2 ×1):
- P1 (§9 stale): the C2 bullet now uses `coolOffAnchor(pair)` as §6.3 defines it, lists tests (a)–(g) and the relational baseline-shift requirement.
- P2 (test f, M4b): (f) has a fixed, deterministic, non-clamped schedule (−100 at T, 30 declines every 100 ticks from T + Q, −43 at T + W); new (f′) shows 30 declines from −90 still recovers; M4b split into M4b-1 (continuous failure) and M4b-2 (new episode after recovery).
- Clarification: (c) applies to a pair with an existing `directConflict` history entry; (b) states that an empty-history pair's anchor does move with declines.
- Unchanged: §6.3 anchor, 600-tick margin, ≤ 24 guarantee, no-memory rule, Option C, G/F/W/Q/r, C1 → C2, F1 prerequisite, ADR-26 gate, save v8.

**v0.2.2** — closes ChatGPT design review round 2 (PR #178 at `afa1ef7`, Revisions Required, one new P1):
- P1 (W and cooling counted from different ticks): cool-off now anchors on the newest pair-history entry, which within W of a Confrontation is that Confrontation (the §6.2 guard keeps it so); declines no longer move the anchor. Corrected v0.2.1's claim that only the tipping decline can reach a Hostile pair. Guarantee narrowed to "≤ 24 declines during cooling", W constraint gains a 600-tick decline margin, tests (c) and (f) added, M4 split into M4/M4b.
- ADR-26 scope: cool-off never forms a relational memory (baseline shift, test g, M4c).
- New finding F6 (offers toward Hostile partners), out of scope.
- Unchanged: values G, F, W, Q, r; Option C; C1 → C2 order; F1 before C1; ADR-26 before C2.

**v0.2.1** — closes ChatGPT design review round 1 (PR #178 at `a1136be`, Revisions Required):
- P1-1 (cool-off timing and coverage): W raised to 3 days so W ≥ Q + 60 / r (3,720); the cool-off trigger moves from "a `directConflict` in history" to "Q since `lastInteractionTick`" so decline-made Hostile pairs also recover; guarantee and tests a–e stated in §6.3; M4 rewritten to match.
- P1-2 (#170 evidence): §6.6 now names `main.test.ts`'s #170 acceptance test, explains why C1 makes a Confrontation-only memory impossible with current tuning, and sets the replacement requirements, search order and stop condition; C1 cannot merge without it.
- P2 (C1 vs C2, M2): new §3.1 rerun with both arms at W = 3 days — it shows C1 alone does not hold the rate at 8 colonists, correcting v0.2.0; §8 split into Gate C1 ("no runaway", M1a, lets #177's harness start) and Gate C2 (M1 punctuation, M4, M5); M2 made a hard invariant with a guard test (§6.2).
- Unchanged: Option C, C1 → C2 order, F1 fixed before C1, ADR-26 Accepted before C2.

**v0.2.0** — Recorded the Human's choice of Option C (C1 then C2) in Status, §4, §5, §11 and §12. Filled the 8-colonist 12-day results in §3. No design content changed from 0.1.0.

**v0.1.0** — initial draft for #176.
