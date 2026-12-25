# Design — A Critical-Need Goal Runs to Satisfaction Before the Parked Goal Resumes (#199)

**Version:** 0.1.0 (draft for review)
**Phase:** Phase 3 — Stage 3 (critical-edge oscillation)
**Status:** Draft — design and baseline only. No `prototype/` file is changed by this document. The rule choice is the Human's (§4.3); ADR-30 is drafted as **Proposed** alongside it.
**Author:** MPT Developer (OpenBot), work order D-199
**Tracks:** GitHub issue #199. Related: #193 / ADR-28 (merged as #201, where this pattern was noticed: `design/blocked-candidate-interruption.md` §5.4, §9), #176 (C2 merged as #202 — not touched here), #196 (separate design, holds ADR number 0029).
**Authority (treated as authoritative):** ADR-01 (priority resolution; "Low: colonist continues current task but seeks satisfaction at next available opportunity"; "Critical: colonist overrides shift assignment and immediately seeks satisfaction"; tier 1 override, no exceptions), ADR-02 (condition-triggered, never clock-triggered), ADR-28 (D1 interruption and D2 suspension resolution use the same actionability predicate; D3 tier-1 exception; D6 no state, v9 unchanged, same-build replay only), `design/decision-loop.md` v0.2.0 §2 trigger 6 and §10, `design/goal-system.md` (Interrupted = suspend, not destroy; Risk 3), `design/needs-system.md` P3.

**Traceability rule:** every claim about current code was read in the named file on `main` `74965bf52500613fb3e772b355b9851e0d3eae1f`, in the worktree `wt-design-199`. Every number comes from local runs of that same commit with the existing #177 harness (`prototype/src/testing/colonyHealth.ts`); raw output is in `_evidence-199/` (§5). Nothing in §4 has been implemented or run; §4 effects are reasoning, marked as such.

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

### R-A — A critical-need goal holds the suspension until it completes or is blocked (recommended for review)

Trigger 6 also requires that the current goal is **not** an active `criticalNeed` goal. While the current goal is an active critical-need goal, the parked goal stays parked; it resumes on the first check after that goal leaves `active` (completed at the satisfaction point = case e, or blocked = case d), subject to the unchanged ADR-28 test.

