# ADR-26 - Hostility Cool-off: a Time-based Return to Tense

**Status:** Proposed (draft revision 1, awaiting ChatGPT architecture review and Human acceptance)
**Date:** 2026-12-24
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

### Evidence for a cool-off (earlier spike)

The plan's §3.1 rerun (scratch copy of pre-C1 `main`, same G/F/W as C1, plus a cool-off toggle) measured, over 12 days at 8 colonists, seeds 1-2:

| Arm | Conf/col/day, mean days 3-12 | Days 10-12 | Hostile+ pairs, day 12 | Lowest, day 12 |
|---|---|---|---|---|
| C1 | 0.25-0.34 | 0.50-0.54 | 13-14/28 | −78 |
| C1 + cool-off | 0.13-0.26 | 0.17-0.33 | 1-3/28 | −53 |

**Limits of that evidence, stated plainly:** it ran on a scratch copy of pre-C1 code, it used the v0.2.1 anchor (`lastInteractionTick`) rather than the v0.2.2 anchor this ADR adopts (D3), and it predates save v9. Its numbers support the structure; they are not C2 results. Gate C2 (§ Validation) is measured on the real C2 implementation.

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

**Anchor.** `coolOffAnchor(pair)` = the `tick` of the newest entry in the pair's persisted bounded history (ADR-20 D6), any change source; if the history is empty, the pair's `lastInteractionTick`. A pair with neither is not eligible (it cannot be below −40 under ADR-20 D4 anyway, because absent pairs default to the neutral perspective and atrophy needs a prior interaction).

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
- It **shifts the owner's per-partner baseline by its own delta** (`relationshipAffinityBaselines[partner] += ownCoolOffDelta`). If the owner has no baseline for that partner yet, the baseline is seeded at the resulting affinity, exactly as the first sighting of any consequence is seeded.
- Net effect: `currentAffinity − baseline` is unchanged by cool-off, so later interaction deltas are measured as if the cool-off had not happened. Two Confrontations W apart on a pair that cooled in between still add up to |−24| toward the significance threshold (plan §6.6 route (b)).

This narrows ADR-16's input; it adds no formation criterion, memory type or impact rule (ADR-18 D9 "adding none" still holds).

`relationshipAffinityBaselines` is already persisted per colonist (ADR-22). Only its values move, never its shape, so save/load stays bit-identical (D5).

