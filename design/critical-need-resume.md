# Design — A Critical-Need Goal Runs to Satisfaction Before the Parked Goal Resumes (#199)

**Version:** 0.4.0 (for review; v0.3.4 + implementation and re-measure point 2 record, §15 — v0.4.0 adds §15, a new current-state header and one history line, which shift later line numbers; v0.3.4 = v0.3.3 + owner acceptance of ADR-30 and the ADR-28 amendment on 2026-12-27, §14 — v0.3.4 adds §14, a current-state header and short update notes, which shift later line numbers; v0.3.3 = v0.3.2 + §5.4 re-measure point 1 run on `main` `f9d11bc` after #196, §13 — v0.3.3 adds §13 and short update notes in the header, §4.4, §5.4 plan item 1 and §12, which shift later line numbers by a few lines; line numbers quoted in §9–§12 are those of their own versions; v0.3.2 = v0.3.1 + owner decision of 2026-12-26 04:15 ICT recorded in §4.4 and MPT Reviewer round 4 P3 recorded as non-blocking limits, §12 — v0.3.2 adds §4.4 and §12, so line numbers quoted in §9–§11 refer to v0.3.1 and are shifted below line 154; v0.3.0 + MPT Reviewer round 3 P3 fixes, §11; v0.2.0 + round 2 fixes, §10; round 1 fixes, §9)
**Phase:** Phase 3 — Stage 3 (critical-edge oscillation)
**Status:** Design accepted; implemented in a local branch only. **Current (v0.4.0, 2026-12-28):** R-A is implemented in commit `fcb926b` on the local branch `impl/199-critical-need-resume` and re-measured (§15; F3 re-measured at Phase 4 as §6 defines it, §15.2). It is **not pushed and not merged**; Gate C2 M8 is **BLOCKED** (tsc and Vitest not run); the Q4 work-time effect is measured and **awaits the owner's decision**; no Reviewer or owner acceptance of the results is recorded. The notes that follow are **history** and state the position at their own version.
**History, v0.3.4 (2026-12-27):** ADR-30 (R-A) is **Accepted** and its amendment is applied to ADR-28 (§14). PR #205 is **not merged**; #199 implementation is **not started** and needs its own separate approval; R-A has **not been tested** and its work-time effect is not measured. No code is approved by this document. The two notes that follow, v0.3.2 and v0.3.3, are **history**: they state the position at their own version.
**History, v0.3.2:** the owner chose R-A (critical need only) and Q1–Q7 as proposed in §4.3 on 2026-12-26 04:15 ICT (§4.4). That is a design decision, not an implementation: R-A is **not implemented and not measured**, ADR-30 stays **Proposed** until an exact PR is separately approved, ADR-28 is not edited, M8 stays **BLOCKED**, and #196 implementation comes before #199 after a separate approval. No code is approved by this document.
**History, v0.3.3:** #196 is merged (`main` `f9d11bc`, PR #206) and merged into this branch; §5.4 re-measure **point 1 is done** (§13): all 8 harness and 8 determinism runs on `f9d11bc` are identical to `74965bf` except wall-clock time, every Gate C2 row is met as before, and M8 is now supported by CI run 51973286220 at `f9d11bc` (tsc + Vitest success; CI evidence, not a local run). Point 2 (after #199 code) is not done; #199 code still needs its own approval.
**Author:** MPT Developer (OpenBot), work orders D-199, D-199-R2, D-199-R3, D-199-R4, D-199-R5, D-199-POST196-BASELINE, D-199-ADR30-ACCEPT, D-199-IMPLEMENT, D-199-IMPLEMENT-R2 and D-199-IMPLEMENT-R3
**Tracks:** GitHub issue #199, PR #205; record of the rule: ADR-30 (Accepted 2026-12-27), which amends ADR-28. Related: #193 / ADR-28 (merged as #201, where this pattern was noticed: `design/blocked-candidate-interruption.md` §5.4, §9), #176 (C2 merged as #202 — not touched here), #196 (separate design, holds ADR number 0029).
**Authority (treated as authoritative):** ADR-01 (priority resolution; "Low: colonist continues current task but seeks satisfaction at next available opportunity"; "Critical: colonist overrides shift assignment and immediately seeks satisfaction"; tier 1 override, no exceptions), ADR-02 (condition-triggered, never clock-triggered), ADR-28 (D1 interruption and D2 suspension resolution use the same actionability predicate; D3 tier-1 exception; D6 no state, v9 unchanged, same-build replay only; amended by ADR-30 on 2026-12-27, §14), ADR-30 (Accepted 2026-12-27), `design/decision-loop.md` v0.2.0 §2 trigger 6 and §10, `design/goal-system.md` (Interrupted = suspend, not destroy; Risk 3), `design/needs-system.md` P3.

**Traceability rule:** every claim about current code was read in the named file on `main` `74965bf52500613fb3e772b355b9851e0d3eae1f`, in the worktree `wt-design-199`. Every number comes from local runs of that same commit with the existing #177 harness (`prototype/src/testing/colonyHealth.ts`) or, for §5.4, with `_evidence-199/c2-harness.script.ts` / `determinism.script.ts` (read-only use of `prototype/src`); raw output is in `_evidence-199/` (§5). Nothing in §4 has been implemented or run; §4 effects are reasoning, marked as such.

---

## 1. Problem

A colonist whose hunger or rest drops below the critical threshold during the work period interrupts work (tier 3) with a `criticalNeed` goal (tier 2), parking work in the suspension slot. One or two ticks of eating or sleeping lift the need just above the critical threshold. From that tick the only remaining candidate for that need is `lowNeed` (tier 4), which does not outrank tier-3 work, so trigger 6 fires (`suspensionResolved`) and work resumes. The meal or sleep is dropped far below its satisfaction point; the need decays back under the threshold a few ticks later and the cycle repeats.

Issue #199 acceptance: the rule is written down; a critical-need goal is not ended merely by the need crossing back over the threshold; the full suite passes.

## 2. How the code behaves today (read from code, `74965bf`)

| Element | Where | What it does |
|---|---|---|
| Tiers | `prototype/src/config/constants.ts` `GOAL_SOURCE_TIER` | survivalCondition 1, criticalNeed 2, shiftAssignment 3, lowNeed 4, voluntary 5 |
| Thresholds | `prototype/src/config/tuning.ts:26-28` | hunger low 0.4, critical 0.12, satisfactionPoint 0.85, restore 0.02/tick, decay 0.0011/tick; rest low 0.35, critical 0.1, satisfactionPoint 0.9, restore 0.004/tick, decay 0.0008/tick |
| Predicates | `prototype/src/colonist/needs.ts:111,121,132` | `isLow` level < low; `isCritical` level < critical; `isSatisfied` level ≥ satisfactionPoint — its doc comment names it the completion criterion (decision-loop §10) and the satisfaction point sitting above low as ADR-17 D3's structural hysteresis |
| Tier-1 candidates | `prototype/src/decision/goals.ts:49-51` | `generateSurvivalCandidates` returns `[]`: tier 1 is unreachable through `tick()` today |
| Critical-need candidates | `goals.ts:54-69` | one `criticalNeed:<need>` per biological need that `isCritical` |
| Low-need candidates | `goals.ts:97-117` | `lowNeed:<need>` only when low **and not critical** — so the same need moves from tier 2 to tier 4 the tick it leaves critical |
| Completion | `prototype/src/task/tasks.ts:230-255` `isTaskComplete` | `eatAtFoodStation` complete at hunger `isSatisfied`; `restAtBunk` at rest `isSatisfied`; `workAtWorkstation` when the period is no longer `work` |
| Interruption / resolution predicate | `prototype/src/decision/decide.ts:113-125` `outranksActionably` | true if some candidate has tier < the given tier and is tier 1 or actionable |
| Phase 4 completion / blockage | `prototype/src/simulation/tick.ts:728-755` | completion → `completion` event, `completeGoal`, trigger; blocked → `blockage`, `executionAborted`, goal becomes `blocked`, trigger |
| Phase 4 interruption / trigger 6 | `tick.ts:793-829` | interruption: `outranksActionably(…, currentGoal.tier)`; trigger 6: if not interrupted and a goal is suspended and **no** candidate outranks the suspended goal's tier → `suspensionResolved`. **The test never looks at the current goal.** |
| Phase 5 resume | `tick.ts:900-939`, `resumeSuspended` `tick.ts:528-560` | replaces `currentGoal` and `execution` with the resumed pair |
| Suspension slot | `suspendCurrentGoal` `tick.ts:473-500` | one slot; an already-suspended goal is dropped with `suspensionOverflow` |

### 2.1 Cases

| # | Case | Today (read from code) | Evidence |
|---|---|---|---|
| a | Critical hunger interrupts work | meal runs while hunger < 0.12; at ≥ 0.12 the candidate is tier-4 `lowNeed:hunger`, trigger 6 fires, work resumes; hunger ≈ 0.12–0.14, far below 0.85 | S2 asserts exactly this and marks it "Unchanged by #193 (issue #199)" (`prototype/src/simulation/blockedInterruption.test.ts:93-100`) |
| b | Critical rest interrupts work | same mechanism; rest restores at 0.004/tick so it leaves 0.1 within about one tick and work resumes | §5 proxy: critical-rest commits 6–17 per colonist per fed day against exactly 1.00 `restAtBunk` completion per colonist per day |
| c | Tier 1 | never generated (`goals.ts:49-51`); under ADR-28 D3 a tier-1 candidate always counts for interruption and holds any suspension | `outranksActionably` unit test, `blockedInterruption.test.ts:158-161` |
| d | Interrupting goal blocked (food runs out mid-meal) | Phase 4 marks the goal `blocked` and aborts the execution; trigger 6 fires because the critical-hunger candidate is not actionable (ADR-28 D2); work resumes with its progress | S3, `blockedInterruption.test.ts:103-117` |
| e | Interrupting goal completes | `completion` + `completeGoal`; next trigger 6 check resumes the parked goal if nothing outranks it | `tick.ts:735-742` |
| f | Resume replaces an **active** current goal | `resumeSuspended` overwrites the eating/sleeping goal and its in-progress execution; no `completion`, `executionInterrupted`, `executionAborted` or abandon event is emitted for them | `tick.ts:917-921`, `528-560` (read from code; S2 only asserts the resume side) |

Case (f) is a second finding: in case (a)/(b) the critical-need goal and its execution leave the trace silently. Any rule that resumes only after (d) or (e) removes this for critical-need goals, because both (d) and (e) already emit their own events.

**Out of #199 scope (v0.2.0, review P2-4):** `resumeSuspended` (`tick.ts:528-560`) overwrites *whatever* goal is active in the current slot, not only critical-need goals. The same silent overwrite therefore also happens when a **`lowNeed`** goal (tier 4) that interrupted a **`voluntary`** goal (tier 5) is still running when its need leaves "low" (the meal ends at 0.4 instead of 0.85), and when a **`voluntary`** or `lowNeed` goal adopted after the interrupting goal completed is still active when trigger 6 fires (read from code; not measured). R-A does not change either case, and this document does not claim to fix them. Widening the rule to them is R-B (§4) or a separate issue — **ต้องให้บอสตัดสิน (Human decides)**; no issue is opened by this work order.

### 2.2 What the documents say

- **ADR-01:** Critical → "overrides shift assignment and **immediately seeks satisfaction**". "Satisfaction" for a need goal is defined in decision-loop §10 (line 233): need goals complete "when the need is restored past its satisfaction point". Ending at the critical threshold is not satisfaction in that sense.
- **decision-loop §2 trigger 6 (line 64):** "Resolution of the condition that caused a suspension … no candidate of a higher tier than the suspended goal remains that is actionable or tier 1 (the same test as trigger 2, ADR-28)." The code follows this text literally. The text is what lets the meal end early: "the condition that caused the suspension" is read as "a higher-tier candidate exists", not as "the higher-priority goal is still being pursued".
- **ADR-28:** D2 makes trigger 6 use the same predicate as trigger 2 so the two cannot diverge; its Neutral/Deferred section names this oscillation as separate (#199). Options B (edge-triggered, needs state) and C (retry pacing, needs tuning/clock) were rejected there for adding state or tuning.
- **goal-system Risk 3:** oscillation reads as indecision; stickiness is the mitigation. Today's pattern is exactly that risk.

## 3. Constraints for any rule

1. Keep ADR-28 D1/D2: a blocked tier 2–4 candidate neither interrupts nor holds a suspension (S1, S3, S4a–S4c must pass unchanged).
2. Keep ADR-28 D3: a tier-1 candidate always interrupts and always holds.
3. Case (d) must still resume the parked goal (S3).
4. Prefer no new tuning, no new state, no save-format change (work order; ADR-28 D6). Any option that needs one is marked **ต้องให้บอสตัดสิน (Human decides)** and is not chosen here.
5. ADR-02: no clock-based trigger.
6. Low-need behaviour (tier 4 interrupting tier 5) is out of #199 scope unless the Human widens it.

## 4. Options

### R-A — A critical-need goal holds the suspension until it completes or is blocked (recommended for review; chosen by the owner 2026-12-26, §4.4; not implemented)

Trigger 6 gets one precondition about the current goal. The suspension is **held** (trigger 6 does not fire) only while the colonist's current goal is a critical-need goal that is **actionably active with an execution running**, defined exactly as (v0.2.0, review P2-1):

```
holdsSuspension(rt) =
     rt.colonist.currentGoal !== null
  && rt.colonist.currentGoal.source === "criticalNeed"
  && rt.colonist.currentGoal.status === "active"
  && rt.execution !== null
  && rt.execution.status === "inProgress"
  && rt.execution.goalKey === rt.colonist.currentGoal.key
```

evaluated in Phase 4's interruption/suspension block (`tick.ts:793-829`), i.e. **after** Phase 4's completion/blockage pass (`tick.ts:728-755`). When `holdsSuspension` is false, trigger 6 is exactly today's ADR-28 D2 test (`tick.ts:819-827`), unchanged.

**Why "actionably active" needs no second query.** Phase 4's first pass, for every colonist with an `inProgress` execution and an `active` goal, either completes it (`isTaskComplete` → goal `completed`) or calls `resolveTask` on the structural snapshot and, if blocked, marks the goal `blocked` and aborts the execution (`tick.ts:735-750`). So by the time `holdsSuspension` is read, an `active` critical-need goal with an `inProgress` execution has passed `resolveTask` on this tick's structural snapshot — the same snapshot ADR-28 D4 uses. The code PR must keep that order (hold check after the completion/blockage pass) and test it (§6 item 1, H2/F2).

**Each current-goal shape, explicitly:**

| Current slot at the hold check | Reachable how | `holdsSuspension` | What trigger 6 does |
|---|---|---|---|
| `criticalNeed`, `active`, execution `inProgress` (same key) | normal case (a)/(b) | **true** | does not fire; parked goal stays parked (`suspensionResolved` not emitted) |
| `criticalNeed`, `active`, **execution `null`** | not produced by `tick()` for a critical-need goal (it is adopted with an execution or becomes `blocked`, `tick.ts:503-518`), but **valid state**: `validateSimulationState` checks goal/execution agreement only when an execution exists (`tick.ts:298-323`), and `deserialize` runs that validator (`serialization.ts:878`), so a hand-edited v9 save with this shape loads | **false** | today's ADR-28 test. Holding here would never end: with no execution, Phase 4 never completes or blocks the goal, and Phase 5 commitment stickiness (`tick.ts:912`) keeps the active goal without re-deciding — the suspension would be stuck. Hence the explicit `execution !== null` clause. |
| `criticalNeed`, `blocked` (food ran out mid-meal) | Phase 4 blockage (`tick.ts:743-750`), or adoption blocked | **false** | today's ADR-28 test → case (d), S3 unchanged |
| `criticalNeed`, `completed` (need reached its satisfaction point) | Phase 4 completion (`tick.ts:735-741`) — the **same tick** the hold check runs | **false** | today's ADR-28 test → case (e); the parked goal resumes on that tick if nothing outranks it |
| any other source (`survivalCondition`, `shiftAssignment`, `lowNeed`, `voluntary`), any status | — | **false** | today's ADR-28 test, unchanged (lowNeed/voluntary overwrite stays out of scope, §2.1) |
| no current goal | — | **false** | unchanged |

**The hold cannot be stuck.** It ends on the first tick where any clause turns false. Given an `inProgress` execution, Phase 4 ends the goal on every tick by completion or blockage, or the execution keeps progressing: `eatAtFoodStation` restores hunger at 0.02/tick against 0.0011 decay, `restAtBunk` rest at 0.004 against 0.0008 (`tuning.ts:26-28`), so the satisfaction point is reached in at most ⌈(0.85 − 0.12)/(0.02 − 0.0011)⌉ = 39 ticks (hunger) and ⌈(0.9 − 0.1)/(0.004 − 0.0008)⌉ = 250 ticks (rest) from the critical threshold (arithmetic from tuning, not run; the bound assumes decay still applies while restoring, which is the slower case). A tier-1 candidate (ADR-28 D3) interrupts the critical-need goal through trigger 2, which leaves the current slot and therefore the hold. §6 items 1 (F2, F3) test this.

- **Inputs:** `currentGoal.status`, `currentGoal.source`, `currentGoal.key`, `execution.status`, `execution.goalKey` — all already in state. No new field, no new tuning, no save change (v9 unchanged), no new event kind.
- **ADR-01:** matches "immediately seeks satisfaction" + decision-loop §10.
- **ADR-28 (re-checked v0.2.0):** D1 untouched; D2 keeps its predicate, R-A only adds a precondition about the current goal; D3 unchanged (a tier-1 candidate still interrupts the critical goal through trigger 2, and with the slot already used, `suspendCurrentGoal`'s existing overflow rule applies — unchanged); D4 unchanged (no new snapshot read); D6 unchanged (no state, v9, same-build replay only). Required Invariant 2 ("a tier 2–4 candidate with no eligible, available serving task never … keeps a suspension parked") still holds: the hold comes from the current goal's running execution, and a non-actionable critical-need goal is `blocked` by Phase 4 before the hold check, so it holds nothing. **Required Invariant 1** ("D1 and D2 are evaluated by one predicate; no other call site decides interruption or suspension resolution", ADR-28 line 52): **R-A conflicts with its literal text** (v0.3.0, review round 2). `holdsSuspension` is a second condition, outside `outranksActionably`, that decides suspension resolution; ADR-28 D5's "Trigger 6 uses the same test" (line 44) also stops being the whole rule. R-A is therefore an **amendment of ADR-28** that adds a current-goal precondition to trigger 6, while `outranksActionably` stays the single candidate predicate. ADR-30 D5 says so and drafts the ADR-28 revision entry (ADR-30, "Proposed ADR-28 revision entry"; not applied, ADR-28 unchanged) — **ต้องให้บอสตัดสิน** (§4.3 Q6).
- **ADR-01 (re-checked v0.2.0):** "Critical: colonist overrides shift assignment and immediately seeks satisfaction" and "the higher-priority tier wins unconditionally" (`design/architecture-decision-set.md` ADR-01, Tier 2 and Collision handling) support running the critical meal/sleep to its satisfaction point. ADR-01's "Low: colonist continues current task but seeks satisfaction at next available opportunity" is the low-need rule, which R-A does not touch.
- **Case (f):** for critical-need goals the silent drop disappears; the resume follows a `completion` or `blockage` event.
- **Shift end while eating/sleeping:** the parked work goal waits; when the critical goal completes, work resumes and Phase 4 completes it on the next tick because the period is no longer `work` (`tasks.ts` `isTaskComplete`). Same mechanism as today, possibly one resume→complete pair later.
- **Scope:** only goals whose source is `criticalNeed`; lowNeed and voluntary behaviour unchanged.
- **Expected effect (reasoning, not measured):** one long meal (≈ 37–39 ticks from 0.12 to 0.85) and one long sleep (≈ 200–250 ticks from 0.1 to 0.9, depending on whether decay also applies while resting) instead of many 1–2-tick ones. Work time lost per critical sleep is then a large share of the 480-tick work period. This is ADR-01's stated meaning of critical, and needs-system Risk 3 ("Biological overrides erode the shift baseline") already says critical overrides should be exceptional under a reasonable policy — but the shift-baseline effect must be measured in the code phase (§6), and the Human should know it before accepting.

**Update v0.3.4:** R-A is the Accepted rule in ADR-30, and the ADR-28 revision entry that the ADR-28 bullet above calls "not applied" is applied (§14). R-A is still not implemented or measured.

### R-B — Generic form: an active current goal of a higher tier than the suspended goal holds the suspension

Trigger 6 also requires that the current goal is not an active goal with `tier < suspendedGoal.tier`. Same inputs, no state, no tuning. Equivalent to R-A for case (a)/(b), but it also changes **tier 4 interrupting tier 5** (a low-need meal in free time would run to 0.85 instead of ending when the need leaves "low"), and any future tier-3 → tier-5 case. More "systems over scripts" (no source-specific check), but it widens behaviour beyond #199 → **ต้องให้บอสตัดสิน** whether the widening is wanted. Not recommended as the first step.

### R-C — Hysteresis exit point for critical (a second threshold)

The critical-need candidate stays generated until the need rises above a new "critical exit" level. Needs a new tuning value per biological need (or reuse of `low`, which changes the meaning of `low`). **ต้องให้บอสตัดสิน** (new tuning). Also leaves the goal ending short of satisfaction, so it does not meet ADR-01/§10 as read in §2.2.

### R-D — Remember "adopted while critical" on the goal or colonist

Store a flag and hold the suspension while it is set. New state → save-format change right after v9. **ต้องให้บอสตัดสิน**. ADR-28 rejected the same kind of state for Option B.

### R-E — Do nothing

Leaves #199's acceptance unmet and the case (f) silent drop in place.

### 4.1 Comparison

| Option | New tuning | New state / save change | Matches ADR-01 "satisfaction" | Keeps ADR-28 D1–D3 | Scope beyond critical |
|---|---|---|---|---|---|
| R-A | — | — | ✓ | ✓ | — |
| R-B | — | — | ✓ | ✓ | ✓ |
| R-C | ✓ | — | — | ✓ | — |
| R-D | — | ✓ | ✓ | ✓ | — |
| R-E | — | — | — | ✓ | — |

### 4.2 Proposed decision-loop amendment (text only — `design/decision-loop.md` is not edited here)

Tier 3 change (`ai-studio/governance/change-management.md`): v0.2.0 → v0.3.0, after ADR-30 is Accepted, in the code PR.

- §2 trigger 6, proposed: "Resolution of the condition that caused a suspension (re-decision with the suspended goal as default candidate) — the current goal is not a critical-need goal that is active with its execution in progress (it has completed at its satisfaction point, is blocked, or has no execution), **and** no candidate of a higher tier than the suspended goal remains that is actionable or tier 1 (the same test as trigger 2, ADR-28). A critical-need goal is never ended by its need merely leaving the critical band (ADR-30)."
- §10, add one sentence: "A critical-need goal that interrupted another goal completes at its satisfaction point like any need goal; the interrupted goal resumes after that completion or after the critical-need goal is blocked (ADR-30)."

**Update v0.3.4:** ADR-30 is now Accepted. This `decision-loop.md` amendment is **still pending the code PR**; the file is not edited.

### 4.3 Decisions for the Human

| # | Question | Default proposed here |
|---|---|---|
| Q1 | Accept R-A (critical-need goals only) as the #199 rule? | R-A |
| Q2 | Widen to R-B (also tier-4 low-need goals)? | No, keep #199 crisis-only |
| Q3 | R-C or R-D (new tuning / new state)? | No |
| Q4 | Accept the work-time effect of full sleeps mid-shift (§4 R-A), to be measured in the code phase? | Measure first, then decide |
| Q5 | ADR-30 (Proposed in this branch) as the record of the rule? | Yes |
| Q6 | R-A conflicts with the literal text of ADR-28 Required Invariant 1 (ADR-28 line 52, §4 R-A). Amend ADR-28 with the revision entry drafted in ADR-30 (current-goal precondition on trigger 6; `outranksActionably` stays the single candidate predicate; D2, Invariant 2 and tier 1 reviewed in ADR-30 D5)? | Yes: apply the ADR-28 revision entry in the PR that accepts ADR-30 (proposal; v0.2.0's "addition, not an amendment" default is withdrawn) |
| Q7 | The lowNeed/voluntary silent overwrite (§2.1, out of scope): separate issue, R-B, or leave? | Separate issue, opened by the Human if wanted |

The "Default proposed here" column is the v0.3.1 text, kept as history; the owner's answer is §4.4.

**Update v0.3.4:** for Q5 and Q6 the later decision is §14: ADR-30 is Accepted and the ADR-28 revision entry is applied.

### 4.4 Owner decision log (v0.3.2, work order D-199-R5)

**2026-12-26 04:15 ICT, project owner (relayed by Jarvis to MPT Manager).** The #199 part, verbatim:

> "#199 เลือก R-A critical need only, Q1–Q7 ตามข้อเสนอ: ไม่ขยาย R-B/เพิ่ม tuning/state, measure work-time effect before decision, ADR30 stays Proposed until exact PR separately approved; record proposed ADR28 amendment but do not edit Accepted ADR28 or accept ADR30 yet; separate lowNeed issue only if later authorized."

and, for order: "#196 ต้องทำ implementation ก่อน #199 หลังอนุมัติแยกอีกครั้ง."

What this means for this document:

| # | Owner's answer | Consequence here |
|---|---|---|
| Q1 | R-A, critical-need goals only | R-A is the chosen #199 rule (design decision only; not implemented, not run) |
| Q2 | Do not widen to R-B | lowNeed/voluntary behaviour unchanged (§2.1, constraint 6) |
| Q3 | No R-C / R-D; no new tuning or state | no tuning value, state field or save change (v9 unchanged) |
| Q4 | Measure the work-time effect before deciding | the §4 R-A work-time effect stays **reasoning, not measured**; it is measured in the code phase (§6 item 6) and brought back to the owner before the next decision |
| Q5 | ADR-30 is the record of the rule, but stays **Proposed** | ADR-30 is not accepted; it can move to Accepted only with an exact PR that the owner approves separately |
| Q6 | Record the proposed ADR-28 amendment; do not edit Accepted ADR-28 | the revision entry stays a **draft in ADR-30** ("Proposed ADR-28 revision entry"); ADR-28 is not edited in this branch |
| Q7 | Separate lowNeed issue only if later authorized | no issue is opened by this work |

Still **not** done or approved: any `prototype/` code, the S2 test change (§6 item 2), the decision-loop amendment (§4.2), the re-measure runs (§5.4), Vitest (M8 **BLOCKED**), and Accepted status for ADR-30. #199 implementation waits for #196's implementation and then for its own separate approval.

**Update v0.3.3 (D-199-POST196-BASELINE):** #196's implementation is merged (`f9d11bc`, PR #206) and the §5.4 point-1 re-measure is done (§13, no difference from `74965bf`). Still not done or approved: any `prototype/` code for #199, the S2 test change, the decision-loop amendment, re-measure point 2, a local Vitest run, the ADR-28 revision entry and Accepted status for ADR-30. #199 code still needs its own separate approval.

**Update v0.3.4:** on 2026-12-27 the owner accepted ADR-30 and the ADR-28 amendment (§14). The table and the v0.3.3 note above are history for Q5, Q6 and the ADR status.

## 5. Baseline on `74965bf` (run)

### 5.1 Tests and types

| Check | Command (from `wt-design-199/prototype`) | Result | Raw file |
|---|---|---|---|
| Full suite | `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun test` (bun 1.5.0 runs the Vitest-style tests; the worktree has no `node_modules`) | 846 pass, 1 skip, 0 fail, 847 tests in 31 files, 23.67 s | `_evidence-199/bun-test-74965bf.txt` |
| #170 block | `bun test src/main.test.ts -t "#170" --reporter=junit …` | 5 pass, 0 fail; the block pins seed 26 (`main.test.ts:641`), formation tick 5709, decision tick 6720 | `_evidence-199/bun-test-170-74965bf.txt`, `…junit.xml` |
| tsc (as configured) | `node <clone>/prototype/node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` (TypeScript 5.9.3 from the clone) | exit 2: `TS2688 Cannot find type definition file for 'vitest/globals'` — only because the worktree has no `node_modules` | `_evidence-199/tsc-74965bf.txt` |
| tsc (type roots from clone) | same + `--typeRoots <clone>/prototype/node_modules` | exit 0, no errors | `_evidence-199/tsc-74965bf-typeroots.txt` |

D-199-R2 re-runs on the same commit (2026-12-25, foreground, one process at a time):

| Check | Command (from `wt-design-199/prototype`) | Result | Raw file |
|---|---|---|---|
| #170 block (run before any seed search; in time order it ran **after** the harness and determinism runs, 23:41:41 vs 23:20:04–23:41:38, `run-log-r2.txt:6-14`; the 23:19:52 run was a stdout-only trial, not kept) | `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun test src/main.test.ts -t "#170"` | 5 pass, 25 filtered out, 0 fail (seed 26 pinned at `main.test.ts:641`; seed search 1–50 **not** needed and not run) | `_evidence-199/r2-bun-test-170-74965bf.txt` |
| Gate C2 targeted tests | `… bun test src/simulation/conflictDetection.test.ts src/colonist/coolOff.test.ts src/simulation/coolOff.tick.test.ts` (plain, then `--reporter=junit --reporter-outfile=…` for test names) | 56 pass, 0 fail, 0 skipped (both runs) | `_evidence-199/r2-bun-test-c2-targeted-74965bf.txt`, `…junit.xml` |
| Full suite | `… bun test` | 846 pass, 1 skip, 0 fail, 847 tests in 31 files | `_evidence-199/r2-bun-test-full-74965bf.txt` |
| tsc | `node <clone>/prototype/node_modules/typescript/bin/tsc --noEmit -p tsconfig.json --typeRoots <clone>/prototype/node_modules` | exit 0, no output | `_evidence-199/r2-tsc-74965bf-typeroots.txt` |

Not run: `npm --prefix prototype test` with Vitest itself (no `node_modules` in the worktree; installing is outside the work order), `validate-workflow-pack.mjs`, `git diff --check` (run at commit time instead, §8).

### 5.2 Harness runs (14 days, #177 fixture roster, seeds 1, 2, 3, 17; 3 and 8 colonists)

Script: Appendix A (inline `bun -e`, nothing written besides the JSONL line). "Fed days" excludes the transition day. Proxy columns come from `finalState.eventLog`; day attribution uses `floor((tick − 1) / 1440)`, so a record on a day boundary may count one day off.

| colonists | seed | food-out tick (day) | fed days | critical rest commits /col/fed day | critical hunger commits /col/fed day | work interruptions /col/fed day | work resumptions /col/fed day | restAtBunk completions /col/fed day | food-out days: critical rest commits /col/day | food-out days: critical-need `blockage` events /col/day (raw key `blockCrit`; includes `decision.blockedCandidates`, Appendix A) | decisions 14 d | M1 d3–14 | M1a max day | M5 | Confrontations 14 d | hostile/fractured directions d14 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3 | 1 | 13397 (10) | 9 | 15.37 | 4.22 | 17.78 | 17.78 | 1.00 | 27.50 | 33.17 | 1324 | 0.028 | 0.333 | 0 | 1 | 0 |
| 3 | 2 | 12746 (9) | 8 | 16.58 | 4.04 | 18.29 | 18.29 | 1.00 | 24.13 | 28.53 | 1272 | 0.028 | 0.333 | 0 | 1 | 0 |
| 3 | 3 | 13620 (10) | 9 | 15.48 | 3.56 | 17.41 | 17.41 | 1.00 | 15.83 | 20.08 | 1153 | 0.028 | 0.333 | 0 | 1 | 0 |
| 3 | 17 | 12833 (9) | 8 | 17.29 | 3.75 | 19.33 | 19.33 | 1.00 | 25.27 | 29.53 | 1314 | 0.000 | 0.000 | 0 | 0 | 0 |
| 8 | 1 | 4947 (4) | 3 | 8.58 | 4.25 | 12.04 | 12.04 | 1.00 | 18.06 | 22.98 | 2597 | 0.188 | 0.625 | 0 | 18 | 2 |
| 8 | 2 | 5075 (4) | 3 | 6.13 | 5.83 | 10.04 | 10.04 | 1.00 | 21.86 | 26.56 | 2850 | 0.188 | 0.500 | 0 | 18 | 2 |
| 8 | 3 | 5069 (4) | 3 | 6.38 | 6.21 | 10.08 | 10.08 | 1.00 | 19.76 | 24.25 | 2652 | 0.188 | 0.375 | 0 | 18 | 2 |
| 8 | 17 | 5061 (4) | 3 | 7.79 | 5.04 | 11.13 | 11.13 | 1.00 | 21.94 | 26.51 | 2894 | 0.146 | 0.375 | 0 | 14 | 0 |

(Food-out day = 1-based day containing the tick = the harness's transition day: 10, 9, 10, 9 at 3 colonists; 4 at 8 colonists.)

v0.1.0 reported only M1, M1a, M5 and M6 here; the full Gate C2 baseline is §5.4 (v0.2.0).

**Determinism (run):** seed 1 was re-run in a second process at 3 and 8 colonists; final-save SHA-256 identical (`d08940b6…5a43`, `2fe4673d…dde1`; `_evidence-199/determinism-rerun-74965bf.jsonl`). The §5.4 harness (separate processes, D-199-R2) reproduced the final-save SHA-256 of all eight §5.2 runs exactly (`baseline-74965bf.jsonl` vs `c2-harness-74965bf.jsonl`). `checkColonyDeterminism` on all eight runs: §5.4 M7.

### 5.3 What the numbers say, and what they cannot

- Every work interruption in fed days is matched by exactly one `suspensionResolved` of `shiftAssignment:work` (columns equal in all 8 runs). Critical-rest commits are 6–17 per colonist per fed day while `restAtBunk` completes exactly once per colonist per day. That is the colony-wide signature of cases (b) and (f): critical sleeps almost never reach the satisfaction point.
- **Back-to-back re-decisions per colonist are not measurable with the existing harness.** `decision`, `higherPriorityCondition` and `suspensionResolved` events carry no colonist id (`tick.ts:183-228`), and `runColonyHealth` returns colony-wide counts. The §5.4 numbers of the #193 design (309 / 82 pre-food, 756 of 863 post-food) came from that spike's own per-colonist script on `ed5ec5b`; they are not comparable with the proxies above.
- Proposed method for the code phase (test-only, no `src` or save change): a test helper that steps `tick()` one tick at a time and, per colonist, records `(tick, currentGoal.key, currentGoal.adoptedAtTick)`; it counts (1) adoptions on the tick after the same colonist's previous adoption, split by key pair (e.g. `criticalNeed:rest → shiftAssignment:work`), and (2) critical-need goals that leave the current slot while `status === "active"` (case f). Run on the same seeds/sizes before and after the change on the same base commit. Adding a colonist id to the events would change the save content — **ต้องให้บอสตัดสิน**, not proposed.

### 5.4 Gate C2 baseline, complete (v0.2.0, review P1-3; run)

`74965bf` already contains #176 C1 and C2 (cool-off, PR #202), so this is the Gate C2 baseline **with the cool-off on**, which #199 must not degrade. Criteria are quoted from `design/confrontation-runaway-fix.md` §8 (line numbers on `74965bf`); Gate C2 line 277 says "M1a, M2, M3, M6–M9 as above, still met". Setup as §8: seeds 1, 2, 3, 17; 3 and 8 colonists; 14 days; #177 fixture roster.

**Sources.** *Harness* = `_evidence-199/c2-harness.script.ts`: steps the real `tick()` one tick at a time from `createColonyState` (as `runColonyHealth` does) and reads the events and the relationship store at the end of every tick; one JSON line per run in `_evidence-199/c2-harness-74965bf.jsonl`. *Targeted tests* = the existing unit/tick tests named by the criterion, `_evidence-199/r2-bun-test-c2-targeted-74965bf.{txt,junit.xml}` (re-run unchanged in D-199-R3: 56 pass, 0 fail, `r3-bun-test-c2-targeted-74965bf.txt`). *Suite* = §5.1.

**Classifier split and proof (v0.3.0, review round 2 N1).** The M2 / M3 / M4 / M4b-1 / M4b-2 classification is now a pure module, `_evidence-199/c2-classifier.ts` (no prototype import, no I/O), used by `_evidence-199/c2-harness-r3.script.ts`; the R2 script and its output are kept unchanged. Evidence, by kind:
- **Equivalence (natural, run):** the R3 harness on the same 8 runs (seeds 1, 2, 3, 17 × 3 and 8 colonists × 14 days) reproduces the R2 output field for field except three ignored fields (v0.3.1, review R3-B; `c2-equivalence.script.ts:18-23`): `wallMs` (wall-clock time, differs on every run), `harness` (an R3-only label, `"r3"`, that the R2 output does not have) and `C2.M2_detail` (an R3-only addition, the per-event list behind `M2_harness_sameP_within_W`; R2 has the count only) — final-save SHA-256 and every other C2 count and detail identical in 8/8 (`c2-equivalence.script.ts` → `r3-c2-equivalence.jsonl`, `differing: 0`; runs in `r3-c2-harness-74965bf.jsonl`). **Scope (v0.3.1, review R3-C):** in these 8 runs every Confrontation is the first on its pair and no pair-direction qualifies for M4, so this natural equivalence covers the first-Confrontation path, M3 and the colony counts only; the repeat-Confrontation branch (M2, M4b-1, M4b-2) and the M4 supplement are never reached by it. Their equality with R2 rests on reading the code (classifier vs `c2-harness.script.ts:69-127`) and on the synthetic fixtures below — not on natural runs.
- **Fixtures (SYNTHETIC, run):** 31 hand-built cases with the real constants (W 4,320; Q + 60/r 3,720; −40; EPS 1e-9), 8 positive / 9 negative / 14 boundary, **31/31 pass** (`c2-classifier-fixtures.script.ts` → `r3-classifier-fixtures-synthetic.jsonl`). M2: Δ = W − 1 counted, Δ = W not, first Confrontation neither, pair key order-free. M4b: recovery at the end of the previous Confrontation's tick → M4b-2; recovery seen only at the current Confrontation's tick → M4b-1; −40 exactly recovers, −40 − 1e-12 does not; one direction is not recovery; friction declines counted, `responderNotInRoster` not. M3: event at lastAboveTick excluded, roster decline not negative, new pair already < −40 is an entry, −40 is not. M4: 3,719 not examined, 3,720 examined; −40 − 1e-10 examined but within EPS, −40 − 1e-8 violation; event in (anchor, t] stops it, event at the anchor does not; null anchor skipped. **v0.3.1 (review R3-D):** 4 more synthetic cases in `c2-classifier-fixtures-r4.script.ts` (the 31 copied verbatim + 4; the R3 script and its output are unchanged) → `r4-classifier-fixtures-synthetic.jsonl`, **35/35 pass** (9 positive / 11 negative / 15 boundary), the 31 old lines byte-identical to `r3-classifier-fixtures-synthetic.jsonl` (31/31), `run-log-r4.txt`: (1) a friction decline (`relationshipGate`) in (anchor, t] stops M4, as a Confrontation does; (2) a `responderNotInterruptible` decline (`tick.ts:1114,1124`) is a negative event for M3 and is counted in `declinesSincePrev`; (3) `expired` (`timeout`, `tick.ts:1071`) and `cancelled` (`initiatorUnavailable`, `tick.ts:1081`) are not negative events — they neither explain an M3 entry nor stop M4; (4) one repeat Confrontation within W after recovery counts as both M2 and M4b-2 (the classes are not exclusive). `c2-classifier.ts` unchanged. **Limit (v0.3.2, review R4-A, non-blocking):** all of these fixtures are **synthetic** event lists fed to the classifier. Cases (2) and (3) only show that the classifier handles the reason names `responderNotInterruptible`, `timeout` and `initiatorUnavailable` as stated; the `tick.ts` line numbers next to them are where the code was read, and the fixtures do **not** prove that `tick()` actually emits those events in a run, or with that shape. The natural runs do not settle it either: the §5.4 offer table counts friction declines without splitting them by reason, and shows 0 expiries; no natural run was checked for these exact paths. **Label note (v0.3.2, review R4-C, non-blocking):** case `R4-M3-M4b1-responderNotInterruptible-is-friction` is tagged `kind: "negative"` in the script and the jsonl, but it asserts positive counts (`M4b1: 1`, `M3_hostileEntries: 1`, `declinesSincePrev: 1`; `r4-classifier-fixtures-synthetic.jsonl:33`). The tag was meant as "a negative event for M3", not "a case expecting no count". The pass/fail result is unaffected; only a reading of the 9 / 11 / 15 split by kind is off (read it as 10 positive-asserting / 10 negative / 15 boundary). The jsonl and the script are raw evidence and are not changed.
- **28 days (NATURAL, partial run):** 3 colonists × seeds 1, 2, 3, 17 × 28 days completed (`r3-c2-harness-28d-natural-74965bf.jsonl`, 4 lines): no throw, Confrontations 2 / 3 / 3 / 3, **every one the first on its pair** (M2 0, M4b-1 0, M4b-2 0), M3 entries without negative event 0, M4 qualifying ticks 0. The 8-colonist 28-day runs were **not** completed (stopped, §8). So no natural run so far exercises M2/M4b-1/M4b-2/M4; for those paths only the classifier logic is checked, on the synthetic fixtures (v0.3.2: "checked", not "proven", review R4-A). No tuning, seed or gate value was changed; the M4 unit tests are unchanged. **Key names in this file (v0.3.1, review R3-E):** the harness keeps its 14-day key names (`c2-harness-r3.script.ts:66-67,87`), so in these 28-day lines `M1_days3to14` is still the mean over **days 3–14 only** (not a 28-day M1) and `M9_ran14DaysWithoutThrow` is the old name for "ran all requested days (here 28, final tick 40,320) without throw" — neither is a 28-day M1/M9 gate value. These lines are supplementary evidence only, not Gate C2 evidence (Gate C2 is 14 days). The jsonl file is not changed.

**Harness definitions.** Hostile = a direction's affinity < −40 (`deriveRelationshipState`, `relationships.ts:46-54`). Negative event on a pair = a Confrontation (`confrontationOccurred`) or a friction decline (`socialOfferResolved` `declined` with any reason except `responderNotInRoster`, the only decline without friction, `tick.ts:1107`; pair from the matching `socialOfferCreated`).
- M3: a direction moving from ≥ −40 (end of previous tick; 0 before the record exists) to < −40; violation if no negative event on that pair in (last end-of-tick at ≥ −40, this tick].
- M2 (harness check, in addition to the tests): a Confrontation on a pair whose previous Confrontation is fewer than W = 4,320 ticks earlier.
- M4b: each Confrontation on a pair that already had one is M4b-2 if at some end of tick from the previous Confrontation's tick up to the tick before this one both directions were ≥ −40, else M4b-1 (with the friction-decline count since the previous one). A pair's first Confrontation is neither.
- M4 (harness supplement only): any end of tick where a direction is < −40 − 1e-9 although `tick − coolOffAnchor(pair) ≥ Q + 60/r = 3,720` and no negative event lies in (anchor, tick].

| # | Criterion (`confrontation-runaway-fix.md` line) | Source | 3 colonists s1 / s2 / s3 / s17 | 8 colonists s1 / s2 / s3 / s17 | Status on `74965bf` |
|---|---|---|---|---|---|
| M1 | mean Confrontations per colonist per day, days 3–14, ≤ 0.25 (:271) | harness | 0.028 / 0.028 / 0.028 / 0.000 | 0.188 / 0.188 / 0.188 / 0.146 | met |
| M1a | Confrontations per colonist on any single day, days 1–14, ≤ 1 (:257, :277) | harness | max 0.333 / 0.333 / 0.333 / 0 | max 0.625 / 0.500 / 0.375 / 0.375 | met |
| M2 | same pair firing twice within W ticks: never; unit test plus guard test (:258, :277) | targeted tests + harness | harness 0 / 0 / 0 / 0 | harness 0 / 0 / 0 / 0 | met — `conflictDetection.test.ts` "Confrontation refractory window" block (W boundary, newest-entry anchor, decline-made pair, pair independence, §6.2 GUARD) all pass. Harness classifier checked on synthetic fixtures only (W − 1 / W / first / pair key), v0.3.0; wording v0.3.2 |
| M3 | a pair entering Hostile with no decline/Confrontation since last above −40: never (:259, :277) | harness | entries 8 / 10 / 8 / 0; without negative event **0** | entries 60 / 42 / 56 / 38; without negative event **0** | met |
| M4 | pair below −40, no new history for Q + 60/r and no declines → ≥ −40 both directions; unit tests §6.3 a–c (:272) | targeted tests | — | — | met by tests: `coolOff.test.ts` (a) boundary ticks, (b) decline-made pair, (c) anchor kept under declines, plus (d), (f), (f′), (f″), (f‴) — all pass. Harness supplement: 0 qualifying pair-direction ticks in all 8 runs (no pair stayed below −40 that long without a negative event), so the harness adds **no** evidence either way; its classifier is checked on synthetic fixtures only (window 3,719 / 3,720, EPS, (anchor, t], null anchor), v0.3.0; wording v0.3.2 |
| M4b-1 | Confrontations on a pair below −40 continuously since its previous Confrontation; reported with declines; expected 0 (:273) | harness | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | reported: 0 (every Confrontation in all 8 runs was the first on its pair: 1 / 1 / 1 / 0 and 18 / 18 / 18 / 14). Classifier M4b-1 vs M4b-2 split checked on synthetic fixtures only, v0.3.0; wording v0.3.2 |
| M4b-2 | Confrontations on a pair that recovered to ≥ −40 and became Hostile again; reported, not a failure (:274) | harness | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | reported: 0 (synthetic fixtures: see M4b-1) |
| M4c | Relational memories formed on a tick whose only consequence for that pair is `"coolOff"`: never; test §6.3 g (:275) | targeted tests | — | — | met by tests: `coolOff.tick.test.ts` three (g) tests pass. Not measurable in the harness: `coolOff` consequences exist only inside one `tick()` call and are never events (`relationships.ts:248-253`) |
| M5 | pairs at −100 on day 14 = 0 (:276) | harness | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | met |
| M6 | ≥ 1 Confrontation across the 4 seeds at 8 colonists in 14 days (:260, :277) | harness | (3 total) | 18 + 18 + 18 + 14 = 68 | met |
| M7 | same seed bit-identical, replay passes, input-order independent (:261, :277) | `checkColonyDeterminism(seed, size, 14, 7)` via `_evidence-199/determinism.script.ts` | all five checks true ×4 | all five checks true ×4 | met: double run identical, save round-trip stable, `verifyReplay` `match`, reversed roster identical, save/load continuation at day 7 identical — `_evidence-199/determinism-74965bf.jsonl` |
| M8 | full `npm --prefix prototype test` green after §6.6 re-pins, #170 evidence meets all four requirements (:262, :277) | suite | — | — | **BLOCKED** (v0.3.0): Vitest not run — it cannot be run here without a symlink/alias config, a cache under `prototype/` and possible TEMP writes (§8). Run instead: `bun test` 846 pass / 1 skip / 0 fail; tsc with clone `--typeRoots` exit 0; #170 block (seed 26) 5/5 pass. Not claimed as met |
| M9 | seed 2 at 3 colonists runs 14 days without the F1 crash (:263, :277) | harness | s2: final tick 20,160, no throw (all 8 runs: no throw) | — | met |

**Social offers (review P2-5, harness, 14 days):** created / accepted / friction declines / no-friction declines / **expired** / cancelled:

| colonists | s1 | s2 | s3 | s17 |
|---|---|---|---|---|
| 3 | 53 / 13 / 31 / 0 / **0** / 9 | 52 / 4 / 41 / 0 / **0** / 7 | 52 / 5 / 36 / 0 / **0** / 11 | 51 / 8 / 38 / 0 / **0** / 5 |
| 8 | 127 / 16 / 74 / 0 / **0** / 37 | 123 / 16 / 68 / 0 / **0** / 39 | 129 / 15 / 78 / 0 / **0** / 36 | 132 / 19 / 71 / 0 / **0** / 42 |

No offer expired in any baseline run. The harness also counts expiries where, at the start of that tick, the initiator's suspended goal named the same responder (`relatedColonistId`) — the offer-backed goal parked behind an interruption: 0 in all runs. Why it matters for #199: offer expiry is "reachable when a suspension outlasts the timeout" (`tick.ts:1069`), and R-A makes critical-need holds longer, so an offer-backed voluntary goal parked behind a full meal or sleep can expire where today it would have resumed. This count is re-measured at both points below.

**Re-measure plan (two points, same scripts, seeds, sizes, days):**
1. **After #196 merges to `main`** (before any #199 code): run `c2-harness.script.ts` ×8 (or `c2-harness-r3.script.ts` — equal to the R2 output in the 8 natural runs for the first-Confrontation path, M3 and the colony counts only (§5.4 Scope, R3-C); its M2 / M4b-1 / M4b-2 / M4 branches rest on code reading and synthetic fixtures, not on natural runs (v0.3.2, review R4-B) — plus the synthetic fixture script), `determinism.script.ts` ×8, the #170 block, the targeted C2 tests, the full suite and tsc on the merge commit; compare with this section. #196 is intended not to change behaviour, so identical final-save SHA-256 for all eight runs is the expected result; any difference is reported before #199 code starts. **Done in v0.3.3 (§13)** on the merge commit `01388dd` (prototype tree = `f9d11bc`): no difference in any field except wall-clock time; tsc and Vitest from CI run 51973286220 at `f9d11bc`, not locally.
2. **After the #199 implementation** (code commit vs. its own base = point 1's commit): the same set, plus §5.2's Appendix A table, the §5.3 per-colonist observer and the hold checks of §6 item 1. Every C2 row must still be met; M1/M1a/M4b/offer expiry changes are reported even when within limits. If #170 seed 26 fails, §6 item 7 applies.
The scripts import from `prototype/src` by relative path and use only `tick`, `createColonyState`, `serialize`, `coolOffAnchor`, tuning and `checkColonyDeterminism`; if any of those signatures changes, the script change is reported with the run.

## 6. Code-phase test plan (not done here)

1. **New scenarios** (in `blockedInterruption.test.ts` style, hand-set needs, no seed hunt):
   - H1 critical hunger mid-shift, food present: the meal continues past 0.12; no `suspensionResolved` until `completion` of `eatAtFoodStation`; hunger ≥ 0.85 at completion; then work resumes with its progress and original `adoptedAtTick`.
   - R1 the same for rest (`restAtBunk`, ≥ 0.9).
   - H2 food runs out mid-meal (S3 shape): blocked → work resumes (unchanged).
   - H3 shift ends during the meal: work resumes after completion and completes on the next tick; no stale work execution remains.
   - H4 rest goes critical while a critical meal runs: meal completes, then the parked work stays parked while `criticalNeed:rest` is actionable.
   - T1 **unit test, not a `tick()` scenario** (v0.2.0, review P2-2): tier 1 cannot be produced through `tick()` (`generateSurvivalCandidates` returns `[]`, `goals.ts:49-51`), exactly as ADR-28 D3 covers it "by a predicate-level test". The code PR puts the trigger-6 decision in one pure function (current goal, execution, suspended goal, candidates, skills, structural snapshot → resolve or hold) and tests it with hand-built inputs: (i) a tier-1 candidate with a critical meal running → `outranksActionably` against the critical goal's tier is true (interruption) — the existing `blockedInterruption.test.ts:158-161` style; (ii) the same inputs → trigger 6 does not resolve, by both R-A's hold and ADR-28 D3. The overflow rule is covered by the existing `suspendCurrentGoal` tests, unchanged.
   - F no silent drop: no tick where a critical-need goal leaves the slot while `active`.
   - F2 **suspension not stuck — shapes** (review P2-1): unit tests of the same pure function for every row of the §4 R-A table: critical goal `active` + execution `null` → not held (ADR-28 test decides); `blocked` → not held; `completed` → not held and resumes on that same tick; other sources → unchanged. Plus one `tick()` test that loads a v9-valid state with an `active` critical-need goal, `execution: null` and work parked, and asserts `suspensionResolved` for the work goal on the first tick no actionable candidate outranks it.
   - F3 **suspension not stuck — runs:** in the §5.4 harness runs on the code commit, every hold interval (ticks where a goal is suspended, no candidate outranks it, and `holdsSuspension` is true) ends with a `completion` or `blockage` of the holding goal or a trigger-2 interruption, and no interval is longer than the tuning bound computed from the need level at adoption (≈ 39 ticks hunger, ≈ 250 ticks rest from the critical threshold, §4 R-A); a hold still open when the run ends is reported separately. Report the longest hold per need.
   - O **offer expiry behind a hold:** an offer-backed voluntary goal parked by a critical-need interruption whose meal/sleep now outlasts the offer timeout: expiry abandons both slots cleanly (F1 guard unchanged) and the colonist does not resume into a stale goal; plus the §5.4 offer counts.
2. **Existing tests:** S1, S3, S4a–S4c, the ADR-28 unit tests, F1 guards and the pre-#193 v9 fixtures pass unchanged. **S2's second half asserts the #199 behaviour** (`blockedInterruption.test.ts:93-100`) and must be updated to the new rule in the code PR — a test change that the code-phase approval must cover explicitly.
3. **Determinism:** same seed in two separate processes → identical final-save SHA-256 (3 and 8 colonists); `checkColonyDeterminism` (double run, round-trip, `verifyReplay`, roster order, save/load continuation at day 7) on all four seeds at both sizes, as the §5.4 M7 baseline.
4. **Save/load mid-run:** save while a critical meal is in progress with work parked, load, continue → byte-identical to the uninterrupted run.
5. **Old saves:** the existing v9 fixtures (`prototype/src/simulation/fixtures/pre193-f1-*.v9.json`) still load and round-trip byte-identically; no save-version bump. Same-build replay only (as ADR-28 D6).
6. **Re-measure** with the Appendix A script on the code commit vs. its own base: the §5.2 table, the full §5.4 Gate C2 table at both re-measure points (M1, M1a, M3, M4b-1, M4b-2, M5, M6, M9 and the M2/M4 harness checks from `c2-harness.script.ts`; M7 from `determinism.script.ts`; M2, M4, M4c from the targeted tests; M8 from the suite), social-offer expiry, food-out tick, decisions per colonist-day, and the §5.3 per-colonist observer.
7. **#170** (`main.test.ts:625`): if seed 26 no longer meets all four requirements of `design/blocked-candidate-interruption.md` §6.3 (real interaction on its own, counterfactual flip with all other rows identical, save/load byte-identical, nothing hand-authored), search seeds 1–50 in the documented order and report every seed. **If none qualifies, STOP and bring it to the Human** — no requirement lowered, no hand-authored fixture, no tuning change.
8. Other seed-pinned tests that may move with behaviour: `main.test.ts:397` (`SEED = 17`), `main.test.ts:581` (`MULTI_SEED = 1`). Report any re-pin separately.
9. Validation: full suite, `tsc --noEmit -p prototype/tsconfig.json`, `node tools/ai-workflow/validate-workflow-pack.mjs .`, `git diff --check`.

## 7. Collisions checked (read-only, 2026-12-25)

- **ADR number:** `ai-studio/adr/` on `74965bf` ends at 0028. No branch on GitHub (all 46 remote branch trees scanned via the API) and no local ref in the clone (70 refs) contains `ai-studio/adr/0029*`, `0030*`–`0039*` or `design/critical-need-resume.md`. 0029 is held for #196 by the work order, so this takes 0030.
- **#176 (Claude Duet):** issue OPEN. C2 is already on `main` (`74965bf` = PR #202); branch `claude/c2-cool-off-179815871413669` is 2 ahead / 1 behind `main` and touches `relationships.ts`, `tuning.ts`, cool-off tests, `main.test.ts` (+4/−1) and `tick.ts` Phase 3 / relational-baseline code only. #199 touches Phase 4 trigger 6. **No file in this design collides.** Behavioural coupling: #199 changes trajectories, so Gate C2 numbers and the #170 pin (both part of #176's close-out evidence) move and must be re-measured (§6.6–6.7); the code phase should not start until #176 is closed or the Human orders it.
- **#196:** separate worktree and document; code order #196 before #199 (work order).
- Open PRs: only #167 (ADR-23 close-out), unrelated.

## 8. Limits of this document

- Back-to-back per-colonist re-decisions: not measured (§5.3).
- Tests were run with `bun test`, not Vitest; tsc passed only with `--typeRoots` pointing at the clone's `node_modules` (read-only use, nothing installed). Vitest exists in the clone (`ai-space-colony-sim/prototype/node_modules/.bin/vitest`) but was **not** run: running it would use the clone's install and can write its cache under the clone's `node_modules`, and the work order forbids writing anything in the clone; the worktree has no `node_modules` and installing is forbidden. So Gate C2 **M8 as written (`npm --prefix prototype test` green) is not established** by this baseline; the bun result is the closest run evidence.
- **M8 = BLOCKED (v0.3.0, D-199-R3).** Checked before any run, from worktree files only (the clone's `node_modules` was **not** read; it is outside this work order's read scope): `prototype/package-lock.json:1308-1311,1391-1394` pins `vite` 5.4.21 and `vitest` 2.1.9; no Vite/Vitest config file is tracked or present; 31 files under `prototype/src` import `"vitest"`; no `node_modules` exists in `prototype/`, the worktree root or any parent folder up to `C:\`. Against the four conditions: (c) **fails** — the test files can only resolve `"vitest"` through a symlink/junction to the clone's `node_modules` (forbidden) or a `resolve.alias` in a config file; (a) **cannot be guaranteed** — such a config file is loaded by Vite 5's bundling config loader, which (general Vite behaviour, not verified locally) writes a temporary `*.timestamp-*.mjs` next to the config and deletes it; the non-writing `--configLoader runner` exists only from Vite 6.1; (b) **cannot be guaranteed** — Vitest 2's cache defaults to `node_modules/.vite/vitest` under the project root, i.e. `prototype/` (general behaviour, not verified locally; the clone's docs/types were not read); (d) **cannot be guaranteed** for Node/Vite/esbuild workers. So Vitest was not run. **Proposal for the Human (not done):** approve a separate install, e.g. a new git worktree at the same commit used only for Vitest, `npm ci --ignore-scripts` inside it, then `npx vitest run` there with `TEMP`/`TMP` and the Vite cache pointed into that worktree; outputs copied into `_evidence-199/`. That needs approval for an install, for writing outside `_evidence-199/`, and for its later clean-up.
- **28-day natural runs (N1):** the first bash call for 8 runs exceeded the tool's 10-minute foreground limit and was moved to the background by the tool (not requested). It was stopped at once (after the four 3-colonist runs, about 10 minutes in); no harness process was left running. The four completed lines are kept; the 8-colonist 28-day runs are **not run**. The tool wrote its own output file under the user TEMP folder (reported in the D-199-R3 report, not deleted).
- New R3 scripts were run with bun only; they were **not** type-checked with tsc (the prototype `tsconfig.json` covers `prototype/src`; checking `_evidence-199/` would need a new tsconfig, not in the work order).
- R-A's effects in §4 (hold length bounds included) are reasoning from code and tuning, not runs.
- §5.4 harness metrics follow the definitions stated there; M4 and M4c rest on the existing unit/tick tests (the harness cannot see `coolOff` consequences, and no baseline pair qualified for the M4 harness check). M4b-1/M4b-2 are 0 because no pair confronted twice in 14 days — the baseline does not exercise those paths (nor did the four completed 28-day 3-colonist runs); since v0.3.0 the classifier logic for M2, M3, M4, M4b-1 and M4b-2 is checked on **synthetic** fixtures (§5.4), not on natural repeat Confrontations (v0.3.2 wording: "checked", not "proven").
- **Synthetic fixtures do not prove `tick()` behaviour (v0.3.2, review R4-A, non-blocking):** they feed hand-built events to the classifier; they show how the classifier treats each reason name, not that `tick()` emits `responderNotInterruptible`, `timeout` or `initiatorUnavailable` events in that shape (§5.4).
- **Fixture label (v0.3.2, review R4-C, non-blocking):** `R4-M3-M4b1-responderNotInterruptible-is-friction` is tagged `negative` but asserts positive counts; it changes only the by-kind split (§5.4), not any pass/fail. The raw jsonl and script are not changed.
- **Natural equivalence scope (v0.3.2, review R4-B, non-blocking):** `c2-harness-r3.script.ts` equals the R2 harness in natural runs only for the first-Confrontation path, M3 and colony counts (§5.4 Scope); the §5.4 re-measure plan now says so.
- **R-A effects are not measured (v0.3.2):** the owner chose R-A (§4.4) on the basis of reasoning; its work-time effect is a required measurement in the code phase, before any further decision.
- The offer-expiry "initiator's suspended goal names the same responder" count matches by `relatedColonistId`, not by offer id (the goal does not store the offer id); it is a proxy.
- The ADR README index (`ai-studio/adr/README.md`) is not updated here (existing file; out of the work order).
- **Update v0.3.4:** the M8 **BLOCKED** bullet above is the `74965bf` baseline position and still applies to local Vitest runs; for re-measure point 1, M8 is supported by CI evidence (§13).

## 9. MPT Reviewer round 1 — closure (v0.2.0, work order D-199-R2)

| Finding | Where fixed | How | Kind of evidence |
|---|---|---|---|
| P1-3 Gate C2 baseline incomplete (only M1, M1a, M5, M6) | §5.4, §5.1, §5.2, §6 items 3 and 6, §8 | all of M1, M1a, M2, M3, M4, M4b-1, M4b-2, M4c, M5, M6, M7, M8, M9 with the criterion and its line in `confrontation-runaway-fix.md`; harness vs targeted-test source named per row (M3, M4b-1, M4b-2 from the harness); M7 = `checkColonyDeterminism` ×8; M8 not established as written (Vitest not run, §8); M9 = seed 2 at 3 colonists, 14 days, no throw; re-measure after #196 merges and after #199 code | run (harness, tests, tsc); M8 Vitest not run |
| P2-1 R-A must mean an actionably active critical-need goal with a running execution; null / blocked / complete; no stuck suspension | §4 R-A (`holdsSuspension`, shape table, "cannot be stuck"), §4.2, §6 item 1 F2/F3 | explicit predicate; execution `null` → not held (valid v9 shape that would otherwise stick); blocked/completed → not held; tests F2 (unit + load) and F3 (runs) | read from code; tests planned, not run |
| P2-2 T1 tier 1 as a unit test | §6 item 1 T1 | predicate-level unit test of a pure trigger-6 function, as ADR-28 D3 | planned, not run |
| P2-3 `blockCrit` name/meaning | Appendix A note, §5.2 column header | = `criticalNeedBlockageEvents`, including `decision.blockedCandidates` (`tick.ts:944-946`) | read from code |
| P2-4 lowNeed/voluntary silent overwrite out of scope | §2.1 note, §4.3 Q7 | stated out of #199 scope; R-B or separate issue is the Human's call | read from code |
| P2-5 social offer expiration | §5.4 offer table, §6 item 1 O, §6 item 6 | baseline: 0 expired in all 8 runs; re-measured at both points | run |
| Re-check ADR-01 and ADR-28 | §4 R-A (ADR-28, ADR-01 bullets), §4.3 Q6 | ADR-28 D1–D6 and Required Invariant 2 hold; Invariant 1 wording needs the Human (Q6); ADR-01 Tier 2 / Collision handling support R-A | read from documents |
| #170 | §5.1 R2 table | seed 26 run before any seed search (not before the harness: it ran after the harness and determinism runs, `run-log-r2.txt:6-14`; wording corrected v0.3.0, §10 N3): 5/5 pass; seeds 1–50 not searched (not needed) | run |

R-A remains a **proposal**. ADR-30 stays **Proposed**. Nothing here approves code.

## 10. MPT Reviewer round 2 — closure (v0.3.0, work order D-199-R3)

| Finding | Where fixed (line numbers in this v0.3.0 file / ADR-30) | How | Kind of evidence |
|---|---|---|---|
| N1 classifier M2 / M4 / M4b-1 / M4b-2 not separately proven | §5.4 lines 210–213, rows M2 225, M4 227, M4b-1 228, M4b-2 229; §8 lines 285, 286, 288 | pure module `_evidence-199/c2-classifier.ts`; R3 harness equals R2 output in 8/8 runs except the three ignored fields `wallMs`, `harness` and `C2.M2_detail` (reasons at line 211; wording corrected v0.3.1, review R3-B), first-Confrontation path only (R3-C); 31 **synthetic** fixtures (8 positive, 9 negative, 14 boundary) 31/31 pass; 28-day **natural** runs: 4 of 8 completed (3 colonists), no repeat Confrontation, so natural runs still do not exercise M2/M4b/M4; no tuning, seed or gate change; M4 unit tests unchanged and re-run (56 pass) | run (fixtures synthetic; equivalence and 28-day natural) |
| N2 ADR-30 D5 vs ADR-28 Invariant 1 | ADR-30 lines 3, 8, 33–37, 41–47, 65; this file line 103 (§4 R-A), line 152 (Q6) | D5 now says R-A conflicts with the literal text of ADR-28:52 and is an amendment; proposed ADR-28 revision entry drafted in ADR-30 (current-goal precondition; `outranksActionably` stays the single candidate predicate; D2, Invariant 2, tier 1 / Invariants 3–4 reviewed); Q6 default changed to "apply the revision entry"; ADR-28 file not edited; ADR-30 stays Proposed | read from documents |
| N3 "#170 run first" | §5.1 line 170; §9 line 303 | now "run before any seed search"; in time order #170 ran at 23:41:41, after the harness (kept runs 23:20:04–23:23:25; the 23:19:52 run was a stdout-only trial, not kept — corrected v0.3.1, review R3-F) and determinism (23:23:46–23:41:38) runs, `run-log-r2.txt:6-14` | read from run log |
| M8 Vitest | §5.4 row M8 234; §8 lines 283–284 | **BLOCKED**, not run: condition (c) fails (no `node_modules` anywhere up the path; needs a symlink or an alias config), (a), (b), (d) cannot be guaranteed; separate-install proposal for the Human | read (worktree files only); not run |

R-A, R-B and Q1–Q7 remain **proposals**; the re-measure plan after #196 and after #199 is kept (§5.4); no issue is opened (lowNeed/voluntary, §2.1). ADR-30 stays **Proposed**. Nothing here approves code.

## 11. MPT Reviewer round 3 P3 — closure (v0.3.1, work order D-199-R4)

All edits are in place on existing lines (line numbers as in this v0.3.1 file; unchanged from v0.3.0 above this section). Not touched: ADR-28, ADR-30, `prototype/`, `c2-classifier.ts`, every earlier raw output file. No 28-day or harness/equivalence/test-suite run.

| Finding | Where fixed | How | Kind of evidence |
|---|---|---|---|
| R3-B ":211 / :311 say only `wallMs` is ignored" | line 211, line 311 | names all three ignored fields `wallMs`, `harness`, `C2.M2_detail` with the reason for each (wall clock; R3-only label; R3-only detail list) | read (`c2-equivalence.script.ts:18-23`, raw key lists of `c2-harness-74965bf.jsonl` vs `r3-c2-harness-74965bf.jsonl`) |
| R3-C natural equivalence covers only the first-Confrontation path | line 211 (Scope), line 311 | equivalence covers first Confrontation, M3 and colony counts; M2 / M4b-1 / M4b-2 / M4 equal to R2 by code reading and synthetic fixtures only | read |
| R3-D 4 fixture cases missing | line 212; `_evidence-199/c2-classifier-fixtures-r4.script.ts`, `r4-classifier-fixtures-synthetic.jsonl`, `run-log-r4.txt` | friction decline after the anchor stops M4; `responderNotInterruptible` is friction (M3 + `declinesSincePrev`); `expired` / `cancelled` not negative (M3 + M4); M2 and M4b-2 on the same event. All `data:"synthetic"`, explicit `expect`; 35/35 pass, old 31 byte-identical to R3 output | run (synthetic) |
| R3-E 28-day key names | line 213 | `M1_days3to14` = days 3–14 only; `M9_ran14DaysWithoutThrow` = old name for "ran all requested days without throw"; not 28-day gate values; jsonl unchanged | read (`c2-harness-r3.script.ts:66-67,87`) |
| R3-F harness time span at :313 | line 313 (and the same span at line 170) | kept runs 23:20:04–23:23:25; 23:19:52 was a stdout-only trial | read (`run-log-r2.txt:6-7`) |

R3-A (8-colonist 28-day run time) needs no document change: no 28-day run is ordered (Gate C2 is 14 days, met 8/8). R-A, R-B and Q1–Q7 remain **proposals**; ADR-30 stays **Proposed**. Nothing here approves code.

## 12. Owner decision and MPT Reviewer round 4 P3 — record (v0.3.2, work order D-199-R5)

The "remain proposals" sentences at the end of §9, §10 and §11 are kept as history; since 2026-12-26 04:15 ICT the owner's choice is §4.4. Edited in v0.3.2: this file and ADR-30 metadata/decision log only. Not touched: ADR-28, `prototype/`, every file in `_evidence-199/` (scripts, jsonl, logs). No fixture, harness, equivalence, test-suite or tsc run in this round.

| Item | Where recorded | How | Kind of evidence |
|---|---|---|---|
| Owner decision 04:15 ICT (R-A; Q1–Q7 as proposed; no R-B, tuning or state; measure work-time effect first; ADR-30 stays Proposed; ADR-28 amendment recorded, not applied; lowNeed issue only if later authorized; #196 implementation first) | header Version/Status, §4 R-A heading, §4.3 note, §4.4; ADR-30 Status line and Decision log | quoted verbatim, mapped per question; nothing claimed implemented, measured or accepted | owner message (relayed by MPT Manager) |
| R4-A synthetic fixtures do not prove `tick()` emits the events | §5.4 fixtures paragraph (Limit), §5.4 28-day paragraph and rows M2/M4/M4b-1 ("checked" instead of "proven"), §8 | recorded as a non-blocking limit | read |
| R4-B "proven equivalent in v0.3.0" too broad | §5.4 re-measure plan item 1, §8 | narrowed to the R3-C scope (first Confrontation, M3, colony counts) | read (§5.4 Scope) |
| R4-C fixture tagged `negative` asserts positive counts | §5.4 fixtures paragraph (Label note), §8 | explained; by-kind split re-read as 10 / 10 / 15; pass/fail unaffected; jsonl and script unchanged | read (`r4-classifier-fixtures-synthetic.jsonl:33`, `c2-classifier-fixtures-r4.script.ts:121-124`) |

Still not done: implementation (after #196's implementation and a separate approval), the work-time measurement, the §5.4 re-measure runs, Vitest (M8 **BLOCKED**), ADR-30 acceptance, the ADR-28 revision entry.

**Update v0.3.3:** §5.4 re-measure point 1 is now done (§13); M8 is supported by CI evidence at `f9d11bc` (local Vitest still not run). The rest of the list above is still not done.

**Update v0.3.4:** ADR-30 acceptance and the ADR-28 revision entry are now done (§14).

## 13. Re-measure point 1 after #196 — `f9d11bc` (v0.3.3, work order D-199-POST196-BASELINE; run)

**What was measured.** `origin/main` `f9d11bca4ba9cf26c44562a64d39ace7c5c6f3f8` (#196, PR #206) was merged into this branch with `--no-ff` (merge `01388dd4b50480cc51a0a423de8d35c3d3eef218`; parents `38235806` and `f9d11bc`). After the merge, `HEAD:prototype` is the same tree as `f9d11bc:prototype` (`git diff --quiet f9d11bc HEAD -- prototype` exit 0), and `git diff --name-status f9d11bc HEAD` lists only ADR-30, this file and `_evidence-199/*` (all `A`). So the runs below measure `f9d11bc`'s prototype, with no #199 code. Raw output and commands: `_evidence-199/r5-*`, `run-log-r5.txt`.

**Scripts.** `c2-harness-r3-post196.script.ts` and `determinism-post196.script.ts` are new copies of `c2-harness-r3.script.ts` and `determinism.script.ts` that change only the `base` label `"74965bf"` → `"f9d11bc"` (`r5-script-copies.diff`); the original scripts are unchanged. `prototype/src/config` and `_evidence-199/c2-classifier.ts` are unchanged between `74965bf` and `f9d11bc`. The scripts' prototype imports (`tick`, `createColonyState`, `serialize`, `coolOffAnchor`, tuning, `checkColonyDeterminism`) ran without change (§5.4, last paragraph).

**Comparison (`r5-compare-v2.script.ts` → `r5-compare-f9d11bc-v2.json`, `differencesOrUnmet: 0`).**
- Harness, 8/8 runs (seeds 1, 2, 3, 17 × 3 and 8 colonists × 14 days): every field equal to `r3-c2-harness-74965bf.jsonl` except `wallMs` and `base`; every common field equal to the R2 output `c2-harness-74965bf.jsonl` (fields present in only one: `harness`, `C2.M2_detail`, as in §5.4); final-save SHA-256 equal to Appendix A's `baseline-74965bf.jsonl` in 8/8.
- Determinism, 8/8 (`checkColonyDeterminism(seed, size, 14, 7)`): every field equal to `determinism-74965bf.jsonl` except `wallMs` and `base`; all five checks true.
- The first compare run (`r5-compare.script.ts` → `r5-compare-f9d11bc.json`, exit 1, 8 "unmet") was a bug in the compare script only: it looked up `baseline-74965bf.jsonl` by `days === 14`, but that file stores `days` as the per-day array, so the Appendix A lookup found no line. `r5-compare-v2.script.ts` changes only that lookup (colonists + seed; `r5-compare-v2.diff`). Both outputs are kept; neither file was edited after it was written.

| colonists / seed | final-save SHA-256 (first 12) | = `74965bf` | Confrontations | M1 (days 3–14) | M1a max | M3 entries / without negative event | offers created / accepted / friction declines / no-friction declines / **expired** / cancelled | expired behind suspension |
|---|---|---|---|---|---|---|---|---|
| 3 / 1 | `d08940b65947` | yes | 1 | 0.028 | 0.333 | 8 / 0 | 53 / 13 / 31 / 0 / **0** / 9 | 0 |
| 3 / 2 | `cf7df946e3e2` | yes | 1 | 0.028 | 0.333 | 10 / 0 | 52 / 4 / 41 / 0 / **0** / 7 | 0 |
| 3 / 3 | `18b544fe66c4` | yes | 1 | 0.028 | 0.333 | 8 / 0 | 52 / 5 / 36 / 0 / **0** / 11 | 0 |
| 3 / 17 | `5672dad7c266` | yes | 0 | 0.000 | 0 | 0 / 0 | 51 / 8 / 38 / 0 / **0** / 5 | 0 |
| 8 / 1 | `2fe4673ddeb6` | yes | 18 | 0.188 | 0.625 | 60 / 0 | 127 / 16 / 74 / 0 / **0** / 37 | 0 |
| 8 / 2 | `5aef73a5dd3e` | yes | 18 | 0.188 | 0.500 | 42 / 0 | 123 / 16 / 68 / 0 / **0** / 39 | 0 |
| 8 / 3 | `7a5c9980131e` | yes | 18 | 0.188 | 0.375 | 56 / 0 | 129 / 15 / 78 / 0 / **0** / 36 | 0 |
| 8 / 17 | `043123134799` | yes | 14 | 0.146 | 0.375 | 38 / 0 | 132 / 19 / 71 / 0 / **0** / 42 | 0 |

**Gate C2 rows on `f9d11bc`** (criteria text and line numbers as §5.4; `design/confrontation-runaway-fix.md` lines 255–277 are byte-identical at `74965bf` and `f9d11bc` — #196 changed that file only at lines 3–5, 7 and after 314, with the same line count above line 315):

| # | Status on `f9d11bc` | Evidence |
|---|---|---|
| M1 | met, same values as `74965bf` | harness, table above |
| M1a | met, same values | harness |
| M2 | met: targeted tests 56/56 pass; harness 0 in 8/8 | `r5-bun-test-c2-targeted-f9d11bc.txt`; harness |
| M3 | met: 0 entries without a negative event in 8/8 | harness |
| M4 | met by tests (56/56 targeted pass); harness supplement 0 qualifying ticks, 0 violations in 8/8 (no evidence either way, as §5.4) | targeted tests; harness |
| M4b-1 | reported: 0 in 8/8 (every Confrontation the first on its pair: 1 / 1 / 1 / 0 and 18 / 18 / 18 / 14) | harness |
| M4b-2 | reported: 0 in 8/8 | harness |
| M4c | met by tests (`coolOff.tick.test.ts` (g), part of the 56) | targeted tests |
| M5 | met: 0 pairs at −100 on day 14 in 8/8 | harness |
| M6 | met: 18 + 18 + 18 + 14 = 68 at 8 colonists | harness |
| M7 | met: all five checks true ×8 | `r5-determinism-f9d11bc.jsonl` |
| M8 | **met by CI evidence, not locally**: GitHub Actions run 51973286220, `headSha` `f9d11bca…`, conclusion `success`, job "Prototype (tsc + vitest)" with steps "Type-check (tsc)" and "Test (vitest)" `success` (`r5-ci-run-51973286220-f9d11bc.json`), and the merge commit's `prototype/` tree is byte-identical to `f9d11bc`'s. Local: `bun test` 881 pass / 1 skip / 0 fail (32 files; 846 at `74965bf` — the new tests are #196's); #170 block 5/5 pass. Local tsc and Vitest were **not run** (they would need the clone's `node_modules`, not allowed; §8 still applies to local runs) | CI; `r5-bun-test-full-f9d11bc.txt`, `r5-bun-test-170-f9d11bc.txt` |
| M9 | met: seed 2 at 3 colonists, final tick 20,160, no throw (no throw in 8/8) | harness |
| Offer expiry | 0 expired and 0 expired behind a suspension in 8/8, same as `74965bf` | harness |

**Synthetic fixtures.** `c2-classifier-fixtures.script.ts fixtures` → `r5-classifier-fixtures-synthetic.jsonl`: 31/31 pass (8 positive / 9 negative / 14 boundary), byte-identical to `r3-classifier-fixtures-synthetic.jsonl`. The R4 35-case script was not re-run (not in the work order; the classifier is unchanged).

**R4-C note (read from raw, v0.3.3).** Counting the `kind` tags in `r4-classifier-fixtures-synthetic.jsonl` (35 case lines + 1 summary line; in memory, file not changed) gives exactly 9 `positive` / 11 `negative` / 15 boundary, so the §5.4 "9 positive / 11 negative / 15 boundary" is the split **by tag**. Line 33 (`R4-M3-M4b1-responderNotInterruptible-is-friction`) is tagged `negative` but expects `M3_hostileEntries: 1`, `M4b1: 1` and `declinesSincePrev: 1`; read as "positive-asserting", the split is 10 / 10 / 15. Both readings are kept, and pass/fail (35/35) is the same.

**Not done in this round:** any #199 code or `prototype/` change, 28-day runs, re-measure point 2, a local tsc or Vitest run, the decision-loop amendment, the ADR-28 revision entry. ADR-30 stays **Proposed**.

**Update v0.3.4:** the last two sentences above are history; see §14.

## 14. Owner acceptance of ADR-30 — record (v0.3.4, work order D-199-ADR30-ACCEPT; documents only)

**2026-12-27 06:50 ICT, project owner,** verbatim:

> "อนุมัติรับ ADR-30 และแก้เอกสาร ADR-28 ให้ทีมตรวจซ้ำ (แนะนำ)"

The rule accepted is the one the owner chose on 2026-12-26 (§4.4): R-A, critical-need goals only, with Q1–Q7 as proposed. Changed in v0.3.4: ADR-30 (Status Accepted and current-state text; D1–D5 meaning, Scope and Options unchanged), ADR-28 (Required Invariant 1, the last sentence of D5, the #199 cross-reference and a Revision History entry) and this file. Sentences elsewhere in this file that say ADR-30 is Proposed or that the ADR-28 entry is not applied are history at their own version.

Four separate things:

| Item | State on 2026-12-27 |
|---|---|
| Accepted design (ADR-30, ADR-28 amendment) | **done** as documents on the PR #205 branch; independent review of this change is still to come |
| Merge of PR #205 | **not done**; needs its own approval |
| #199 implementation (including the S2 test change and the `decision-loop.md` amendment) | **not started**; needs its own separate approval |
| Real test of R-A behaviour | **none**; no simulation, harness or test was run for v0.3.4 |

- **Q4:** the work-time effect of R-A is **not measured**. It must be measured in the code phase and brought back to the owner before the next decision.
- **Q7:** no widening to lowNeed/voluntary, and no issue is opened.
- **Base:** the measurements stay those of §13 (`f9d11bc`). `main` has since moved to `0f86605`; it was not fetched or merged for this change.

## 15. Implementation and re-measure point 2 — record (v0.4.0, work orders D-199-IMPLEMENT and D-199-IMPLEMENT-R2; run)

**State on 2026-12-28.**

| Item | State |
|---|---|
| Design (ADR-30, ADR-28 amendment) | Accepted; on `main` as `99182dd` (PR #205) |
| #199 implementation | in commit `fcb926b4a23455257a8f8eeaa72fecec9f5623fc` on the local branch `impl/199-critical-need-resume` only; **not pushed, not merged** |
| Gate C2 | M1–M7 and M9 meet their gate or are reported (below). **M8 = BLOCKED.** Gate C2 is **not** passed in full |
| Q4 (work-time effect) | numbers only; **the owner decides** |
| Review of these results | none recorded: neither the Reviewer nor the owner has accepted them |

**Commits.** Base `99182dd` → `3c94a9cc67c3e32b2caf28f8b20722e0920aaf88` (base measurements, before any code change) → `fcb926b…` (code, tests, `decision-loop.md` v0.3.0). Raw output, scripts and run record: `_evidence-199-impl/` (`run-log-r2.md`, `manifest-sha256.txt`).

**What the code does.** Trigger 6 does not end a suspension while the current goal is a critical-need goal that is `active` with its execution `inProgress` on the same key (§4 R-A). No tuning, state field or save-version change (v9).

**Method.** Seeds 1, 2, 3, 17; 3 and 8 colonists; 14 days (`c3-s1` … `c8-s17`). "Base" and "new" below are these eight runs before and after the code. *Natural* = the unmodified simulation. *Targeted* = named tests. *Synthetic* = hand-built event lists fed to the classifier. The three kinds of evidence are kept separate.

### 15.1 Gate C2, new against base

| # | Kind | base → new (3 colonists s1 / s2 / s3 / s17; 8 colonists s1 / s2 / s3 / s17) | Status |
|---|---|---|---|
| M1 (≤ 0.25) | natural | .028→0 / .028→0 / .028→.028 / 0→0; .188→.188 / .188→.208 / .188→.177 / .146→**.229** | met |
| M1a (≤ 1) | natural | .333→0 / .333→0 / .333→.333 / 0→0; .625→.5 / .5→.625 / .375→.625 / .375→.5 | met |
| M2 (never) | natural + targeted | 0 → 0 in 8/8 | met |
| M3 (entry without a negative event: never) | natural | 0 → 0 in 8/8. Entries (reported): 8→0 / 10→0 / 8→6 / 0→0; 60→66 / 42→68 / 56→58 / 38→60 | met |
| M4 | targeted (gate); synthetic 31/31; natural supplement | targeted pass; supplement: 0 violations and 0 qualifying ticks in 8/8, so natural runs add no evidence | met by tests |
| M4b-1 (expected 0) | natural | 0 → 0 in 8/8 | reported |
| M4b-2 | natural | 0 → 0 except 8 colonists s1 0→**1** and s17 0→**1** (total 0 → 2) | reported only |
| M4c | targeted + 50-seed run | `coolOff.tick.test.ts` (g) pass; seeds 1–50 on the (g) fixture: 3,001–3,197 cool-off-only ticks per seed, 0 relational memories | met by tests |
| M5 (0) | natural | 0 → 0 in 8/8 | met |
| M6 (≥ 1) | natural | per seed at 8 colonists 18→18 / 18→20 / 18→17 / 14→22 (sum 68 → 77) | met |
| M7 | natural | double run, round-trip, `verifyReplay`, roster order, resume at day 7: all true in 8/8; a second process gives the same final-save SHA-256 in 8/8 | met |
| M8 | — | `bun test` 894 pass / 1 skip / 0 fail; #170 5/5. **tsc and Vitest not run** (no `node_modules`; no install allowed) | **BLOCKED** |
| M9 | natural | 14 days, no throw, in 8/8 | met |

Hostile directions at day 14 (no gate): 3 colonists 0→0 / 0→0 / 0→2 / 0→0; 8 colonists 2→6 / 2→2 / 2→4 / 0→2.

M2, M4b-1 and M4b-2 classification and the M4 supplement keep the limits of §5.4: the classifier's repeat and violation branches were checked on synthetic lists; natural runs reach them only where counted above.

**New final-save SHA-256** (all eight differ from base, as expected for a behaviour change): 3 colonists s1 `f125250e…34ef`, s2 `237a2347…3f70`, s3 `12ddc396…ca41`, s17 `6f4892c1…56a0`; 8 colonists s1 `58a13453…cd59`, s2 `f9c1ab18…c2e0`, s3 `e48c22df…d673`, s17 `d914f90b…2329`. Full values: `_evidence-199-impl/compare-199.json`.

### 15.2 Holds (F3, natural)

Two different intervals are reported. The **wide** interval is what the first measurement (`measure-v2.script.ts`) counted: from the **adoption** of the critical goal for as long as a goal stays suspended behind it. It did **not** test "no candidate outranks it", so it is not the F3 interval of §6. The **§6** interval was measured later (D-199-IMPLEMENT-R3) at Phase 4, after completion/blockage, on the arguments `tick.ts` passes to `suspensionResolves`: a goal is suspended, no candidate outranks it (`outranksActionably` false) and `holdsSuspension` is true. The same 8 runs were repeated with wrappers only (`f3-phase4.preload.ts`, no source change); all metric fields except label and wall time, and all final-save SHA-256 values, equal the first measurement.

**Wide intervals (from adoption).** Every closed one in the new runs ends with `completion` (3 colonists) or `completion`/`blockage` (8 colonists); no trigger-2 interruption occurred; 0 longer than their bound; 0 open at the end of a run. Longest hunger 45 ticks, longest rest 257. The bound is computed from the need level at adoption, so it can exceed the ≈ 39 / ≈ 250 ticks of §4 (which count from the critical threshold): up to 45 for hunger (base and new) and, for rest, up to 260 in the base runs and 257 in the new runs.

**§6 intervals (8 new runs together).**

| Count | hunger | rest |
|---|---|---|
| Wide intervals / §6 intervals | 180 / 180 | 296 / 296 |
| §6 ends: `completion` | 148 | 234 |
| §6 ends: `blockage` | 11 | 0 |
| §6 ends: paused (a candidate now outranks) | 21 | 62 |
| §6 ends: trigger 2 / open / other | 0 / 0 / 0 | 0 / 0 / 0 |
| Longest §6 interval (ticks) | 39 | 250 |
| §6 intervals longer than their bound | 0 | 0 |

- The tightest §6 interval is 1 tick under its own bound.
- **Before counting starts:** 49 hunger and 21 rest goals begin with a candidate of the same need still outranking the suspended goal, for at most 6 ticks. These ticks are not part of a §6 interval.
- **Paused:** 21 hunger and 62 rest goals later have a candidate of the other need outranking the suspended goal (longest pause 27 ticks behind hunger, 244 behind rest). A pause suspends the count; it is not a stuck hold. All 83 end with `completion` of the holding goal.
- A wide interval is 1 tick (the adoption tick, before Phase 4 sees the goal) plus its parts above. Each interval is listed in `_evidence-199-impl/f3-phase4-summary.json`.

### 15.3 §5.3 observer, per colonist

`observer-per-colonist.script.ts` (16 runs; output `observer-per-colonist.json`). Base here is the same commit with the hold turned off (`rc-holdoff.preload.ts`); its final-save SHA-256 equals the base measured on `99182dd`, and every new run equals the new measurement. Per-colonist sums equal the earlier colony-wide counts in 16/16 runs. Values are the range (minimum–maximum) across colonists, over all four seeds.

| Count per colonist, 14 days | 3 col. base | 3 col. new | 8 col. base | 8 col. new |
|---|---|---|---|---|
| Adoptions | 356–498 | 102–287 | 130–431 | 69–205 |
| (1) Back-to-back adoptions | 0 | 0–1 | 0 | 0 |
| (2) Critical-need goal left the slot while `active` | 203–337 | 0 | 51–308 | 0 |
| Not a gate: critical rest → work on the tick after adoption | 179–324 | 0 | 35–296 | 0 |

**Limits of the counter — read before using count (1).**
- `resumeGoal` (`goals.ts`) keeps the original `adoptedAtTick`, so a resumed goal is **not** an adoption. A base value of 0 is correct by the definition of (1) but does **not** mean the base had no rapid switching.
- For the same reason the §5.3 example `criticalNeed:rest → shiftAssignment:work` cannot appear in (1). It is visible only in the extra, non-gate counter (last row).
- In the new runs that extra counter still shows switches on the tick after an adoption (for example `lowNeed:rest → voluntary:social:comfort:*`). They are returns to an earlier goal; their cause was not investigated. R-A covers critical-need goals only.
- A commit cancelled in the same tick by the offer double-booking guard is not in the slot at the end of the tick, so the observer cannot see it. In 16/16 runs, commit decisions minus adoptions equals the number of cancelled offers.

The only back-to-back adoption in the new runs is in 3 colonists, seed 17: `lowNeed:hunger → voluntary:social:sharedDowntime:colonist-2`.

### 15.4 Social offers (natural, 14 days)

Created / accepted / friction declines / no-friction declines / **expired** / cancelled, base → new. Expiry behind a suspension: 0 in all 16.

| Run | base | new |
|---|---|---|
| 3 / s1 | 53 / 13 / 31 / 0 / 0 / 9 | 66 / 21 / 38 / 0 / 0 / 7 |
| 3 / s2 | 52 / 4 / 41 / 0 / 0 / 7 | 60 / 8 / 44 / 0 / 0 / 8 |
| 3 / s3 | 52 / 5 / 36 / 0 / 0 / 11 | 67 / 6 / 48 / 0 / 0 / 13 |
| 3 / s17 | 51 / 8 / 38 / 0 / 0 / 5 | 54 / 13 / 36 / 0 / 0 / 5 |
| 8 / s1 | 127 / 16 / 74 / 0 / 0 / 37 | 144 / 20 / 91 / 0 / 0 / 33 |
| 8 / s2 | 123 / 16 / 68 / 0 / 0 / 39 | 141 / 18 / 94 / 0 / 0 / 29 |
| 8 / s3 | 129 / 15 / 78 / 0 / 0 / 36 | 142 / 14 / 90 / 0 / 0 / 38 |
| 8 / s17 | 132 / 19 / 71 / 0 / 0 / 42 | 147 / 19 / 95 / 0 / 0 / 33 |

### 15.5 Food-out and the §5.2 table

Food-out tick (lower = food runs out sooner) and the main §5.2 columns, base → new, per colonist per day.

| Run | food-out tick | fed: critical-rest commits | fed: work interruptions | restAtBunk completions | food-out days: critical-rest commits |
|---|---|---|---|---|---|
| 3 / s1 | 13397 → 12514 | 15.37 → .50 | 17.78 → 1.00 | 1.00 → 1.13 | 27.50 → .47 |
| 3 / s2 | 12746 → 12555 | 16.58 → .58 | 18.29 → .96 | 1.00 → 1.13 | 24.13 → .47 |
| 3 / s3 | 13620 → 12539 | 15.48 → .46 | 17.41 → .88 | 1.00 → 1.21 | 15.83 → .53 |
| 3 / s17 | 12833 → 12676 | 17.29 → .54 | 19.33 → .96 | 1.00 → 1.13 | 25.27 → .53 |
| 8 / s1 | 4947 → 4932 | 8.58 → .29 | 12.04 → .67 | 1.00 → 1.04 | 18.06 → .54 |
| 8 / s2 | 5075 → 4974 | 6.13 → .29 | 10.04 → .63 | 1.00 → 1.21 | 21.86 → .51 |
| 8 / s3 | 5069 → 4939 | 6.38 → .29 | 10.08 → .63 | 1.00 → 1.04 | 19.76 → .47 |
| 8 / s17 | 5061 → 4940 | 7.79 → .29 | 11.13 → .63 | 1.00 → 1.04 | 21.94 → .50 |

All §5.2 columns: `compare-199.json`, key `table52`.

### 15.6 Q4 — work time (numbers only; the owner decides)

Mean work ticks per colonist per work shift, base → new. A shift is 480 ticks; the first shift has 479 observed ticks (observation starts at tick 1) and the other 13 have 480. "Minimum" is the lowest single shift.

| Run | fed: mean | fed: minimum | fed: critical rest ticks | food-out: mean |
|---|---|---|---|---|
| 3 / s1 | 443.4 → 398.1 | 323 → 276 | 26.9 → 61.9 | 453.5 → 418.0 |
| 3 / s2 | 439.5 → 389.0 | 323 → 276 | 25.8 → 74.1 | 456.9 → 431.0 |
| 3 / s3 | 437.0 → 409.2 | 323 → 315 | 33.5 → 53.3 | 465.0 → 426.0 |
| 3 / s17 | 444.4 → 393.4 | 323 → 295 | 25.9 → 66.5 | 455.7 → 413.0 |
| 8 / s1 | 443.7 → 424.2 | 327 → 301 | 26.8 → 38.1 | 462.7 → 424.6 |
| 8 / s2 | 453.0 → 420.4 | 327 → 276 | 14.9 → 41.3 | 459.0 → 431.4 |
| 8 / s3 | 453.6 → 424.1 | 327 → 276 | 14.6 → 38.4 | 461.1 → 433.2 |
| 8 / s17 | 454.3 → 426.6 | 327 → 276 | 15.7 → 33.8 | 459.0 → 428.4 |

Stated plainly:
- Work time **goes down**: about 20–51 ticks per shift while fed, about 26–43 after food-out.
- Food runs out **sooner in all 8 configurations** (§15.5).
- M1 at 8 colonists, seed 17, rises from .146 to .229, close to the .25 limit.
- M4b-2 goes from 0 to 2 in total (reported only, no gate).

Per-colonist values: `compare-199.json`, key `q4`.

### 15.7 #170, re-pins and tests

**#170 (`design/blocked-candidate-interruption.md` §6.3), seed 26.** The earlier scene no longer occurs; seed 26 has another scene (c1 about c2; formed at tick 9826, decision at 10071) that meets all four requirements:
1. **Real interaction on its own:** the requirement-1 tests in `main.test.ts` pass (the formation tick has an interaction, every movement is an interaction, no atrophy, affinity ≥ −40, total ≥ the significance threshold 15; the numeric total is not recorded).
2. **Counterfactual flip:** changing only the one diverging row changes the decision (`conversation:c2` with the memory, `comfort:c3` without).
3. **Save/load:** byte-identical.
4. **Nothing hand-authored:** default roster and tuning; the seed was found by search.

Seeds 1–50 that qualify: 16, 19, 26, 34, 37, 48. 5/5 tests pass.

**Re-pins** (cause shown first with the hold turned off; details `r2-cause-and-pins.md`): `coolOff.tick.test.ts` (g)/(i) seed 5 → 1, (j) seed 11 → 10 and tick 2775 → 2840; `runOwned.test.ts` save SHA-256, size and loaded counts; #170 identifiers in `main.test.ts`. No assertion was removed or loosened. The second half of S2 in `blockedInterruption.test.ts` now asserts the #199 behaviour; `criticalNeedResume.test.ts` is new; one comment in `coolOff.tick.test.ts` was corrected.

**Tests on `fcb926b` (`bun test`):** targeted C2 56/0; `criticalNeedResume` + `blockedInterruption` + `runOwned` 68/0; #170 5/0; full 894 pass / 1 skip / 0 fail (895 tests, 33 files); workflow-pack validator valid (21 files, 164 checks).

### 15.8 Not run, not done

tsc; Vitest; CI for these commits; 28-day runs; an independent review of the results; push, pull request, merge, closing #199. Q7 stands: no widening to lowNeed or voluntary goals.

## Appendix A — harness script (run from `wt-design-199/prototype`)

The script below is kept exactly as it was run for `baseline-74965bf.jsonl`, so its keys match the raw file. **`blockCrit` is misnamed (v0.2.0, review P2-3):** it is not a count of blocked critical-need goals. Read it as **`criticalNeedBlockageEvents`** — every `blockage` event whose `goalKey` starts with `criticalNeed:`, which on `74965bf` comes from three emitters: the Phase 4 post-commit blockage of a running goal (`tick.ts:746`), the blockage at resume (`tick.ts:558`), and **one event per entry of `decision.blockedCandidates`** at every Phase 5 re-decision (`tick.ts:944-946`), i.e. a critical-need candidate the filter found non-actionable and fell through. The §5.2 column therefore also grows with the number of re-decisions; the share of each emitter was not measured. The R-A code phase should report the three emitters separately (split by the preceding event: `decision` vs `executionAborted`/`taskResolution`).

```
BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun -e "$SCRIPT" -- <colonists> 14 <seed> >> ../_evidence-199/baseline-74965bf.jsonl
```

```ts
import { createHash } from "node:crypto";
import { runColonyHealth } from "./src/testing/colonyHealth.ts";
import { createColonyState } from "./src/testing/colonyFixture.ts";
import { serialize } from "./src/core/serialization.ts";
const [colonists, days, seed] = process.argv.slice(-3).map(Number);
const t0 = Date.now();
const r = runColonyHealth(createColonyState(seed, colonists), { days });
const st = r.finalState;
const save = serialize(st);
const D = 1440;
const per = Array.from({ length: days }, () => ({ hpcWork: 0, hpcOther: 0, resumedWork: 0, resumedOther: 0, critHunger: 0, critRest: 0, commitCritHunger: 0, commitCritRest: 0, commitWork: 0, complEat: 0, complRest: 0, blockCrit: 0 }));
for (const rec of st.eventLog) {
  const d = Math.min(days - 1, Math.floor((rec.tick - 1) / D)); const e = rec.event; const p = per[Math.max(0, d)];
  if (e.kind === "higherPriorityCondition") { if (e.interruptedGoalKey === "shiftAssignment:work") p.hpcWork++; else p.hpcOther++; }
  else if (e.kind === "suspensionResolved") { if (e.goalKey === "shiftAssignment:work") p.resumedWork++; else p.resumedOther++; }
  else if (e.kind === "needThresholdCrossing" && e.severity === "critical") { if (e.needId === "hunger") p.critHunger++; else if (e.needId === "rest") p.critRest++; }
  else if (e.kind === "decision" && e.outcome.kind === "commit") { const k = e.outcome.goal.key; if (k === "criticalNeed:hunger") p.commitCritHunger++; else if (k === "criticalNeed:rest") p.commitCritRest++; else if (k === "shiftAssignment:work") p.commitWork++; }
  else if (e.kind === "completion") { if (e.goalKey.startsWith("criticalNeed:hunger") || e.taskId === "eatAtFoodStation") p.complEat++; if (e.taskId === "restAtBunk") p.complRest++; }
  else if (e.kind === "blockage" && e.goalKey.startsWith("criticalNeed:")) p.blockCrit++;
}
const days3to14 = r.days.filter((d) => d.day >= 3 && d.day <= 14);
const M1 = days3to14.reduce((s, d) => s + d.confrontations, 0) / (days3to14.length * colonists);
const M1a = Math.max(...r.days.map((d) => d.confrontations / colonists));
let M5 = 0; for (const inner of Object.values(st.relationships.pairs)) for (const rec of Object.values(inner)) if (rec.minTowardMaxAffinity === -100 || rec.maxTowardMinAffinity === -100) M5++;
console.log(JSON.stringify({ base: "74965bf", colonists, seed, days, foodOutTick: r.foodOutTick, finalTick: st.clock.tick, saveSha256: createHash("sha256").update(save).digest("hex"), saveBytes: Buffer.byteLength(save, "utf8"), wallMs: Date.now() - t0,
  C2: { M1_days3to14: M1, M1a_maxDay: M1a, M5_pairsAtMinus100: M5, confrontationsTotal: r.days.reduce((s, d) => s + d.confrontations, 0) },
  days: r.days.map((d, i) => ({ day: d.day, foodPhase: d.foodPhase, decisions: d.decisions, hpc: d.higherPriorityConditions, overflows: d.suspensionOverflows, completions: d.completions, blockages: d.blockages, confrontations: d.confrontations, pairsConfronting: d.pairsConfronting, hostileDirs: d.hostileOrFracturedDirections, minAffinity: d.minAffinity, ...per[i] })) }));
```