- **Inputs:** `currentGoal.status` and `currentGoal.source` — already in state. No new field, no new tuning, no save change (v9 unchanged), no new event kind.
- **ADR-01:** matches "immediately seeks satisfaction" + decision-loop §10.
- **ADR-28:** D1 untouched; D2 keeps its predicate, R-A only adds a precondition about the current goal; D3 unchanged (a tier-1 candidate still interrupts the critical goal through trigger 2, and with the slot already used, `suspendCurrentGoal`'s existing overflow rule applies — unchanged).
- **Case (f):** for critical-need goals the silent drop disappears; the resume follows a `completion` or `blockage` event.
- **Shift end while eating/sleeping:** the parked work goal waits; when the critical goal completes, work resumes and Phase 4 completes it on the next tick because the period is no longer `work` (`tasks.ts` `isTaskComplete`). Same mechanism as today, possibly one resume→complete pair later.
- **Scope:** only goals whose source is `criticalNeed`; lowNeed and voluntary behaviour unchanged.
- **Expected effect (reasoning, not measured):** one long meal (≈ 37–39 ticks from 0.12 to 0.85) and one long sleep (≈ 200–250 ticks from 0.1 to 0.9, depending on whether decay also applies while resting) instead of many 1–2-tick ones. Work time lost per critical sleep is then a large share of the 480-tick work period. This is ADR-01's stated meaning of critical, and needs-system Risk 3 ("Biological overrides erode the shift baseline") already says critical overrides should be exceptional under a reasonable policy — but the shift-baseline effect must be measured in the code phase (§6), and the Human should know it before accepting.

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

- §2 trigger 6, proposed: "Resolution of the condition that caused a suspension (re-decision with the suspended goal as default candidate) — the current goal is not an active critical-need goal (it has completed at its satisfaction point, or is blocked), **and** no candidate of a higher tier than the suspended goal remains that is actionable or tier 1 (the same test as trigger 2, ADR-28). A critical-need goal is never ended by its need merely leaving the critical band (ADR-30)."
- §10, add one sentence: "A critical-need goal that interrupted another goal completes at its satisfaction point like any need goal; the interrupted goal resumes after that completion or after the critical-need goal is blocked (ADR-30)."

### 4.3 Decisions for the Human

| # | Question | Default proposed here |
|---|---|---|
| Q1 | Accept R-A (critical-need goals only) as the #199 rule? | R-A |
| Q2 | Widen to R-B (also tier-4 low-need goals)? | No, keep #199 crisis-only |
| Q3 | R-C or R-D (new tuning / new state)? | No |
| Q4 | Accept the work-time effect of full sleeps mid-shift (§4 R-A), to be measured in the code phase? | Measure first, then decide |
| Q5 | ADR-30 (Proposed in this branch) as the record of the rule? | Yes |

## 5. Baseline on `74965bf` (run)

### 5.1 Tests and types

| Check | Command (from `wt-design-199/prototype`) | Result | Raw file |
|---|---|---|---|
| Full suite | `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun test` (bun 1.5.0 runs the Vitest-style tests; the worktree has no `node_modules`) | 846 pass, 1 skip, 0 fail, 847 tests in 31 files, 23.67 s | `_evidence-199/bun-test-74965bf.txt` |
| #170 block | `bun test src/main.test.ts -t "#170" --reporter=junit …` | 5 pass, 0 fail; the block pins seed 26 (`main.test.ts:641`), formation tick 5709, decision tick 6720 | `_evidence-199/bun-test-170-74965bf.txt`, `…junit.xml` |
| tsc (as configured) | `node <clone>/prototype/node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` (TypeScript 5.9.3 from the clone) | exit 2: `TS2688 Cannot find type definition file for 'vitest/globals'` — only because the worktree has no `node_modules` | `_evidence-199/tsc-74965bf.txt` |
| tsc (type roots from clone) | same + `--typeRoots <clone>/prototype/node_modules` | exit 0, no errors | `_evidence-199/tsc-74965bf-typeroots.txt` |

Not run: `npm --prefix prototype test` with Vitest itself (no `node_modules` in the worktree; installing is outside the work order), `validate-workflow-pack.mjs`, `git diff --check` (run at commit time instead, §8).

### 5.2 Harness runs (14 days, #177 fixture roster, seeds 1, 2, 3, 17; 3 and 8 colonists)

Script: Appendix A (inline `bun -e`, nothing written besides the JSONL line). "Fed days" excludes the transition day. Proxy columns come from `finalState.eventLog`; day attribution uses `floor((tick − 1) / 1440)`, so a record on a day boundary may count one day off.

| colonists | seed | food-out tick (day) | fed days | critical rest commits /col/fed day | critical hunger commits /col/fed day | work interruptions /col/fed day | work resumptions /col/fed day | restAtBunk completions /col/fed day | food-out days: critical rest commits /col/day | food-out days: blocked critical goals /col/day | decisions 14 d | M1 d3–14 | M1a max day | M5 | Confrontations 14 d | hostile/fractured directions d14 |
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

Gate C2 values (`design/confrontation-runaway-fix.md` §8) on this baseline: **M1** (mean Confrontations per colonist per day, days 3–14) 0.000–0.028 at 3 colonists, 0.146–0.188 at 8 (≤ 0.25 ✓); **M1a** (worst day) ≤ 0.625 (≤ 1 ✓); **M5** (pairs at −100 on day 14) 0 ✓; **M6** 68 Confrontations across the four 8-colonist seeds (≥ 1 ✓). M2, M3, M4, M4b-1, M4b-2 and M4c need pair-history tracing or are unit tests; they were **not** computed here.

**Determinism (run):** seed 1 was re-run in a second process at 3 and 8 colonists; final-save SHA-256 identical (`d08940b6…5a43`, `2fe4673d…dde1`; `_evidence-199/determinism-rerun-74965bf.jsonl`). `checkColonyDeterminism` (replay, roster order, save/load continuation) was not run in this phase.

### 5.3 What the numbers say, and what they cannot

- Every work interruption in fed days is matched by exactly one `suspensionResolved` of `shiftAssignment:work` (columns equal in all 8 runs). Critical-rest commits are 6–17 per colonist per fed day while `restAtBunk` completes exactly once per colonist per day. That is the colony-wide signature of cases (b) and (f): critical sleeps almost never reach the satisfaction point.
- **Back-to-back re-decisions per colonist are not measurable with the existing harness.** `decision`, `higherPriorityCondition` and `suspensionResolved` events carry no colonist id (`tick.ts:183-228`), and `runColonyHealth` returns colony-wide counts. The §5.4 numbers of the #193 design (309 / 82 pre-food, 756 of 863 post-food) came from that spike's own per-colonist script on `ed5ec5b`; they are not comparable with the proxies above.
- Proposed method for the code phase (test-only, no `src` or save change): a test helper that steps `tick()` one tick at a time and, per colonist, records `(tick, currentGoal.key, currentGoal.adoptedAtTick)`; it counts (1) adoptions on the tick after the same colonist's previous adoption, split by key pair (e.g. `criticalNeed:rest → shiftAssignment:work`), and (2) critical-need goals that leave the current slot while `status === "active"` (case f). Run on the same seeds/sizes before and after the change on the same base commit. Adding a colonist id to the events would change the save content — **ต้องให้บอสตัดสิน**, not proposed.

## 6. Code-phase test plan (not done here)

1. **New scenarios** (in `blockedInterruption.test.ts` style, hand-set needs, no seed hunt):
   - H1 critical hunger mid-shift, food present: the meal continues past 0.12; no `suspensionResolved` until `completion` of `eatAtFoodStation`; hunger ≥ 0.85 at completion; then work resumes with its progress and original `adoptedAtTick`.
   - R1 the same for rest (`restAtBunk`, ≥ 0.9).
   - H2 food runs out mid-meal (S3 shape): blocked → work resumes (unchanged).
   - H3 shift ends during the meal: work resumes after completion and completes on the next tick; no stale work execution remains.
   - H4 rest goes critical while a critical meal runs: meal completes, then the parked work stays parked while `criticalNeed:rest` is actionable.
   - T1 hand-built tier-1 candidate during a critical meal still interrupts (ADR-28 D3), overflow rule unchanged.
   - F no silent drop: no tick where a critical-need goal leaves the slot while `active`.
2. **Existing tests:** S1, S3, S4a–S4c, the ADR-28 unit tests, F1 guards and the pre-#193 v9 fixtures pass unchanged. **S2's second half asserts the #199 behaviour** (`blockedInterruption.test.ts:93-100`) and must be updated to the new rule in the code PR — a test change that the code-phase approval must cover explicitly.
3. **Determinism:** same seed in two separate processes → identical final-save SHA-256 (3 and 8 colonists); `checkColonyDeterminism` (double run, round-trip, `verifyReplay`, roster order, save/load continuation at a mid day) on at least one seed per size.
4. **Save/load mid-run:** save while a critical meal is in progress with work parked, load, continue → byte-identical to the uninterrupted run.
5. **Old saves:** the existing v9 fixtures (`prototype/src/simulation/fixtures/pre193-f1-*.v9.json`) still load and round-trip byte-identically; no save-version bump. Same-build replay only (as ADR-28 D6).
6. **Re-measure** with the Appendix A script on the code commit vs. its own base: the §5.2 table, Gate C2 M1/M1a/M5/M6 (plus M2–M4c by their own tests), food-out tick, decisions per colonist-day, and the §5.3 per-colonist observer.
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
- Tests were run with `bun test`, not Vitest; tsc passed only with `--typeRoots` pointing at the clone's `node_modules` (read-only use, nothing installed).
- R-A's effects in §4 are reasoning from code and tuning, not runs.
- Gate C2 M2–M4c and `checkColonyDeterminism` were not run.
- The ADR README index (`ai-studio/adr/README.md`) is not updated here (existing file; out of the work order).

## Appendix A — harness script (run from `wt-design-199/prototype`)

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
