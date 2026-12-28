# ADR-30 - A Critical-Need Goal Holds the Suspension Until It Completes or Is Blocked

**Status:** Accepted (Human acceptance 2026-12-27 06:50 ICT, issue #199, PR #205; see Decision log). The acceptance was of the design only and approved no code. **Current (2026-12-28):** the design is on `main` (`99182dd`, PR #205); the behaviour is implemented, under a separate approval, in commit `fcb926b` on the local branch `impl/199-critical-need-resume` only — **not pushed, not merged**. It was run and measured (design §15); Gate C2 M8 is **BLOCKED** (tsc and Vitest not run), the work-time effect awaits the owner's decision, and no Reviewer or owner acceptance of the results is recorded.
**Date:** 2026-12-25
**Phase:** Phase 3 - Stage 3 (critical-edge oscillation)
**Deciders:** Project owner, Technical Architect
**Tracks:** GitHub issue #199. Design: `design/critical-need-resume.md` v0.4.0 (owner decisions in its §4.4 and §14; implementation results in §15).
**Amends:** `design/decision-loop.md` §2 trigger 6 and §10 (Tier 3, v0.2.0 → v0.3.0) — **made in the local implementation commit `fcb926b` (`decision-loop.md` v0.3.0); not merged**. **ADR-28 (Accepted):** the literal text of its Required Invariant 1 (ADR-28 line 52) and its D5 sentence "Trigger 6 uses the same test" conflicted with D1 below (see D5); the ADR-28 revision entry ("ADR-28 revision entry" below) was **applied on 2026-12-27**. ADR-28 D1, D3, D4 and D6 are unchanged; D2's candidate test is unchanged.
**Governed by:** ADR-01 (priority resolution; "Critical: colonist overrides shift assignment and immediately seeks satisfaction"; tier 1 overrides everything), ADR-02 (condition-triggered only), ADR-28 (actionable interruption and suspension resolution, tier-1 exception, no state), `design/decision-loop.md` §10 (need goals complete past their satisfaction point), `design/goal-system.md` (Interrupted = suspend, not destroy; Risk 3).

**Numbering:** 0029 is held for #196 by the work order. 0030 was checked free on `main` `74965bf` and on every remote branch on 2026-12-25 (design §7).

**This ADR does not contain:** any new tuning value, state field, event kind or save-format change (v9 unchanged).

---

## Context

On `main` `74965bf`, trigger 6 (suspension resolved) checks only whether a higher-tier candidate than the suspended goal still exists and is actionable or tier 1 (ADR-28 D2). It never looks at the current goal. A critical meal or sleep that interrupted work therefore ends on the tick the need leaves the critical band, because the remaining `lowNeed` candidate (tier 4) does not outrank work (tier 3). The parked work resumes, and `resumeSuspended` overwrites the in-progress meal or sleep without a completion, interruption or abort event. The need decays back below critical within a few ticks and the cycle repeats.

Measured on `74965bf` (design §5.2, 14 days, #177 roster): 6–17 critical-rest goal adoptions per colonist per fed day, against exactly one `restAtBunk` completion per colonist per day; every work interruption is matched by one `suspensionResolved` of `shiftAssignment:work`.

## Decision

**D1.** A suspended goal does not resolve (trigger 6 does not fire), whatever candidates exist, while the current goal **holds the suspension**: its source is `criticalNeed`, its status is `active`, and the colonist's execution is non-null, `inProgress` and for that goal's key. The check runs after Phase 4's completion/blockage pass, so a holding goal has just passed `resolveTask` on the structural snapshot (it is actionable on that tick).

**D2.** In every other shape trigger 6 applies exactly as ADR-28 D2 states: the critical-need goal `completed` at its satisfaction point (resumes on that same tick if nothing outranks), `blocked`, or `active` with **no execution** (a valid v9 shape that `tick()` does not produce for critical-need goals but a save can hold; holding it would never end, because nothing completes or blocks a goal without an execution), and any other source or no current goal.

**D3.** Trigger 2 (interruption) is unchanged: a tier-1 candidate still interrupts a critical-need goal (ADR-28 D3), and the existing single-slot overflow rule applies unchanged. Because tier 1 is not generated through `tick()`, this is covered by a predicate-level unit test, as ADR-28 D3.

**D4.** No state, tuning or save change: D1 reads `currentGoal.source`, `.status`, `.key` and the execution's `status` and `goalKey`, all already persisted. Same-build replay only, as ADR-28 D6.

**D5.** Relation to ADR-28 (rewritten D-199-R3, review round 2). **D1 conflicts with the literal text of ADR-28 Required Invariant 1** as it read before the 2026-12-27 amendment (the ADR-28 text quoted in this paragraph is the pre-amendment version) (ADR-28 line 52: "D1 and D2 are evaluated by one predicate; no other call site decides interruption or suspension resolution"). Under D1, `holdsSuspension` is a second condition that decides suspension resolution, and it is evaluated outside `outranksActionably`; ADR-28 D5's last sentence ("Trigger 6 uses the same test", line 44) is then no longer the whole rule either. This is therefore an **amendment of ADR-28**, not merely an addition next to it, and accepting this ADR required the ADR-28 revision entry below (design §4.3 Q6), applied on 2026-12-27. What does not change: `outranksActionably` stays the **single candidate predicate** for trigger 2 and trigger 6, and D1/D2 of ADR-28 still cannot diverge on candidates. Reviewed against the rest of ADR-28:
- **ADR-28 D2** ("A suspended goal of tier *T* resolves only when no candidate *c* has `c.tier < T` and counts by D3"): still true as a necessary condition; this ADR adds a second necessary condition. When `holdsSuspension` is false, trigger 6 is exactly D2.
- **Required Invariant 2** (a tier 2–4 candidate with no eligible, available serving task never keeps a suspension parked): holds. The hold comes from the current goal's running execution, not from a candidate, and a non-actionable critical-need goal is `blocked` by Phase 4's completion/blockage pass before the hold check, so it holds nothing.
- **Tier 1 (ADR-28 D3, Required Invariant 3):** unchanged. A tier-1 candidate still counts for trigger 2 and interrupts the critical-need goal, which leaves the current slot and ends the hold; it still holds any suspension by D2. Covered by the predicate-level unit test T1 (design §6 item 1).
- **Required Invariant 4** and ADR-28 D4, D6: unchanged (no new snapshot read, no state, v9, same-build replay only).

**Scope.** Only `criticalNeed` goals. The same silent overwrite by `resumeSuspended` of an active `lowNeed` or `voluntary` current goal is **outside** this ADR (design §2.1, §4.3 Q2/Q7).

## ADR-28 revision entry (applied to ADR-28 on 2026-12-27; the draft text is kept below)

The Human accepted this ADR and Q6's default (design §4.3), so the entry was added to ADR-28 with the date filled in and one sentence added saying that the rule is not yet implemented. The draft, as written before acceptance:

> - **<date of acceptance>:** amended by ADR-30 (issue #199). Trigger 6 (suspension resolution) gains one **current-goal precondition**: while the current goal is a `criticalNeed` goal that is `active` with a non-null `inProgress` execution for its key, the suspended goal does not resolve. Required Invariant 1 now reads: "D1 and D2 are evaluated by one **candidate** predicate (`outranksActionably`); no other call site decides interruption, and the only other input to suspension resolution is ADR-30's current-goal hold." D5's last sentence now reads: "Trigger 6 uses the same candidate test, after ADR-30's hold." D1, D3, D4, D6 and Required Invariants 2–4 are unchanged; D2 is unchanged when ADR-30's hold is false. The Neutral/Deferred entry for #199 points to ADR-30.

The earlier recommendation (apply this entry in the same PR that sets this ADR to Accepted, rather than leaving the conflict recorded only here) was followed: both changes are made together on the PR #205 branch.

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

ChatGPT review of `design/critical-need-resume.md` and this ADR → Human decision on design §4.3 Q1–Q7 (Q6: the ADR-28 revision entry above) → Status Accepted, with the ADR-28 revision entry applied if Q6's default is chosen → code PR (after #196, per work order), carrying the decision-loop amendment text from design §4.2.

State on 2026-12-27:
- **Done:** Human decision on Q1–Q7 (2026-12-26); Status Accepted and the ADR-28 revision entry applied (2026-12-27). Review rounds by the MPT Reviewer are recorded in design §9–§12; this ADR does not record a separate ChatGPT verdict.
- **Not done:** independent review of this acceptance change; merge of PR #205; the code PR (its own separate approval), with the decision-loop amendment; any test of this behaviour.

State on 2026-12-28:
- **Done:** PR #205 is merged (`99182dd`); the behaviour and the decision-loop amendment are committed on the local branch `impl/199-critical-need-resume` (`fcb926b`) with tests and measurements (design §15).
- **Not done:** push, code PR, merge, closing #199; tsc and Vitest (M8 **BLOCKED**); 28-day runs; review of the results; the owner's decision on the work-time effect (Q4).

## Decision log

- **2026-12-26 04:15 ICT, project owner (relayed by Jarvis to MPT Manager; work order D-199-R5):** "#199 เลือก R-A critical need only, Q1–Q7 ตามข้อเสนอ: ไม่ขยาย R-B/เพิ่ม tuning/state, measure work-time effect before decision, ADR30 stays Proposed until exact PR separately approved; record proposed ADR28 amendment but do not edit Accepted ADR28 or accept ADR30 yet; separate lowNeed issue only if later authorized." Also: "#196 ต้องทำ implementation ก่อน #199 หลังอนุมัติแยกอีกครั้ง."
  - Recorded: option A (critical-need goals only) and design §4.3 Q1–Q7 defaults are chosen; no widening to option B, no new tuning or state.
  - **Status stays Proposed.** This ADR is not accepted; it can become Accepted only with an exact PR approved separately by the owner.
  - The ADR-28 revision entry above stays a **proposed amendment**; ADR-28 (Accepted) is not edited.
  - The work-time effect of full critical sleeps (Consequences) must be measured before the next decision; no measurement exists yet.
  - No issue is opened for the lowNeed/voluntary overwrite unless later authorized.
  - No implementation exists; M8 (design §5.4) stays BLOCKED; #199 code follows #196's implementation, after its own separate approval.
- **2026-12-27 06:50 ICT, project owner (work order D-199-ADR30-ACCEPT):** "อนุมัติรับ ADR-30 และแก้เอกสาร ADR-28 ให้ทีมตรวจซ้ำ (แนะนำ)"
  - **Status is Accepted** (design only). The ADR-28 revision entry is applied. The 2026-12-26 lines above that say Proposed or not edited are history.
  - Not merged, not implemented, not tested. #199 code needs its own separate approval; the `decision-loop.md` amendment waits for the code PR.
  - The work-time effect (Q4) is still not measured; it is measured in the code phase and brought back to the owner before the next decision.
  - lowNeed/voluntary stays out of scope; no issue is opened (Q7).
  - Since the 2026-12-26 entry, #196 is implemented and merged (`f9d11bc`) and design §5.4 re-measure point 1 is done, with M8 supported by CI evidence (design §13).
- **2026-12-28, implementation record (work orders D-199-IMPLEMENT and D-199-IMPLEMENT-R2; approvals relayed by MPT Manager; not a new design decision):**
  - R-A is implemented in `fcb926b4a23455257a8f8eeaa72fecec9f5623fc` on the local branch `impl/199-critical-need-resume`, after base measurements in `3c94a9cc67c3e32b2caf28f8b20722e0920aaf88`. **Not pushed, not merged.** D1–D5, Scope and Options are unchanged.
  - Measured (design §15): M1–M7 and M9 meet their gate or are reported; **M8 BLOCKED** (tsc and Vitest not run), so Gate C2 is not passed in full. #170 seed 26 meets all four requirements with a new scene.
  - Q4: work time goes down, food runs out sooner in all eight configurations, M1 at 8 colonists seed 17 rises .146 → .229 (limit .25), M4b-2 total 0 → 2 (reported only). **The owner decides**; no decision is recorded.
  - No Reviewer or owner acceptance of these results is recorded.
  - The 2026-12-26 and 2026-12-27 lines that say not implemented or not tested are history.