**Atrophy is not changed by this ADR.** Atrophy consequences still reach `considerRelationalFormation`, as on `main` (#170 rated atrophy-formed memories as partial evidence). The asymmetry is recorded in Consequences and Open Questions; changing atrophy's memory behavior is outside #176 C2.

### D5 - Storage, save format and replay: nothing persisted changes

- No new field on the pair record, `ColonistRuntime`, `SimulationState` or any event.
- `RelationshipChangeSource` stays the closed six-member union ADR-20 accepted. The cool-off has no source tag because it never writes history.
- `TickEvent`, `StressChannelId`, `SocialOfferAction`, `DecisionOutcome` unchanged.
- `SAVE_FORMAT_VERSION` stays **9** (ADR-27). The plan's §6.5 says "save stays v8"; that line predates ADR-27 and is superseded by this one.
- Load rules (ADR-20 D8, ADR-22, ADR-25 D4, ADR-27 D4) unchanged: a pair record is valid or invalid exactly as before.
- **Determinism:** the cool-off is a pure function of persisted state (pair history, `lastInteractionTick`, clock) and tuning. Same seed → identical run; canonical pair order unchanged; input-order independence holds.
- **PRNG stream:** the cool-off draws nothing, but it changes which pairs are Hostile, so Confrontation eligibility and offer acceptance change from the first tick a pair cools. Any test that pins a seed-specific trace past that point needs a new pin (C2 PR, Validation).
- **Replay:** same-build replay only (the rule already used for #170 and C1). A v9 save written by a pre-C2 build loads in a C2 build and continues under the cool-off, so its continuation is not expected to match the pre-C2 continuation. This is the same posture C1 took (behavior change without a version bump). See Open Question 3.

### D6 - Preconditions the cool-off depends on, made explicit

1. **Only `directConflict` writes pair history** (C1's §6.2 guard test: every non-`directConflict` per-application affinity delta in tuning is below `significantChangeThreshold`). D3's anchor means "the last Confrontation" only while this holds. If the guard ever fails, the anchor semantics are revisited together with the refractory window (plan F4: a persisted `lastConflictTick`, an ADR-20 shape amendment and a save bump). The cool-off is never silently re-anchored.
2. **Ordering constraint, tested as a constant:** `W ≥ Q + (−40 − (−100)) / r + declineMargin`, with `declineMargin = 600` ticks. With W = 4,320, Q = 720, r = 0.02 that is 4,320 ≥ 720 + 3,000 + 600.
3. **Guarantee, stated narrowly (plan §6.3):** a pair that confronted at T and then receives k declines while cooling reaches `≥ −40` in both directions by `T + Q + (60 + 0.5k) / r`. With the values above that is `≤ T + W` for k ≤ 24. Beyond 24 declines on that one pair inside W, the pair can still be Hostile when W ends and may confront again. That is accepted, measured (M4b-1) and tested (test f); it is a bound, not a failure threshold (test f′).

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
13. A `"coolOff"` consequence never forms a Relational memory; it shifts the owner's per-partner baseline by exactly its own delta.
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

### Neutral / Deferred

- Q and r values (tuning, Human-approved per PR).
- Atrophy's memory behavior (Open Question 4).
- Avoidance behavior (F5), dropping Hostile offer candidates at creation (F6), stress saturation (F3).
- Persisted conflict timestamps (F4), only if the guard fails.

## Validation Required Before Implementation

Measured and tested in the C2 PR, which starts only after this ADR is Accepted. Tests (plan §6.3):

- (a) A Confrontation-made Fractured pair at −100 reaches −40 by T + Q + 3,000 and is not conjunction-eligible before T + W.
- (b) A decline-made Hostile pair with **empty history** cools from `lastInteractionTick`; a decline on it restarts Q.
- (c) A pair with a `directConflict` history entry at T: a decline during cooling does not move the anchor (still T) and delays arrival at −40 by exactly 25 ticks. Fixture keeps every value strictly between −100 and −40.
- (d) A direction at or above −40 is never moved by the cool-off, up or down.
- (e) Constants test: `W ≥ Q + 60 / r + declineMargin` (declineMargin = 600).
- (f) Continuous failure, deterministic and non-clamped: pair at −88/−88, Confrontation at T → −100/−100; declines at T + Q + 100·i for i = 1…30. No tick in (T, T + W] has either direction ≥ −40; at T + W both directions are −43 and the pair is eligible.
- (f′) Same 30-decline schedule starting at −78/−78 → −90 at T: reaches −40 at T + 3,970 ≤ T + W.
- (g) A full cool-off from −100 to −40 forms no Relational memory for either side, and a real interaction afterwards still forms one from the shifted baseline.
- (h) `applyCoolOff` never writes history and never changes `lastInteractionTick` (Invariant 12); it skips `excludedPairs`; it runs after atrophy in canonical pair order.
- (i) Save after a pair has partly cooled, load, continue: byte-identical to the uninterrupted run (Invariant 15).
- Full `npm --prefix prototype test`, `tsc --noEmit`, `node tools/ai-workflow/validate-workflow-pack.mjs .`, `git diff --check`. The C1 §6.2 guard test and the #170 evidence test stay green (re-pinned only if the cool-off changes their trace, with the same four requirements of plan §6.6).

Gate C2 metrics (plan §8), spike roster, 3 and 8 colonists, 14 days, seeds 1, 2, 3, 17, reported with pre-C2 (C1 + v9) numbers from the same seeds side by side:

| # | Metric | Target |
|---|---|---|
| M1 | Confrontations per colonist per day, mean over days 3-14 | ≤ 0.25 |
| M4 | A pair below −40 with no new history entry for Q + 60 / r ticks and no declines | at ≥ −40 in both directions |
| M4b-1 | Confrontations on a pair continuously below −40 since its previous Confrontation | reported with its decline count; expected 0 |
| M4b-2 | Confrontations on a pair that recovered to ≥ −40 and became Hostile again | reported; normal |
| M4c | Relational memories formed on a tick whose only consequence for that pair is `"coolOff"` | never |
| M5 | Pairs at −100 on day 14 | 0 |
| M1a, M2, M3, M6-M9 | as Gate C1 | still met |

If M1 or any other target misses, the C2 PR reports the miss and stops; it does not retune Q, r, W, G or F on its own. The Human decides whether to tune, accept or change structure.

## Decision Log

| Decision | Rationale | Alternatives rejected |
|---|---|---|
| Add one time-based recovery from below −40 to exactly −40 | RC4: Hostile is absorbing; ADR-18 D6's repair interactions are unreachable for Hostile pairs; C1 alone drifts up at 8 colonists | No cool-off (Option A) |
| Cap at −40 (Tense) | Restores reachability of real repair without making time a repair | Recover further (Option D) |
| Amend ADR-18 D6 by one sentence, keep "no cathartic fight" | The loophole was fighting making things better; the cool-off does not start from the fight and stops at Tense | Re-labelling an existing source (Option B) |
| Third M10 write path `applyCoolOff`, Phase 3 after atrophy | ADR-20 D7 discipline (pure, atomic, PRNG-free, fact-only); keeps C1's atrophy untouched | Folding into `applyAtrophy` (Option F) |
| Anchor on the newest pair-history entry, else `lastInteractionTick` | Same tick as W after a Confrontation; declines cannot restart it; covers decline-made Hostility | `lastInteractionTick` only (v0.2.1, drifts with declines) |
| No history entry, no `RelationshipChangeSource` member, no persisted field, save stays v9 | All state is derived; history writes would move the anchor and threaten M2 | New union member (Option C), persisted state (Option E) |
| Cool-off never forms a memory; it shifts the baseline | No memory of an aggressor from time alone; later interactions still add up correctly | Forming memories like atrophy (Option G) |
| Tuning changes only with Human approval, never automatically from a gate | Boss's instruction on the Stage 3 kickoff (2026-12-24); punctuation target is binding but calibration is a Human call | "Tune W/Q/r within C2 if needed" without approval |

---

## Open Questions for the Human

1. **ADR-12's change-source table.** ADR-12 lives in the frozen `design/architecture-decision-set.md`, not as a file under `ai-studio/adr/`. This ADR records the cool-off as a new movement rule by reference and leaves ADR-12's table text as it is. Do you want ADR-12's table to gain an explicit row ("Cooling after Hostility | Positive, up to Tense only | Low, time-based") in the acceptance change, or is the reference here enough?
2. **Exclusion set.** D3 makes the cool-off skip the same `excludedPairs` atrophy skips. It has no effect today (those pairs are never below −40). Confirm, or prefer no exclusion.
3. **Pre-C2 saves.** D5 keeps save v9 and lets a pre-C2 save continue under the cool-off, as C1 did. Alternative: bump to v10 with no shape change, purely to mark the behavior change. Recommended: keep v9 (no format change, same-build replay rule already governs).
4. **Atrophy and memory.** Atrophy can still form Relational memories while cool-off cannot. Leave as is for #176 C2 (recommended), or open a separate issue to decide whether atrophy should stop forming memories too.
5. **Fresh C2 evidence before review.** The cool-off numbers above come from a pre-C1 scratch spike with the older anchor. I can run a throwaway scratch spike on current `main` (C1 + v9) with the D3 anchor, outside the repository and with nothing committed, so the reviewer sees numbers from the real base. This is evidence only, not C2 code. Should I?
6. **Header notes on acceptance.** Following the ADR-25 / ADR-27 precedent, the acceptance change would add "Amended by ADR-26 (D6)" to ADR-18's header and "Amended by ADR-26 (D7, Phase 3 line)" to ADR-20's header, and update the plan's §6.5 save line from v8 to v9. Confirm that scope.

---

## Kanban Update

**Card:** [Phase 3] ADR-26 - Hostility Cool-off (#176 C2)
**Status:** Proposed - draft revision 1, local only; not pushed. Awaiting the Human's go-ahead to open a Draft PR, then ChatGPT architecture review, then Human acceptance.
**Changed Files:**
  NEW ai-studio/adr/0026-hostility-cool-off.md
**Validation:** Doc-only. `node tools/ai-workflow/validate-workflow-pack.mjs .` and `git diff --check`. No `prototype/src` change; no tuning change.
**Gate kept:** No C2 code until this ADR is Accepted. Push, Draft PR and merge each need the Human's explicit OK; separate PR from #177 and #193.
**Follow-up Tasks:** On acceptance: header notes on ADR-18 and ADR-20 (Open Question 6); then the C2 implementation PR per plan §9 and the Validation section above.

## Revision History

- **Revision 1 (2026-12-24):** first draft from `design/confrontation-runaway-fix.md` v0.2.6 §6.3/§6.4 and the C1 Gate results in PR #194, on `main` `ed5ec5b` (C1 + save v9).
