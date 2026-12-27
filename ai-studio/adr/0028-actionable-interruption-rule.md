# ADR-28 - Only an Actionable Higher-Tier Candidate Interrupts or Holds a Suspension

**Status:** Accepted (ChatGPT review round 2 Approved at `ad9a4d1`; Human acceptance 2026-12-25, issue #193, PR #198)
**Date:** 2026-12-25
**Phase:** Phase 3 - Stage 3 (food-out decision churn)
**Deciders:** Project owner, Technical Architect
**Tracks:** GitHub issue #193, design PR #198
**Governed by:** ADR-01 (priority resolution order; "Critical: colonist overrides shift assignment and immediately seeks satisfaction"; tier 1 "immediate behavioral override, all colonists, no exceptions"), ADR-02 (all events are condition-triggered, not clock-triggered), `design/decision-loop.md` v0.1.0 §2 (re-decision triggers 2 and 6, commitment stickiness), §3 (actionability, fall-through), DQ-D5; `design/goal-system.md` v0.1.0 (Interrupted = suspend, not destroy; Risk 3 oscillation)

**This ADR does not contain:** any tuning value, any new field in `SimulationState` or `ColonistRuntime`, any save-format change (v9 stays), any change to `decide.ts`'s Filter/Select stages, to candidate generation (`goals.ts`) or to task resolution (`tasks.ts`). It decides only which candidates count in the two Phase 4 checks of `simulation/tick.ts`.

**Numbering:** 0026 is held by the C2 cool-off ADR named in `design/confrontation-runaway-fix.md` (drafted in its own thread, not on `main`); 0027 is save format v9. This ADR takes 0028.

## Context

Measured on `main` `ed5ec5b` (C1 + save v9; `design/blocked-candidate-interruption.md` §1, §5): once `foodStock` reaches 0, every colonist's `criticalNeed:hunger` candidate is blocked but still outranks the current goal, so Phase 4 fires `higherPriorityCondition` every tick, Phase 5 cannot adopt the blocked candidate, falls through and re-commits the same goal. 8 colonists: about 25 decisions per colonist-day before food-out, 392–401 after; day-10 save 88 MB. The same flaw makes blocked tier-4 Safety/Social/Purpose candidates (no serving task in Stage 2) interrupt tier-5 goals before food-out, and keeps a parked goal from resuming after a meal is blocked mid-way, which leaves a fresh copy of the same goal next to the parked one.

`decision-loop.md` §3 already defines the Filter stage as "the highest tier containing at least one **actionable** candidate wins". Phase 4's checks ignore that definition.

## Decision

### D1 - Interruption counts only actionable outranking candidates

An active current goal of tier *T* is interrupted only if some candidate *c* from `generateCandidates` has `c.tier < T` and *c* counts by D3.

### D2 - Suspension resolution uses the same test

A suspended goal of tier *T* resolves only when no candidate *c* has `c.tier < T` and counts by D3. D1 and D2 call one shared predicate, so they cannot diverge.

### D3 - What counts

A candidate counts if **either**:
- it is tier 1 (station survival), whether or not it is actionable, or
- `candidateActionability(source, relatedNeed, relatedColonistId, relatedSocialTaskId, skills, structuralSnapshot).found` is true.

The tier-1 rule mirrors `decide.ts`, which adopts tier 1 unconditionally without an actionability query (ADR-01; personality-traits B6). A tier-1 candidate therefore always interrupts goals of tier 2–5 and always holds a suspended goal of tier 2–5 parked while it exists. No survival candidate is generated in Stage 1/2, so this branch is covered by a predicate-level test until survival conditions exist.

### D4 - The structural snapshot is the right basis

Phase 4 evaluates D3 against the structural snapshot (no `nearbyColonists`). Actionability of tier 1–4 candidates reads only module function, `foodStock`, policy permission and skills; `nearbyColonists` feeds only tier-5 social candidates, which can never satisfy `c.tier < T`; and `world` is not written between Phase 4 and the end of Phase 5. So D3's answer equals the Phase 5 Filter's answer for every candidate that can outrank. If a future change makes tier 1–4 actionability depend on anything Phase 5 sees and Phase 4 does not, this ADR must be revisited (Revisit Triggers).

### D5 - Re-decision semantics

"A higher-priority condition appears" (decision-loop §2 trigger 2) means a counting candidate appears. A blocked tier 2–4 candidate is re-checked every tick by D3's query, without a re-decision, and becomes a trigger on the tick it becomes actionable (for example, food returns). It is still recorded in `blockedCandidates` at every real re-decision. Trigger 6 uses the same candidate test, after ADR-30's hold.

### D6 - What this ADR does not change

No new state; save format v9 unchanged; no tuning constant. Same-build replay only: a pre-change save or trace replays differently on a post-change build. Pre-change v9 saves still load, including ones holding the #183 duplicate (one key in both slots backed by a pending offer); `design/blocked-candidate-interruption.md` §6.1 specifies the regression fixtures for them.

## Required Invariants

1. D1 and D2 are evaluated by one **candidate** predicate (`outranksActionably`); no other call site decides interruption, and the only other input to suspension resolution is ADR-30's current-goal hold.
2. A tier 2–4 candidate with no eligible, available serving task never fires `higherPriorityCondition` and never keeps a suspension parked.
3. A tier-1 candidate always counts.
4. On the tick a blocked tier 2–4 candidate becomes actionable, it interrupts (or holds a suspension) exactly as an actionable candidate does.

## Options Considered

### Option A - Count only actionable candidates (chosen, Human 2026-12-25)
Smallest change, no state, keeps ADR-01/ADR-02 and decision-loop §3. Spike: post-food-out decisions 21–26 per colonist-day at 8 colonists (0.85–1.13× the pre-food-out rate); day-10 save 88 → 22 MB; determinism, save/load and replay unchanged.

### Option B - Edge-triggered interruption (interrupt once per new blocked key)
Needs per-colonist memory of blocked keys: a new state field and a save-format change right after v9. Rejected as unnecessary if A holds.

### Option C - Retry pacing (a blocked candidate re-interrupts at most once per N ticks)
Adds a tuning constant and state, keeps churn at 1/N, and is a clock-triggered re-decision, which ADR-02 and decision-loop §2 rule out. Rejected.

### Option D - A same-key re-commit resumes the parked execution
Mitigation only: keeps the per-tick decisions and log growth. Rejected.

## Consequences

### Positive
- Commitment stickiness restored; post-food-out decision churn removed; save growth after food-out cut about 4× at 8 colonists.
- Activities are no longer cut short by blocked tier-4 needs (the Slice 9 Comfort now runs the whole free period and forms a relational memory).
- The #183 duplicate state can no longer be created through `tick()`.

### Negative
- One actionability query per outranking candidate per colonist per tick (measured: no clear wall-time cost at 3 colonists, a gain at 8).
- Existing real-run pins change (three F1 tests, the Slice 9 Comfort test, the #170 seed-31 pin) and must be re-pinned under the same evidence requirements.
- A starving colonist keeps working with no visible signal until DQ-D5's second half (Blocked-state onset) is designed.

### Neutral / Deferred
- Critical-edge oscillation (a critical-need goal ends when the need leaves "critical") is separate: issue #199, decided in ADR-30.

## Revisit Triggers

- Survival-condition candidates (tier 1) are generated for real.
- Any tier 1–4 serving task's eligibility or availability starts to depend on snapshot content that Phase 4's structural snapshot lacks.
- DQ-D5's second half (Blocked-state onset, player-visible starvation signal) is designed.

## Revision History

- **2026-12-25:** first draft, from ChatGPT review round 1 of PR #198 (P2: write an ADR, state the tier-1 exception exactly).
- **2026-12-25:** Accepted by the Human after ChatGPT round 2 Approved at `ad9a4d1`; no content change.
- **2026-12-27:** amended by ADR-30 (issue #199). Trigger 6 (suspension resolution) gains one **current-goal precondition**: while the current goal is a `criticalNeed` goal that is `active` with a non-null `inProgress` execution for its key, the suspended goal does not resolve. Required Invariant 1 now reads: "D1 and D2 are evaluated by one **candidate** predicate (`outranksActionably`); no other call site decides interruption, and the only other input to suspension resolution is ADR-30's current-goal hold." D5's last sentence now reads: "Trigger 6 uses the same candidate test, after ADR-30's hold." D1, D3, D4, D6 and Required Invariants 2–4 are unchanged; D2 is unchanged when ADR-30's hold is false. The Neutral/Deferred entry for #199 points to ADR-30. This is an Accepted design rule that is not yet implemented: the current code still follows the pre-amendment rule, and the earlier wording of Required Invariant 1 and D5 is cited in ADR-30 D5.
