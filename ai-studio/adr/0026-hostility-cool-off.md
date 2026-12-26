# ADR-26 - Hostility Cool-off: a Time-based Return to Tense

**Status:** Accepted (2026-12-25, structure only). ChatGPT structure review round 4 Approved the structure at `316ff5b` (P1 0, P2 0); the Human accepted it on 2026-12-25 (Human Decision 10, issue #176). **Gate C2 passed** on the re-measure after #193 merged: `main` `0925acd`, baseline and C2 side by side, 3 and 8 colonists, seeds 1, 2, 3, 17, 14 days; 8-colonist M1 0.146–0.188 against ≤ 0.25, every other Gate C2 metric met, #170's evidence (seed 26) holds; values unchanged (Q = 720, r = 0.02, W = 4,320, cap −40, strict double comparison). C2 merged as PR #202 (`74965bf`, 2026-12-25); #176 closed as completed on 2026-12-25. The pre-#193 spike's M1 miss on seed 17 (0.260) and the "Gate C2 status" ruling below are kept as history.
**Date:** 2026-12-24 (Accepted 2026-12-25)
**Phase:** Phase 3 - Stage 3 prerequisite (#176 Option C, part C2)
**Deciders:** Project owner, Technical Architect
**Tracks:** GitHub issue #176 (C2). Design: `design/confrontation-runaway-fix.md` v0.2.6 (merged #178 / #191), §6.3, §6.4, §8 Gate C2, §9 PR C2. C1 merged as PR #194 (`ed5ec5b`).
**Amends:** **ADR-18 (Accepted) - D6 only**, for the sentence that relationship repair happens only through later positive interactions; and **ADR-20 (Accepted) - D7 and the Update-Order Integration's Phase 3 line only**, to give M10 a third write path. Every other decision, invariant and phase rule of ADR-18 and ADR-20 continues to govern unchanged.
**Governed by:** ADR-12 (Relationship System - affinity range, named-state bands, change-source table; in `design/architecture-decision-set.md`), ADR-16 (Colonist Memory - significance-based formation; same file), ADR-18 D6/D9 and its Revisit Trigger ("a new affinity source → a new ADR against this one"), ADR-20 D4/D6/D7/D8, ADR-22 (Accepted - `relationshipAffinityBaselines` lives on `ColonistRuntime` and round-trips bit-identically), ADR-25 / ADR-27 (Accepted - save format v9, unchanged by this ADR), `design/confrontation-conflict-protocol.md` v0.3.0 D4 (refractory window W), `design/relational-memory-influence.md` v0.2.2 (#170 evidence bar), `design/engineering-specification.md` v0.4.0 §8 (determinism) and §10 ("conflict as punctuation" is a binding calibration target)

**This ADR does not contain:** any persisted change. No new field on any record, no new `RelationshipChangeSource` member, no new `TickEvent` kind, no new `StressChannelId`, no save-version bump (v9 stays). It also does not change any tuning value already on `main` (G, F, W, `directConflictAffinityDelta`, p, stress thresholds), and it does not decide the C2 values Q and r beyond recording the provisional starting values the Human-approved plan already names (§5 of the plan). It decides only that one new upward affinity movement exists, what bounds it, which module owns it, where it runs, and how it relates to memory formation.

**Numbering:** 0026 was reserved for this ADR by `design/confrontation-runaway-fix.md` (#178) and kept free by ADR-27 ("Numbering" note). No other branch claims it.

---

## Context

### What C1 fixed and what it left

C1 (#194) aligned atrophy with ADR-18 ("extended avoidance", grace G = 1 day, floor F = −40) and added the per-pair refractory window W = 3 days (protocol v0.3.0 D4). That removed the runaway: from 300+ Confrontations per colonist per day at 8 colonists to under 1 on every day.

It did not fix the plan's fourth cause, **RC4: Hostile and Fractured are absorbing states.** Every repair path ADR-18 D6 names is closed to a Hostile pair by construction:

- sought offers need both directions non-hostile (protocol D4 sought gate);
- Shared Meal needs a partner who is non-hostile in both directions (`sharedMealPartnerId`, `simulation/tick.ts`);
- Comfort, Conversation and Shared Downtime are offer-backed, so they need an accepted offer, which the same gates block;
- atrophy only moves affinity down, and after C1 it never touches a direction already below −40.

So once a pair drops below −40 nothing in the simulation can bring it back up. ADR-18 D6's promise that "relationship repair happens only through later positive social interactions" cannot be kept for exactly the pairs that need repair, because those interactions are unreachable for them.

### Measured on `main` after C1 (pre-cool-off; not for calibration)

From the Gate C1 run recorded in PR #194 (spike roster, 14 days, seeds 1, 2, 3, 17; raw results in the project files `issue-176-c1/gate-c1-results.jsonl`):

| | 3 colonists | 8 colonists |
|---|---|---|
| Confrontations in 14 days | 2-3 per seed | 23-38 per seed |
| Confrontations per colonist per day, mean days 3-14 | 0.06-0.08 | 0.24-0.40 |
| Same, days 13-14 | 0-0.33 | 0.50-0.75 |
| Pairs Hostile or worse on day 14 | 1/3 | 12-16/28 |
| Lowest affinity on day 14 | −66.5 to −79.5 | −77.5 to −80.5 |

At 8 colonists the rate rises every day and no pair leaves Hostile. Gate C1's M1a (≤ 1 per colonist on any single day) still holds through day 14, but the trend contradicts the binding target "conflict events must be exceptional punctuation, not daily noise" (ADR-18 "Deferred to engineering", engineering spec §10). The plan's §3.1 predicted this.

### Earlier evidence (plan §3.1, pre-C1 scratch spike)

The plan's §3.1 rerun (scratch copy of pre-C1 `main`, the v0.2.1 anchor `lastInteractionTick`, save v8) measured at 8 colonists over 12 days: C1 0.25-0.34 Confrontations per colonist per day (days 3-12) with 13-14/28 pairs Hostile on day 12; C1 + cool-off 0.13-0.26 with 1-3/28. That supported the structure but was not a measurement of this ADR's rule on today's code. The next section is.

### Spike on `main` `ed5ec5b` (C1 + save v9), 2026-12-24

**Setup.** Two throwaway copies of `main` `ed5ec5b`, outside the repository; nothing committed, nothing under `prototype/src` changed. *Baseline* = `main` plus a read-only hook that exposes each tick's relationship consequences and relational-memory formations. *Cool-off* = baseline plus D1-D4 exactly as written below: `applyCoolOff` after atrophy, the same `excludedPairs`, Q = 720, r = 0.02, cap −40, anchor per D3, and the D4 baseline shift. W = 4,320 and every other value unchanged; no tuning was changed. Roster = the #176 spike roster (colonist-1 without traits, the others cycling driven / resilient / gregarious / wary), 14 days, seeds 1, 2, 3, 17. Scripts and raw results: project files `adr-26-cool-off/spike/` (not committed).

**8 colonists** (per seed 1 / 2 / 3 / 17):

| # | Metric | Target | Baseline (C1 + v9) | Cool-off |
|---|---|---|---|---|
| M1 | Confrontations per colonist per day, mean days 3-14 | ≤ 0.25 | 0.240 / 0.344 / 0.271 / 0.396 | 0.219 / 0.177 / 0.219 / **0.260 (miss)** |
| M1a | Worst single day, per colonist | ≤ 1 | 0.625 / 0.75 / 0.5 / 0.625 | 0.5 / 0.5 / 0.375 / 0.625 |
| - | Days 13-14, per colonist | - | 0.5-0.75 | 0-0.5 |
| - | Hostile-or-worse pairs on day 14 (of 28) | - | 12 / 15 / 12 / 16, rising every day | 1 / 1 / 3 / 4; never more than 4-5 on any day |
| - | Lowest affinity on day 14 | - | −77.5 to −80.5 | −40.5 to −52.5 |
| M2 | Same pair twice within W | never | 0 | 0 |
| M3 | Hostile with no negative event | never | 0 | 0 |
| M4 | Recovery later than Q + (−40 − score)/r + 25 per decline + 1 tick | never | - (no recoveries) | 0 |
| M4b-1 | Confrontation on a pair continuously below −40 since its previous one | expected 0 | 11 / 18 / 14 / 22 | **0** |
| M4b-2 | Confrontation on a pair that had recovered (new episode) | reported | 0 | 3 / 3 / 4 / 7 |
| M4c | Relational memory on a tick whose only consequence for that pair is `"coolOff"` | never | - | 0 (of 130-142 relational memories per run) |
| M5 | Pairs at −100 on day 14 | 0 | 0 | 0 |
| M6 | Conflict still happens | ≥ 1 | 23 / 33 / 26 / 38 | 21 / 17 / 21 / 25 |
| M7 | Save/load, replay | identical | all match | all match |

**3 colonists** (per seed 1 / 2 / 3 / 17): M1 baseline 0.056 / 0.056 / 0.083 / 0.056, cool-off 0.056 / 0.028 / 0.056 / 0.028; Confrontations 2 / 2 / 3 / 2 vs 2 / 1 / 2 / 1; Hostile pairs on day 14 1 / 1 / 1 / 1 vs 1 / 0 / 1 / 0; lowest affinity −66.5 to −79.5 vs −40 to −40.1; M4b-1 1 / 1 / 2 / 1 vs 0; M4b-2 0 vs 1 / 0 / 1 / 0; M2, M3, M4, M4c, M5 as at 8 colonists.

**First recovery and the state when W ends are separate results:**

- *First recovery* (both directions back at ≥ −40 after a Confrontation): every Confrontation that still had at least 1,369 ticks of run left recovered. 8 colonists: 77 of 84; the 7 that did not all started in the last 121 ticks of day 14. 3 colonists: 6 of 6. Recovery came 1,324-1,369 ticks after the Confrontation (median 1,344 = Q + 12.5 / r, because most Confrontations take a pair from −40.5 to −52.5).
- *State at T + W* (episodes whose W ended inside the run): 8 colonists 2 of 53 Hostile, 3 colonists 0 of 6. Neither is a failed recovery: both pairs had recovered at T + 1,344 and a decline tipped them back in the last ticks of W. Seed 1 was at −40.14 at T + W. Seed 17 was at −40.16 and **confronted again at exactly T + W** (−52.16 after). This is the "late decline" case in D6 item 4.

**Food.** At 8 colonists food runs out on day 3.3-3.5 and the first Confrontation comes on day 5-6, so every 8-colonist Confrontation above happened after food ran out (#193 conditions). At 3 colonists food runs out on day 8.8 and the first Confrontation comes on day 5 or 10.

**Determinism, save/load and replay** (all 16 runs, both arms): the day-7 save round-trips byte-identical; loading it and continuing to day 14 gives the same bytes as the uninterrupted run; `verifyReplay` from the initial state returns `match`. Rerunning cool-off seeds 1, 3 and 17 at 8 colonists gave the same final hash. Wall time for 8 colonists × 14 days: cool-off 55-57 s, baseline 51-53 s. Save on day 14: about 147 MB at 8 colonists in both arms (save size is #177's subject, not this ADR's).

**Focused checks** (spike test file; 18 of 18 pass in revision 4, which adds the threshold-precision and no-anchor checks):

- Boundary tick: the first cool-off step happens at exactly T + Q, never at T + Q − 1. From −100 the pair is Tense at T + Q + 3,000: the 3,001st step lands on the cap because 3,000 floating-point steps of 0.02 end a hair below −40. Refractory is still true at T + W − 1 and false at T + W.
- Empty history: the anchor is `lastInteractionTick`; a decline before Q ends restarts Q.
- With a `directConflict` entry: a decline while cooling leaves the anchor at T and delays recovery by exactly 25 ticks.
- A direction at or above −40 is never moved.
- 30 declines from −100: never Tense in (T, T + W]; −43 just before tick T + W's own step and −42.98 after it; eligible at T + W.
- 30 declines from −90: recovers by T + 3,970.
- Late decline at T + W − 1 on a recovered pair: Hostile when W ends, out of refractory at T + W, and it cools again from the next tick with no new Q, because the anchor is still T; Tense at T + W + 24.
- New Confrontation at T + W after that late decline: the anchor moves to T + W, the first cool-off step comes at T + W + Q, and the pair is refractory until T + 2W − 1.
- The cool-off never writes history and never moves `lastInteractionTick`.
- Memory baseline, through real `tick()` calls: on all 3,049 ticks where the pair's only consequence was `"coolOff"`, (affinity − baseline) did not change at all, no relational memory formed, and the pair reached Tense. Saving mid-cooling, loading and continuing gave byte-identical state.

**Full test suite** (`bun test` in both copies): baseline 772 of 772 pass. Cool-off: 767 pass, 0 fail, 1 error. The error is the #170 evidence test in `main.test.ts`, which fails while setting up, so its 5 tests do not run. Nothing else changes.

**Why #170's evidence test breaks, and its replacement.** In the test's run (seed 31, default roster), the c2|c3 pair confronts at 5,666. With cool-off it is back at −40 by tick 7,010 and stays Tense until a decline at 14,329, then confronts once more at 14,339. The test needs two Confrontations after c3's baseline reset at 5,666 (−24 ≥ 15); with cool-off there is only one (−12.5), so no memory forms at 14,404. This is the plan's §6.6 situation again, so the C2 PR must re-pin it under the same four requirements. Re-running the plan's §6.6 search under cool-off (default roster, seeds 1-50, 14 days) found 185 interaction-formed relational memories. Of the 25 negative ones that include a Confrontation, 20 flip a later choice when that one memory is removed and every other decision row of that tick is unchanged. One example meets all four requirements: in seed 19, c2's negative memory of c3 forms at 17,161 from interaction deltas alone (−15 since 5,755, from declines plus a Confrontation). At 17,179 c2 chooses a conversation with c1; without that memory it chooses one with c3. Saving at 17,178, loading and continuing for 1 and for 200 ticks gives byte-identical state. In the same window the cool-off moved that direction up by +27. Without D4's baseline shift that +27 would have cancelled the memory, so this example also shows D4 working.

**What the spike found that this ADR does not fix** (no tuning or structure change made; each is a Human decision, see Open Questions):

- **M1 misses on one seed:** seed 17 at 0.260 against ≤ 0.25. Plan §3.1 saw the same on one seed (0.26).
- **Cooled pairs park exactly on the boundary.** A pair that cooled sits at −40, so one decline (−0.5) makes it Hostile again. Decline-made Hostile crossings at 8 colonists: baseline 21-30 per run, cool-off 55-69. The new episodes (M4b-2) come from this. Hostility no longer piles up, but the rate stays near 0.2-0.4 per colonist per day on later days, not lower.
- **Late decline in W:** a decline in the last ticks of W can make a recovered pair eligible and Hostile at T + W (seen once in 53 episodes).

### Gate C2 status (Human ruling, 2026-12-25)

- **Not passed.** M1 on seed 17 at 8 colonists is 0.260 against ≤ 0.25. It is recorded as a miss. Q, r and W are not tuned to make it pass.
- **Why it is not judged yet:** every 8-colonist Confrontation in the spike happened after food ran out (day 3.3-3.5), and #193 is changing colonist behavior exactly there. A measurement taken before #193 lands would not hold after it.
- **Re-measure after #193 merges:** on the same `main` commit, run both the baseline and the C2 spike (this ADR's D1-D4, Q = 720, r = 0.02, W = 4,320 unchanged), 3 and 8 colonists, 14 days, seeds 1, 2, 3, 17, and check #170's evidence again (the seed 19 candidate and the §6.6 search). Gate C2 is judged on that run.
- This ADR can be reviewed and accepted for its structure before then. Accepting it does not pass Gate C2, and the C2 implementation PR does not merge until Gate C2 passes on the post-#193 measurement or the Human rules otherwise.

### Why an ADR

ADR-18 D6 is titled "mapped onto ADR-12's accepted sources, adding none", and its Revisit Trigger says "any proposal for … a new affinity source … → a new ADR against this one, never a silent addition". A cool-off is an upward affinity movement caused by time passing, not by an interaction. It is not in ADR-12's change-source table. ADR-20 D7 says "M10 has two write paths" (`applyInteraction`, `applyAtrophy`); the cool-off is a third. Both are accepted decisions, so both are amended here rather than edited in place (ADRs are immutable once accepted, `adr/README.md`).

### Why this is not a new affinity "source" in the storage sense

ADR-12's table lists the events that move affinity; ADR-20 stores one entry per significant event in the pair's bounded history, tagged with a `RelationshipChangeSource`. The cool-off never writes history and never needs a tag (D4). So it is a new **movement rule** at the level of ADR-12/ADR-18 (behavioral vocabulary), and not a new member of ADR-20's closed `RelationshipChangeSource` union (storage vocabulary). This ADR keeps those two levels apart on purpose.

## Decision

### D1 - One bounded, time-based recovery from Hostile back to Tense

A materialized pair that has a direction **below −40** (Hostile or Fractured in that direction, ADR-12 bands) drifts that direction back **up toward −40**, once enough time has passed since the pair's last significant event:

- **Trigger:** the pair has at least one direction `< −40`, and `currentTick − coolOffAnchor(pair) ≥ coolOffDelayTicks` (Q). `coolOffAnchor` is defined in D3.
- **Movement:** each direction that is `< −40` moves up by `coolOffPerTick × elapsedDuration` (r), capped at exactly −40.
- **Cap and scope:**
  - it never moves a direction above −40, so a cooled pair is **Tense, never better**;
  - it never touches a direction that is already `≥ −40` (in particular it never moves a direction down);
  - the two directions are handled independently, exactly as atrophy handles them.
- **Both routes into Hostility are covered:** a pair made Hostile by Confrontations, and a pair made Hostile by decline friction alone with no Confrontation.
- **Values are tuning, not architecture.** Q and r are prototype calibration (ADR-18 DQ-18.1, ADR-20 "Neutral / Deferred"). The provisional starting values are the ones the Human-approved plan already names: Q = 720 ticks (0.5 day), r = 0.02 per tick. They go in `config/tuning.ts` `RELATIONSHIP_TUNING`. This ADR does not change them; any later change to Q, r, W, G or F needs the Human's approval in the PR that makes it, and is never made automatically by a gate result.

### D2 - Amendment to ADR-18 D6

ADR-18 D6's paragraph "Confrontation can never directly improve a relationship …" continues to govern, with one sentence added after "… through ADR-12's existing sources.":

> One exception is bounded by ADR-26: time without new significant events lets a direction below −40 drift back to exactly −40 (Tense), and no further. This is not repair. It never raises a pair above Tense, it is not caused by the Confrontation and does not start until Q after the pair's last significant event, and moving a pair from Tense back to Acquainted or better still happens only through the later positive interactions named above, which the cool-off makes reachable again.

Everything else in D6 is unchanged: the action-to-source table, "Confrontation's affinity effect is strictly negative", "no cathartic reconciliation outcome", trait modulation, and atrophy's operation on pairs that never interact.

**Why this does not reopen the "cathartic fight" loophole** that ADR-18's architecture review closed: the loophole was a path where fighting makes a relationship better, which would make conflict instrumentally attractive. Here a Confrontation always leaves the pair at least 12 points worse in each direction (unless the floor clamps it); the cool-off only removes the permanence of Hostility, it starts from the pair's last significant event rather than from the fight's outcome, and it stops at the Tense boundary. A pair that never fought but is Hostile from declines recovers the same way, so the fight is not what earns the recovery.

### D3 - M10 owns the cool-off as a third write path (amends ADR-20 D7 and its Phase 3 line)

ADR-20 D7's "M10 has two write paths" becomes three:

```text
applyInteraction(store, interactionFact) -> { store, consequences }
applyAtrophy(store, currentTick, elapsedDuration, excludedPairs?) -> { store, consequences }   // as on main after C1
applyCoolOff(store, currentTick, elapsedDuration, excludedPairs?) -> { store, consequences }   // new, this ADR
```

`applyCoolOff` follows every rule D7 already sets for the other two: only M10 writes relationship state; pure; atomic per pair record; clamped to ADR-12's range; no PRNG; emits fact-only consequences; consumers never write affinity.

**Anchor.** `coolOffAnchor(pair)` = the `tick` of the newest entry in the pair's persisted bounded history (ADR-20 D6), any change source; if the history is empty, the pair's `lastInteractionTick`. A pair with neither has no anchor and is never eligible. In a normal run such a pair is never below −40 (absent pairs default to the neutral perspective under ADR-20 D4, and every affinity source needs an interaction first), but that is an assumption about runtime only, not a load rule. A valid v9 save can hold a pair below −40 with empty history and `lastInteractionTick = null` (D6 item 3, test k). `applyCoolOff` skips that pair, and the loader is not changed to reject or repair it.

Why this anchor (plan §6.3, review round 2): under the C1 guard (only `directConflict` writes history, D6 below), inside W after a Confrontation the newest history entry **is** that Confrontation, so the refractory window and the cool-off count from the same tick T. Declines move `lastInteractionTick` but do not enter history, so they cannot restart the cool-off of a pair that has confronted. For a decline-made Hostile pair with empty history, the anchor is `lastInteractionTick`, so each further decline restarts Q (no W applies to a pair that never confronted).

**What `applyCoolOff` never does:**

- write a pair-history entry (its per-tick movement is tiny, and it is not an interaction);
- change `lastInteractionTick` (time passing is not an interaction; ADR-20 D6 keeps recency separate from history);
- materialize a pair (it only reads existing records, in canonical pair order);
- read any colonist state, stress, need, memory, or the PRNG.

**Exclusion.** It skips the same `excludedPairs` set atrophy skips (pairs inside an active companionship, meal or comfort task that tick, whose delta `tick.ts` applies directly). In practice such a pair is never below −40, because every one of those tasks needs both directions non-hostile; using the same set keeps the rule "one continuous-state change per pair per tick, never alongside a direct task delta".

**Update order (amends ADR-20's Phase 3 line).** Phase 3, continuous colonist state: M10 atrophy, **then M10 cool-off**, each over materialized eligible pairs in canonical pair order. Atrophy and cool-off act on disjoint sets of directions (atrophy only on directions `≥ −40` after C1, cool-off only on directions `< −40`), so the order changes no value today; it is fixed anyway so that a future change to either rule cannot make the result order-dependent. The other six phases are unchanged.

**Consequence kind.** `RelationshipConsequence` (in-memory, `colonist/relationships.ts`) gains a third fact-only kind, `"coolOff"`, with the same fields as `"atrophy"` (pair, per-direction delta, per-direction resulting affinity). `RelationshipConsequence` is not persisted and not a `TickEvent`; it lives only inside one `tick()` call. No log, event or save shape changes.

### D4 - The cool-off never forms a Relational memory

ADR-18 D9 and ADR-16 form a Relational memory from an event that measurably changes affinity. The cool-off is not an event: it is time passing, capped at Tense. A positive memory of a former aggressor formed from time alone would be wrong (ADR-18 D9: "the remembered aggressor avoided"), and #170 only counts interaction-formed memories as evidence.

Rule, in the relational-formation phase of `simulation/tick.ts`:

- A `"coolOff"` consequence is **never passed to `considerRelationalFormation`**.
- It **shifts the owner's per-partner baseline by its own delta** (`relationshipAffinityBaselines[partner] += ownCoolOffDelta`).
- **First sighting is seeded differently from an ordinary consequence.** On `main`, the first consequence an owner sees for a partner seeds the baseline at `currentAffinity − ownAffinityDelta`, the value just before that tick's movement, so the movement itself counts toward the threshold. A `"coolOff"` consequence with no baseline yet seeds it at the **resulting** affinity (the value just after its step), so the step counts for nothing. This is the same as seeding at the value before the step and then shifting by the step. It is the one place the cool-off's handling differs from an ordinary consequence, and test (g) covers it.
- Net effect: in exact arithmetic `currentAffinity − baseline` is unchanged by cool-off. In doubles it is unchanged up to rounding (see the numeric rule below; the spike measured at most 5.1e-11 over 10 episodes). Later interaction deltas are therefore measured as if the cool-off had not happened, to that precision. Two Confrontations W apart on a pair that cooled in between add up to 24 in exact arithmetic (−12 each) and to 24 up to that rounding in doubles, which is far above the threshold of 15 (plan §6.6 route (b)).

**Numeric rule at the threshold (review round 2, P1).** The baseline shift is done in floating point, so (affinity − baseline) is preserved only up to rounding. The reviewer showed the effect, and the spike reproduces it: affinity −99.5 and baseline −85 (a gap of −14.5), 1,778 cool-off steps with the baseline shifted by each actual step, then one −0.5 decline. Exact arithmetic gives −15.0, which meets the threshold. Double arithmetic gives −14.999999999999993, which does not. The mirror case (baseline −114, then +0.5) gives +14.999999999999993. That mirror is arithmetic only, not a test fixture: the v9 loader accepts any finite baseline, but a running game cannot produce −114, because a baseline is always seeded or reset from an affinity in [−100, 100] and the cool-off only shifts it upward. The positive test in (j) therefore uses a path a running game can reach.

The same kind of miss already happens on `main` without any cool-off. Interaction and atrophy sums are doubles too. In the spike (C1 + v9, no cool-off), a 1e-9 tolerance made relational memories form one tick earlier than they do today: seed 1 at 3 colonists at ticks 9,408 and 10,737, and seed 1 at 8 colonists from tick 3,176. Every one of the 16 runs then followed a different trace. So the knife-edge is a property of today's formation rule, not something the cool-off introduces. The cool-off adds very little to it: the largest drift the spike measured is 5.1e-11, over 10 full cool-off episodes from −100 (30,010 steps) in one baseline window.

Decision (the Human chose the strict comparison on 2026-12-25, Open Question 4, Human Decision 9):

- **Comparison unchanged.** Relational formation keeps today's strict comparison on the movement as computed in doubles: `|affinity − baseline| < relationshipChangeSignificance` → no memory. That is deterministic: it is a pure comparison on values computed in canonical order and persisted exactly, so save/load and replay are unaffected. The threshold stays 15 and no tuning changes.
- **The cool-off must not make it worse.** The C2 PR shifts the baseline by the step's actual delta, never by `r`. It must also show that pure cool-off ticks never form a memory, and that the gap drift over a full episode from −100 stays below 1e-10.
- **The edge is pinned, not hidden.** The C2 PR adds `tick()`-driven tests at the threshold for both signs after a cool-off phase (test j). Each states the strict-double result, including the reviewer's case, where no memory forms, as the expected outcome under this rule. If the rule later changes (a separate issue, Option I), those tests change in the same PR.
- **The general fix is a separate decision.** A uniform tolerance (for example `|movement| ≥ 15 − 1e-9`) would remove the knife-edge everywhere. But it changes behavior on `main` today, so it does not belong inside ADR-26. It is listed under Option I. The Human did not take it into ADR-26 (Human Decision 9). If it is wanted later, it gets its own issue and change, measured on its own.

This narrows ADR-16's input; it adds no formation criterion, memory type or impact rule (ADR-18 D9 "adding none" still holds).

`relationshipAffinityBaselines` is already persisted per colonist (ADR-22). Only its values move, never its shape, so save/load stays bit-identical (D5).

**Atrophy is not changed by this ADR.** Atrophy consequences still reach `considerRelationalFormation`, as on `main` (#170 rated atrophy-formed memories as partial evidence). The asymmetry is recorded in Consequences; the Human kept atrophy as it is (Human Decision 4), and changing it is outside #176 C2.

### D5 - Storage, save format and replay: nothing persisted changes

- No new field on the pair record, `ColonistRuntime`, `SimulationState` or any event.
- `RelationshipChangeSource` stays the closed six-member union ADR-20 accepted. The cool-off has no source tag because it never writes history.
- `TickEvent`, `StressChannelId`, `SocialOfferAction`, `DecisionOutcome` unchanged.
- `SAVE_FORMAT_VERSION` stays **9** (ADR-27). The plan's §6.5 says "save stays v8"; that line predates ADR-27 and is superseded by this one.
- Load rules (ADR-20 D8, ADR-22, ADR-25 D4, ADR-27 D4) unchanged: a pair record is valid or invalid exactly as before.
- **Determinism:** the cool-off is a pure function of persisted state (pair history, `lastInteractionTick`, clock) and tuning. Same seed → identical run; canonical pair order unchanged; input-order independence holds.
- **PRNG stream:** the cool-off draws nothing, but it changes which pairs are Hostile, so Confrontation eligibility and offer acceptance change from the first tick a pair cools. Any test that pins a seed-specific trace past that point needs a new pin (C2 PR, Validation).
- **Replay:** same-build replay only (the rule already used for #170 and C1). A v9 save written by a pre-C2 build loads in a C2 build and continues under the cool-off, so its continuation is not expected to match the pre-C2 continuation. This is the same posture C1 took (behavior change without a version bump); the Human kept v9 (Human Decision 3).

### D6 - Preconditions the cool-off depends on, made explicit

1. **Only `directConflict` writes pair history** (C1's §6.2 guard test: every non-`directConflict` per-application affinity delta in tuning is below `significantChangeThreshold`). D3's anchor means "the last Confrontation" only while this holds. If the guard ever fails, the anchor semantics are revisited together with the refractory window (plan F4: a persisted `lastConflictTick`, an ADR-20 shape amendment and a save bump). The cool-off is never silently re-anchored.
2. **Ordering constraint, tested as a constant:** `W ≥ Q + (−40 − (−100)) / r + declineMargin`, with `declineMargin = 600` ticks. With W = 4,320, Q = 720, r = 0.02 that is 4,320 ≥ 720 + 3,000 + 600.
3. **Guarantee, stated narrowly (plan §6.3).** It covers only pairs that have an anchor (D3) and are not in `excludedPairs` on the ticks in question. A pair loaded from a valid v9 save with an affinity below −40, empty history and `lastInteractionTick = null` has no anchor. The existing load rules accept that shape and this ADR does not change them. Such a pair never cools until a real interaction gives it a `lastInteractionTick` (spike), and no guarantee is made for it. Within that scope: a pair that confronted at T and then receives k declines while cooling reaches `≥ −40` in both directions by `T + Q + (60 + 0.5k) / r`. With the values above that is `≤ T + W` for k ≤ 24. Beyond 24 declines on that one pair inside W, the pair can still be Hostile when W ends and may confront again. That is accepted, measured (M4b-1) and tested (test f); it is a bound, not a failure threshold (test f′).
4. **Late decline in W:** the guarantee is about first recovery, not about the state at T + W. A pair that recovered can be tipped back below −40 by a decline in the last ticks of W. It is then Hostile and out of its refractory window at T + W. That means only that W no longer blocks it: it confronts only if the rest of the conjunction also holds that tick (shared module, stress conjunct and the draw, protocol D1-D4). Its anchor is still T, so it cools again from the next tick with no new Q (25 ticks per decline). Accepted and tested (test f″); the spike saw it once in 53 episodes.
5. **For a pair with pair history, declines never restart Q; a new Confrontation always does.** For a pair whose history is not empty (under D6 item 1, that means it has a `directConflict` entry), a decline at any time, including the last ticks of W, leaves the anchor at T and starts no new Q. If that pair confronts again (at T + W or later), the new Confrontation is the newest history entry, so D3's anchor moves to it: the pair waits a new Q from that Confrontation before cooling, and a new W starts from the same tick. Tested (test f‴); the spike saw this once (seed 17, a Confrontation at exactly T + W). A pair with **empty** history has no Confrontation to anchor on: D3 anchors it on `lastInteractionTick`, so every decline on it does restart Q (test b), and no W applies to it.

### D7 - What this ADR does not change

- ADR-18 D1-D5, D7-D10, and every sentence of D6 except the one added in D2.
- ADR-20 D1-D6, D8, Required Invariants 1-10, the Interfaces table, and the six other phase lines.
- Confrontation detection, the refractory window W, its draw discipline, atrophy's grace and floor (C1, protocol v0.3.0 D4, plan §6.1-§6.2).
- Offer creation toward Hostile partners and decline friction (plan F6). Declines on a cooling pair still cost it 0.5 per decline (25 ticks of cooling at r = 0.02).
- ADR-25, ADR-27 and the save format.
- Avoidance behavior (ADR-18 "Avoidance", plan F5) and stress saturation (plan F3).

## Required Invariants

Additional to ADR-20's Required Invariants 1-10, which all continue to hold. Numbered in ADR-20's series.

11. The cool-off never moves a direction above −40 and never moves a direction that is `≥ −40`; it never moves any direction down.
12. The cool-off never writes pair history and never changes `lastInteractionTick`.
13. A `"coolOff"` consequence never forms a Relational memory; it shifts the owner's per-partner baseline by its own actual delta (in floating point). Relational formation keeps today's strict double comparison (D4); pure cool-off ticks never form a memory, and a full cool-off episode moves (affinity − baseline) by less than 1e-10.
14. M10 is still the only writer of affinity; `applyCoolOff` is pure, atomic per pair, canonical-order, PRNG-free.
15. Nothing persisted changes shape: a C2 save is a valid v9 document, and save/load/continue is bit-identical to the uninterrupted C2 run.

## Options Considered

### Option A - No cool-off (stop at C1)

**Rejected:** measured on `main` after C1, 8 colonists end day 14 with 12-16 of 28 pairs Hostile, none recovering, and the rate rising to 0.50-0.75 per colonist on days 13-14. That fails the binding "punctuation" target, and ADR-18 D6's repair promise stays unreachable for Hostile pairs.

### Option B - Treat the cool-off as an existing ADR-12 source (for example "trait compatibility alignment", background positive drift)

**Rejected:** that source is trait-based and has no cap at Tense; reusing its name would hide a new rule behind an old label, which ADR-18's Revisit Trigger forbids ("never a silent addition"). It would also invite it to run above −40, which would make time alone a repair.

### Option C - A new `RelationshipChangeSource` member `coolOff` that writes history entries

**Rejected:** widens ADR-20's closed union and the load-validation surface (save v10). Worse, cool-off history entries would become the newest entry and move D3's anchor, and enough of them would evict the `directConflict` entry inside W, breaking the M2 hard invariant (same pair never fires twice within W) that C1's guard protects.

### Option D - Recover further (to the pre-conflict value, or to Acquainted)

**Rejected:** that is repair from time alone, contrary to ADR-18 D6's rule that repair comes from later positive interactions. Capping at −40 restores reachability of those interactions and nothing more.

### Option E - Persist the cool-off state (`lastConflictTick` or `coolOffStartTick` on the pair record)

**Rejected for now:** an ADR-20 D6 shape amendment and a save bump, for state that is fully derivable while D6 precondition 1 holds. Kept as plan F4, the named fallback if the guard ever fails.

### Option F - Fold the cool-off into `applyAtrophy`

**Rejected:** one function would then carry two rules with different eligibility (grace since `lastInteractionTick` vs delay since the history anchor), different directions and different memory treatment. A separate write path leaves C1's merged and tested atrophy untouched and makes Invariants 11-13 testable on their own. The cost is one more line in ADR-20 D7, which this ADR makes.

### Option G - Let cool-off consequences form memories, as atrophy's do

**Rejected:** a positive Relational memory of a former aggressor, formed from time passing, is the wrong story (ADR-18 D9) and would contaminate #170's person-match evidence.

### Option I - Other ways to handle the threshold rounding (review round 2, P1)

- *Uniform tolerance* (`|movement| ≥ 15 − 1e-9` on every relational formation): removes the knife-edge everywhere and is deterministic. **Not adopted in ADR-26, because it changes behavior on `main` today.** In the spike it changed all 16 baseline and cool-off traces: memories formed a tick earlier, and through that the 8-colonist cool-off results moved, for example seed 17's M1 from 0.260 to 0.188 and seed 2's from 0.177 to 0.198. The full test suite still passed (772/772 on C1 + v9). It is a candidate for its own issue (Human Decision 9).
- *Exact or fixed-point affinity* (integers in 1e-6 units): exact, but it changes the persisted pair record and every affinity source, so it would need an ADR-20 shape amendment and a save bump. Rejected.
- *Round the stored baseline* after each shift: the error is in (affinity − baseline), not in either value alone, so rounding one side does not remove it. Rejected.
- *Apply a tolerance only to pairs the cool-off touched*: that needs per-pair state to know which ones, and two rules for one comparison. Rejected.
- *Change the threshold* (for example 14.99): a tuning change made to hide rounding. Rejected; the Human ruled out tuning changes.

### Option H - Stop creating offers toward Hostile partners (ADR-18 "Avoidance") instead

**Not a substitute:** it removes decline friction (F6) but still leaves no way out of Hostile. It may be good Stage 3 texture later, by its own ADR or design; it is not this decision.

## Consequences

### Positive

- Each conflict episode has an end: a Confrontation-made pair is back at Tense within Q + 3,000 ticks of its last Confrontation from the lowest score (≤ W with ≤ 24 declines), so ADR-18 D6's repair paths become reachable again.
- Decline-made Hostility no longer lasts forever either. A pair with empty history starts cooling Q after its last decline; a pair with an older history entry keeps that entry as its anchor, so declines only slow it (25 ticks each).
- No persisted change, no save bump, no load-rule change; existing v9 saves stay loadable.
- The rule is small and fully derived, so it is easy to test in isolation (D3, Invariants 11-15).

### Negative

- ADR-18 D6 now has one bounded exception to "repair only through interactions". Future readers must read D2 to know it.
- Behavior changes without a version bump: a pre-C2 v9 save continues differently in a C2 build (D5).
- Seed-specific trace pins after the first cooled pair must be re-pinned in the C2 PR.
- Atrophy and cool-off now treat memory differently (atrophy can form memories, cool-off cannot). This is a known asymmetry, left for a separate decision.
- A pair that keeps receiving declines can stay Hostile past W (> 24 declines from −100); this is measured, not hidden.
- Cooled pairs sit exactly on −40, so one decline makes them Hostile again (spike: decline-made crossings 55-69 per 8-colonist run against 21-30 without cool-off). Hostility stops piling up, but the rate on later days stays at about 0.2-0.4 per colonist per day, and M1 missed on one seed of four (0.260).
- A decline in the last ticks of W can make a recovered pair eligible again at T + W (seen once in 53 spike episodes).
- #170's evidence test must be re-pinned in the C2 PR (seed 31's scenario no longer forms its memory).

### Neutral / Deferred

- Q and r values (tuning, Human-approved per PR).
- Atrophy's memory behavior (kept as on `main`, Human Decision 4).
- Avoidance behavior (F5), dropping Hostile offer candidates at creation (F6), stress saturation (F3).
- Persisted conflict timestamps (F4), only if the guard fails.

## Validation Required Before Implementation

Measured and tested in the C2 PR, which starts only after this ADR is Accepted. Tests (plan §6.3):

- (a) A Confrontation-made Fractured pair at −100: the first cool-off step is at exactly T + Q (none at T + Q − 1); it is Tense at T + Q + 3,000 (the 3,001st step lands on the cap, spike); it is refractory at T + W − 1 and eligible at T + W.
- (b) A decline-made Hostile pair with **empty history** cools from `lastInteractionTick`; a decline on it restarts Q.
- (c) A pair with a `directConflict` history entry at T: a decline during cooling does not move the anchor (still T) and delays arrival at −40 by exactly 25 ticks. Fixture keeps every value strictly between −100 and −40.
- (d) A direction at or above −40 is never moved by the cool-off, up or down.
- (e) Constants test: `W ≥ Q + 60 / r + declineMargin` (declineMargin = 600).
- (f) Continuous failure, deterministic and non-clamped: pair at −88/−88, Confrontation at T → −100/−100; declines at T + Q + 100·i for i = 1…30. No tick in (T, T + W] has either direction ≥ −40; both directions are −43 just before tick T + W's own cool-off step (−42.98 after it), and the pair is eligible at T + W.
- (f′) Same 30-decline schedule starting at −78/−78 → −90 at T: reaches −40 at T + 3,970 ≤ T + W.
- (g) A full cool-off from −100 to −40 forms no Relational memory for either side, and a real interaction afterwards still forms one from the shifted baseline. First sighting: an owner with no baseline for the partner whose first consequence is `"coolOff"` gets a baseline equal to the resulting affinity (the step counts for nothing); an ordinary first consequence still seeds at the value before its movement, as on `main`.
- (f‴) New Confrontation at T + W after a late decline: the anchor moves to T + W; the first cool-off step is at T + W + Q (none before); the pair is refractory until T + 2W − 1 and out of refractory at T + 2W.
- (f″) Late decline: a pair that recovered, then gets a decline at T + W − 1, is Hostile and out of refractory at T + W (it confronts only if the rest of the conjunction holds), and cools again from the next tick with no new Q (anchor still T).
- (j) Threshold precision, through `tick()`, both signs, from states a running game can reach and a valid v9 save can hold. Each case asserts the strict-double result as the expected outcome under D4's rule.
  - *Negative (the reviewer's case):* one direction at −99.5 with baseline −85 (reachable: a Confrontation of −12 and five declines after the baseline was set at −85), on a pair whose anchor is a Confrontation, so the declines do not move it. After 1,778 cool-off steps, one decline of −0.5. Exact arithmetic gives −15.0; the strict-double result is −14.999999999999993, so **no memory forms**, and that is the pinned outcome.
  - *Positive:* a pair whose baseline was reset by a Confrontation-formed memory at −52 cools to the cap −40 (600 steps), then gets conversation ticks (+0.05 each, `conversationAffinityDeltaPerTick`). The pinned outcome is the tick on which the strict rule forms the memory, and it must equal the tick in a control run that starts at −40 with baseline −40 and no cool-off phase. In the spike's arithmetic both form on the 301st conversation tick, not the 300th, because 300 × 0.05 summed in doubles is 14.999999999999147. That off-by-one is today's `main` behavior (Option I), not the cool-off's. Over 120 start values from −100 to −40.5, the gap after reaching the cap was exactly 0 and the tick matched the control every time.
  - Pure cool-off ticks form nothing. The spike also checked a real `tick()` crossing at exactly −15 after 292 cool-off steps (40 start values: all formed, none from time alone). The −99.5 / −114 / +0.5 mirror in D4 is arithmetic only and is not a fixture.
- (k) No-anchor pair from a v9 save: a pair at −60 with empty history and `lastInteractionTick = null` loads under the existing v9 rules (round-trip byte-identical), is never moved by the cool-off, and is not counted in M4. No load rule changes.
- (h) `applyCoolOff` never writes history and never changes `lastInteractionTick` (Invariant 12); it skips `excludedPairs`; it runs after atrophy in canonical pair order.
- (i) Save after a pair has partly cooled, load, continue: byte-identical to the uninterrupted run (Invariant 15).
- Full `npm --prefix prototype test`, `tsc --noEmit`, `node tools/ai-workflow/validate-workflow-pack.mjs .`, `git diff --check`. The C1 §6.2 guard test stays green. **The #170 evidence test in `main.test.ts` is known to break under the cool-off (spike)** and must be re-pinned in the C2 PR to a scenario that meets plan §6.6's four requirements. The spike found one in seed 19 (see Context). If the real implementation changes that trace, run the search again; if seeds 1-50 give nothing, stop and bring it to the Human (plan §6.6 (c)).

Gate C2 metrics (plan §8), spike roster, 3 and 8 colonists, 14 days, seeds 1, 2, 3, 17, reported with pre-C2 (C1 + v9) numbers from the same seeds side by side, with first recovery and the state at T + W reported separately (as in the spike):

| # | Metric | Target |
|---|---|---|
| M1 | Confrontations per colonist per day, mean over days 3-14 | ≤ 0.25 |
| M4 | A pair below −40 **that has a D3 anchor and is not in `excludedPairs` during the measured window**, with no new history entry for Q + 60 / r ticks and no declines | at ≥ −40 in both directions. Pairs with no anchor are listed apart and excluded from M4 |
| M4b-1 | Confrontations on a pair continuously below −40 since its previous Confrontation | reported with its decline count; expected 0 |
| M4b-2 | Confrontations on a pair that recovered to ≥ −40 and became Hostile again | reported; normal |
| M4c | Relational memories formed on a tick whose only consequence for that pair is `"coolOff"` | never |
| M5 | Pairs at −100 on day 14 | 0 |
| M1a, M2, M3, M6-M9 | as Gate C1 | still met |

If M1 or any other target misses, the C2 PR reports the miss and stops; it does not retune Q, r, W, G or F on its own. The Human decides whether to tune, accept or change structure.

**When Gate C2 is measured:** after #193 merges, on one `main` commit, baseline and C2 side by side, plus #170's evidence re-checked (Gate C2 status above). The pre-#193 spike in this ADR is evidence for the structure, not the gate result; on it, Gate C2 is not passed (M1 seed 17 = 0.260).

**First recovery and the state at T + W are reported as two separate results**, never combined: first recovery = the first tick after a Confrontation at which both directions are ≥ −40; state at T + W = whether the pair is Hostile on the tick its W ends, with the reason when it is (a late decline after recovery, or no recovery yet).

## Decision Log

| Decision | Rationale | Alternatives rejected |
|---|---|---|
| Add one time-based recovery from below −40 to exactly −40 | RC4: Hostile is absorbing; ADR-18 D6's repair interactions are unreachable for Hostile pairs; C1 alone drifts up at 8 colonists | No cool-off (Option A) |
| Cap at −40 (Tense) | Restores reachability of real repair without making time a repair | Recover further (Option D) |
| Amend ADR-18 D6 by one sentence, keep "no cathartic fight" | The loophole was fighting making things better; the cool-off does not start from the fight and stops at Tense | Re-labelling an existing source (Option B) |
| Third M10 write path `applyCoolOff`, Phase 3 after atrophy | ADR-20 D7 discipline (pure, atomic, PRNG-free, fact-only); keeps C1's atrophy untouched | Folding into `applyAtrophy` (Option F) |
| Anchor on the newest pair-history entry, else `lastInteractionTick` | Same tick as W after a Confrontation; declines cannot restart it; covers decline-made Hostility | `lastInteractionTick` only (v0.2.1, drifts with declines) |
| No history entry, no `RelationshipChangeSource` member, no persisted field, save stays v9 | All state is derived; history writes would move the anchor and threaten M2 | New union member (Option C), persisted state (Option E) |
| Cool-off never forms a memory; it shifts the baseline | No memory of an aggressor from time alone; later interactions add up as without cool-off, up to double rounding (< 1e-10 per episode) | Forming memories like atrophy (Option G) |
| Tuning changes only with Human approval, never automatically from a gate | Boss's instruction on the Stage 3 kickoff (2026-12-24); punctuation target is binding but calibration is a Human call | "Tune W/Q/r within C2 if needed" without approval |

---

## Human Decisions Recorded (2026-12-24, #176 ADR-26 task thread)

Decided by the Human on revision 1's open questions:

1. **ADR-12** is referenced through this ADR. The frozen table in `design/architecture-decision-set.md` is not edited.
2. **`excludedPairs`:** the cool-off skips the same pairs atrophy skips (D3, unchanged).
3. **Save format:** stays v9 (D5, unchanged).
4. **Atrophy's memory behavior** stays as on `main` (D4, unchanged).
5. **On acceptance:** add "Amended by ADR-26 (D6)" to ADR-18's header and "Amended by ADR-26 (D7, Phase 3 line)" to ADR-20's header, and correct the save line in `design/confrontation-runaway-fix.md` §6.5 from v8 to v9.
6. **No tuning changes** (Q, r, W, G, F), and none made automatically by a gate result.
7. **(2026-12-25)** Gate C2 is not passed on the pre-#193 spike (M1 seed 17 = 0.260); it is re-measured after #193 merges on the same `main` for baseline and C2, with #170 re-checked. The ADR may go to a Draft PR for structure review meanwhile.
8. **(2026-12-25)** D6 item 5: declines never restart Q; a new Confrontation resets the anchor and waits a new Q. First recovery and state at T + W are reported apart.
9. **(2026-12-25)** Rounding at the memory threshold: keep today's strict double comparison in ADR-26 (D4). No epsilon or tolerance goes into ADR-26 or the C2 PR, and no tuning changes. A uniform tolerance (Option I) would be its own issue if wanted.
10. **(2026-12-25) Acceptance, structure only.** The Human accepted ADR-26 as reviewed in round 4 at `316ff5b`, with these values kept as they are: cap −40, Q = 720, r = 0.02, W = 4,320, the strict double comparison at the memory threshold, no epsilon, no tuning change. Acceptance does not pass Gate C2 and does not allow C2 code to merge: Gate C2 is re-measured after #193 merges, baseline and C2 on the same `main`, with #170's evidence re-checked. #176 stays open for C2.

## Open Questions for the Human (from the spike)

1. ~~M1 on seed 17~~ **Decided 2026-12-25:** recorded as not passed; no tuning to pass; Gate C2 re-measured after #193 (Gate C2 status).
2. ~~Boundary parking~~ A cooled pair stops at exactly −40, one decline from Hostile. That keeps new episodes coming (M4b-2 = 3-7 per 8-colonist run). The choices are: keep −40 (this draft), stop a little above −40 (which changes D1, since the cap would no longer be the Tense boundary), or deal with declines toward Hostile partners (plan F6, a separate design). **Decided 2026-12-25:** keep −40 (Human Decision 10).
3. ~~Late decline in W~~ **Decided 2026-12-25:** a decline alone never restarts Q; a new Confrontation resets the anchor to itself and waits a new Q (D6 item 5).
4. ~~Rounding at the memory threshold~~ **Decided 2026-12-25:** keep the strict double comparison (Human Decision 9).

## Kanban Update

**Card:** [Phase 3] ADR-26 - Hostility Cool-off (#176 C2)
**Status:** Accepted 2026-12-25, structure only (Human Decision 10), after ChatGPT structure review round 4 Approved `316ff5b`. No tuning change, no epsilon. Gate C2 passed on the post-#193 re-measure on `main` `0925acd`; C2 merged as PR #202 (`74965bf`, 2026-12-25); #176 closed as completed on 2026-12-25. (Before that re-measure this line read: Gate C2 not passed, M1 seed 17 = 0.260 on the pre-#193 spike.)
**Changed Files:**
  NEW ai-studio/adr/0026-hostility-cool-off.md
  MODIFIED ai-studio/adr/0018-social-action-space.md (header: Amended by ADR-26 (D6))
  MODIFIED ai-studio/adr/0020-relationship-record-storage.md (header: Amended by ADR-26 (D7, Phase 3 line))
  MODIFIED design/confrontation-runaway-fix.md (§6.5 save and replay lines: v8 → v9)
**Validation:** Doc-only. `node tools/ai-workflow/validate-workflow-pack.mjs .` and `git diff --check`. No `prototype/src` change; no tuning change. Spike evidence: scratch copies outside the repository, results in project files `adr-26-cool-off/spike/`.
**Gate kept:** No C2 code until this ADR is Accepted. Push, PR edits, acceptance and merge each need the Human's explicit OK; separate PR from #177 and #193.
**Follow-up Tasks:** On acceptance: header notes on ADR-18 and ADR-20 and the plan §6.5 v8 → v9 line (Human Decision 5); then the C2 implementation PR per plan §9 and the Validation section above, including the #170 re-pin.

## Revision History

- **Acceptance (2026-12-25):** Status set to Accepted, structure only, on the Human's approval after ChatGPT structure review round 4 Approved `316ff5b` (P1 0, P2 0). Human Decision 10 records the kept values (cap −40, Q, r, W, strict comparison, no epsilon, no tuning) and that acceptance is not a Gate C2 pass; Open Question 2 closed (keep −40). Same change, per Human Decision 5: ADR-18 and ADR-20 headers record the amendment, and the plan's §6.5 save and replay lines say v9. No decision text changed.
- **Revision 5 (2026-12-25):** ChatGPT structure review round 3 at `70e9f44` (Changes requested, P2 only; round 2's P1 closed by the Human's choice of strict comparison, recorded as Human Decision 9 with Open Question 4 closed). D3: "a pair with no anchor cannot be below −40" is now a runtime assumption only; a valid v9 save may hold such a pair, and `applyCoolOff` skips it without any loader change. D4: "gap unchanged" and the 24-point sum are stated as exact-arithmetic claims that hold in doubles up to rounding; the cool-off's first-sighting seed (resulting affinity) is stated apart from an ordinary consequence's (value before the movement). Test (g) covers the first sighting. Test (j) uses runtime-reachable fixtures for both signs (positive: Confrontation reset at −52, cool to −40, conversation ticks, compared with a no-cool-off control); the −114 mirror is marked as arithmetic only. Kanban updated. Spike arithmetic for the positive case: 120 start values, gap 0 after the cap, same tick as the control.
- **Revision 4 (2026-12-25):** ChatGPT structure review round 2 at `e37b1d9` (Changes requested; structure not contested). P1: D4 states the numeric rule. The draft keeps the strict double comparison, because the spike showed a uniform 1e-9 tolerance changes today's `main` traces. The baseline is shifted by the actual delta, cool-off drift is bounded (< 1e-10 per episode), and test (j) pins both signs at the edge. Invariant 13 updated, Option I added, Open Question 4 added. P2: the guarantee and M4 are limited to pairs with a D3 anchor that are not excluded; a no-anchor pair from a valid v9 save is listed apart (test k, no load-rule change); D6 item 5 is scoped to pairs with history (empty history anchors on `lastInteractionTick`, so declines restart Q); "eligible at T + W" is reworded to "out of refractory", since the conjunction must still hold. Spike: 18/18 focused checks; a tolerance-only rerun of all 16 runs showed that the tolerance changes current traces (Option I).
- **Revision 3 (2026-12-25):** Human ruling recorded: Gate C2 not passed on the pre-#193 spike (seed 17 M1 = 0.260), no tuning to pass, re-measure baseline and C2 on the same `main` after #193 merges with #170 re-checked. D6 item 5 states the anchor rule after a late decline (no new Q) vs a new Confrontation (anchor resets, new Q, new W); test (f‴) added and passing in the spike (11/11). First recovery and state at T + W required as separate results.
- **Revision 2 (2026-12-24):** spike on `main` `ed5ec5b` (C1 + v9) with D1-D4 applied in a scratch copy: Gate C2 table at 3 and 8 colonists, first recovery and state at T + W reported apart, focused boundary / decline / memory-baseline / save-load checks, full test suite, #170 breakage and a replacement candidate (seed 19). Human decisions on revision 1's open questions recorded; new open questions from the spike. Validation tests (a) and (f) corrected to the measured ticks; test (f″) added. No decision text changed.
- **Revision 1 (2026-12-24):** first draft from `design/confrontation-runaway-fix.md` v0.2.6 §6.3/§6.4 and the C1 Gate results in PR #194, on `main` `ed5ec5b` (C1 + save v9).
