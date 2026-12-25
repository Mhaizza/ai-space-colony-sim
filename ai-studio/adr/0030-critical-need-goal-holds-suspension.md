# ADR-30 - A Critical-Need Goal Holds the Suspension Until It Completes or Is Blocked

**Status:** Proposed (draft, work orders D-199 and D-199-R2; MPT Reviewer round 1 findings addressed; not accepted, no code approved)
**Date:** 2026-12-25
**Phase:** Phase 3 - Stage 3 (critical-edge oscillation)
**Deciders:** Project owner, Technical Architect
**Tracks:** GitHub issue #199. Design: `design/critical-need-resume.md` v0.2.0 (this branch).
**Amends (on acceptance):** `design/decision-loop.md` §2 trigger 6 and §10 (Tier 3, v0.2.0 → v0.3.0, in the code PR). ADR-28 D1–D3 and D6 continue to govern unchanged.
**Governed by:** ADR-01 (priority resolution; "Critical: colonist overrides shift assignment and immediately seeks satisfaction"; tier 1 overrides everything), ADR-02 (condition-triggered only), ADR-28 (actionable interruption and suspension resolution, tier-1 exception, no state), `design/decision-loop.md` §10 (need goals complete past their satisfaction point), `design/goal-system.md` (Interrupted = suspend, not destroy; Risk 3).

**Numbering:** 0029 is held for #196 by the work order. 0030 was checked free on `main` `74965bf` and on every remote branch on 2026-12-25 (design §7).

**This ADR does not contain:** any new tuning value, state field, event kind or save-format change (v9 unchanged).

---

## Context

On `main` `74965bf`, trigger 6 (suspension resolved) checks only whether a higher-tier candidate than the suspended goal still exists and is actionable or tier 1 (ADR-28 D2). It never looks at the current goal. A critical meal or sleep that interrupted work therefore ends on the tick the need leaves the critical band, because the remaining `lowNeed` candidate (tier 4) does not outrank work (tier 3). The parked work resumes, and `resumeSuspended` overwrites the in-progress meal or sleep without a completion, interruption or abort event. The need decays back below critical within a few ticks and the cycle repeats.

Measured on `74965bf` (design §5.2, 14 days, #177 roster): 6–17 critical-rest goal adoptions per colonist per fed day, against exactly one `restAtBunk` completion per colonist per day; every work interruption is matched by one `suspensionResolved` of `shiftAssignment:work`.

## Decision (proposed)

**D1.** A suspended goal does not resolve (trigger 6 does not fire), whatever candidates exist, while the current goal **holds the suspension**: its source is `criticalNeed`, its status is `active`, and the colonist's execution is non-null, `inProgress` and for that goal's key. The check runs after Phase 4's completion/blockage pass, so a holding goal has just passed `resolveTask` on the structural snapshot (it is actionable on that tick).

**D2.** In every other shape trigger 6 applies exactly as ADR-28 D2 states: the critical-need goal `completed` at its satisfaction point (resumes on that same tick if nothing outranks), `blocked`, or `active` with **no execution** (a valid v9 shape that `tick()` does not produce for critical-need goals but a save can hold; holding it would never end, because nothing completes or blocks a goal without an execution), and any other source or no current goal.

**D3.** Trigger 2 (interruption) is unchanged: a tier-1 candidate still interrupts a critical-need goal (ADR-28 D3), and the existing single-slot overflow rule applies unchanged. Because tier 1 is not generated through `tick()`, this is covered by a predicate-level unit test, as ADR-28 D3.

**D4.** No state, tuning or save change: D1 reads `currentGoal.source`, `.status`, `.key` and the execution's `status` and `goalKey`, all already persisted. Same-build replay only, as ADR-28 D6.

**D5.** Relation to ADR-28: this ADR **adds** a current-goal precondition to trigger 6; it does not change ADR-28's candidate predicate, which stays the single test for D1/D2 of ADR-28 (Required Invariant 1 reads candidates only; the Human decides whether this addition needs an ADR-28 revision entry, design §4.3 Q6). ADR-28 Required Invariant 2 still holds: a non-actionable critical-need goal is `blocked` by Phase 4 before the check, so it holds nothing.

**Scope.** Only `criticalNeed` goals. The same silent overwrite by `resumeSuspended` of an active `lowNeed` or `voluntary` current goal is **outside** this ADR (design §2.1, §4.3 Q2/Q7).

## Options considered

- **A. Critical-need goal holds the suspension (this ADR).** No tuning, no state; matches ADR-01 "seeks satisfaction" and decision-loop §10; crisis-only scope.
- **B. Any active higher-tier current goal holds the suspension.** Same cost, but also changes tier-4 low-need goals that interrupt tier-5 goals. Wider than #199; the Human decides whether to widen.
- **C. Critical exit threshold (hysteresis).** New tuning per need; still ends short of satisfaction. Human decision; not chosen.
- **D. Persisted "adopted while critical" flag.** New state and save change. Human decision; not chosen.
- **E. No change.** #199 acceptance unmet.

## Consequences

- Positive: a critical meal or sleep runs to the satisfaction point; the case-(f) silent drop disappears for critical-need goals; fewer back-to-back re-decisions (to be measured in the code phase).
- Negative / to measure: one critical sleep mid-shift becomes long (about 200–250 ticks by arithmetic from tuning, not run), which takes a large share of the 480-tick work period. needs-system Risk 3 applies. Longer holds can let an offer-backed goal parked behind a meal or sleep reach its offer timeout (baseline: 0 expiries in all eight design §5.4 runs). Trajectories change, so seed-pinned evidence (#170 seed 26, the full Gate C2 table of design §5.4) must be re-measured after #196 merges and after the #199 code; if #170 finds no seed in 1–50 meeting its four requirements, the code PR stops and goes to the Human.
- Neutral: `blockedInterruption.test.ts` S2's second half asserts today's behaviour and is updated in the code PR; S1, S3, S4a–S4c are unchanged.

## Acceptance path

ChatGPT review of `design/critical-need-resume.md` and this ADR → Human decision on design §4.3 Q1–Q7 → Status Accepted → code PR (after #196, per work order), carrying the decision-loop amendment text from design §4.2.
