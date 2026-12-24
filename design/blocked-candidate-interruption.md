# Design — Blocked Higher-Tier Candidates Must Not Interrupt (#193)

**Version:** 0.1.1
**Phase:** Phase 3 — Stage 3 (food-out decision churn)
**Status:** Proposed. Option A recommended; awaiting ChatGPT design review and Human choice. No `prototype/src` change is made by this document; the code change is a separate PR after the Human picks a rule.
**Author:** Claude (Planner)
**Tracks:** GitHub issue #193. Related: #177 (Stage 3 measurement — runs first, per Human), #176 (C1 merged as #194; C2 waits for ADR-26), #186 / ADR-27 (save v9, merged as #195).
**Authority (treated as authoritative):** ADR-01 priority resolution order and "Critical: colonist overrides shift assignment and immediately seeks satisfaction" (`design/architecture-decision-set.md`); ADR-02 "all events are condition-triggered, not clock-triggered"; `design/decision-loop.md` v0.1.0 §2 (re-decision triggers, commitment stickiness), §3 (actionability, fall-through), §5 (task failure), DQ-D5; `design/goal-system.md` v0.1.0 lifecycle (Interrupted = suspend, not destroy) and Risk 3 (oscillation).

**Traceability rule:** every claim about current code was checked by reading the named file on `main` at `ed5ec5b` (C1 #194 on top of save v9 #195). Every number comes from local runs of two builds of that same commit: `main` (unchanged) and `optA` (the same commit plus the 12-line change in §3). Scripts, the spike diff and raw output are in the project files under `ai-space-colony-sim/food-out-decisions/c1v9/` (not committed). The issue's earlier numbers (spike on `600eb20`, pre-C1, save v8) are not reused, and no reduction from that spike is combined with a reduction measured here.

---

## 1. Symptom (re-measured on `ed5ec5b`)

Fixture: roster `colonist-1..N`, traits `[], resilient, gregarious, wary, driven, …` (same as #180 / #186), `tick(s, 1)` × 1,440 per day, full logs kept. Nothing restocks food (`restockFood` in `world/world.ts` has no caller), so every run starves.

8 colonists, decisions per day on `main`:

| Seed | Food reaches 0 (tick / day) | d1 | d2 | d3 | d4 | d5 | d6 | d7 | d8 | d9 | d10 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 4,799 / 3.33 | 87 | 191 | 304 | 229 | **3,508** | 3,482 | 3,475 | 3,441 | 3,436 | 3,427 |
| 2 | 4,831 / 3.35 | 87 | 250 | 271 | 202 | **3,506** | 3,486 | 3,457 | 3,435 | 3,457 | 3,403 |
| 3 | 5,055 / 3.51 | 87 | 235 | 280 | 211 | **3,480** | 3,482 | 3,472 | 3,463 | 3,438 | 3,391 |

On seed 1 from day 5, `higherPriorityCondition` runs at 3,167–3,253 per day and `suspensionOverflow` at 3,044–3,143 per day. Of the post-food-out goal adoptions, 15,760 of 19,428 re-adopt the same goal key the colonist adopted on the tick before (`consec.mjs`). C1 did not change this: confrontations on these runs are 0–4 per day.

## 2. Root cause (unchanged by C1 and v9)

`prototype/src/simulation/tick.ts`, Phase 4 interruption / suspension-resolved block (L745–789 on `ed5ec5b`):

```ts
const tierCandidates = generateCandidates(structuralSnapshot, rt.colonist.needs, rt.colonist.identity.baseTraits);
const outranksCurrent = tierCandidates.some((c) => c.tier < rt.colonist.currentGoal!.tier);   // interruption
const outranksSuspended = tierCandidates.some((c) => c.tier < rt.colonist.suspendedGoal!.tier); // resume check
```

1. `generateCandidates` (`decision/goals.ts`) does not check actionability, by design. `criticalNeed:hunger` stays a tier-2 candidate while hunger is critical, even when `foodStock` is 0 (`task/tasks.ts` `checkAvailability`: "no food stock").
2. Both checks count any outranking candidate, actionable or not. So a blocked one fires `higherPriorityCondition` every tick it exists, the Phase 5 decision cannot adopt it (decision-loop §3: only actionable candidates win), falls through, and re-commits the same goal with a fresh execution. Next tick the same thing happens, and the copy suspended one tick ago is dropped as `suspensionOverflow`.
3. The same flaw exists before food runs out. In Stage 2, `lowNeed:safety`, `lowNeed:social` and `lowNeed:purpose` never have a serving task (`tasks.ts` `candidateTaskIdsFor` returns `[]` for them), so a colonist with any of these low interrupts its tier-5 goal (idle, conversation, comfort) on every tick it is low. This is smaller in volume, but it cuts real activities short (§6.2).
4. The resume check has the mirror problem. After a meal is blocked mid-way (food runs out), the parked work goal cannot resume while hunger is still critical, so the Phase 5 decision commits a second, fresh copy of the same work goal next to the parked one (§4, S3).

## 3. Option A — the rule

**R1 (interruption).** An active current goal of tier *T* is interrupted only if some candidate *c* has `c.tier < T` **and** *c* is actionable: `c.tier === 1`, or `candidateActionability(c.source, c.relatedNeed, c.relatedColonistId, c.relatedSocialTaskId, skills, structuralSnapshot).found`.

**R2 (suspension resolved).** A suspended goal of tier *T* resolves when no candidate meets the same predicate for *T*. R1 and R2 call one helper, so the two checks cannot drift apart.

Spike change (the whole diff, `c1v9/optionA.diff`): import `candidateActionability` in `tick.ts`, add one local helper `outranksActionably(tier)` next to `tierCandidates`, and use it at the two call sites. No new state, no tuning constant, no save-format change.

Why this is consistent with the existing design:

- decision-loop §3 already defines the Filter stage as "the highest tier containing at least one **actionable** candidate wins". A blocked candidate can never win a decision, so an interruption for it is a re-decision that cannot change the outcome. R1 applies §3's own definition to §2's trigger 2 ("a higher-priority condition appears").
- ADR-01's "Critical: overrides shift assignment and immediately seeks satisfaction" is kept: the interruption fires on the first tick satisfaction becomes possible (food returns → interrupt that tick, §4 S2). While no food exists, §3's fall-through already says the colonist continues at the next actionable tier.
- ADR-02 and decision-loop §2's commitment stickiness ("a colonist does not re-litigate their commitment every tick") are restored, not changed.
- Blocked candidates are still "re-checked at every re-decision" (§3): they still appear in `blockedCandidates` whenever a real trigger fires. In addition, Phase 4 now asks each tick whether a blocked outranking candidate has become actionable; that query is the condition that makes it a trigger again.

Why the structural snapshot is enough for R1/R2: actionability of a tier 1–4 candidate reads only module function, `foodStock`, policy permission and skills (`tasks.ts` `checkEligibility` / `checkAvailability`). `nearbyColonists`, the only field the Phase 5 snapshot adds, is read only by tier-5 social candidates, and a tier-5 candidate can never satisfy `c.tier < T`. `world` is not written between Phase 4 and the end of Phase 5 (`tick.ts`: the only reassignment of `world` after L595 is in the execution & consequences phase, Phase 6, L1173). So R1's answer equals what the Phase 5 Filter stage would decide for every candidate that can outrank.

Tier 1 is exempt, exactly as in `decide.ts` (`filterToWinningTier`: tier 1 is adopted unconditionally, never queried). Stage 1/2 generate no survival candidates (`goals.ts` `generateSurvivalCandidates` returns `[]`), so this branch cannot be exercised end to end today (§9).

## 4. Scenario tests (`c1v9/foodOut193.spike.test.ts`)

One colonist, hand-built states, run with `bun test` against both builds:

| # | Scenario | Expectation (Option A) | `main` | `optA` |
|---|---|---|---|---|
| S1 | Working (tier 3, 5 ticks of progress), hunger 0.05 (critical), `foodStock` 0, 30 ticks | No `higherPriorityCondition`, no decision, no new execution; same goal (adopted at tick 5), work progress 5 → 35 | fail (30 interruptions) | pass |
| S2 | S1's state, then `foodStock` set to 50 | Interrupt on the very next tick, `criticalNeed:hunger` adopted, work parked; work later resumes as the original goal (adopted at tick 5) with its 35+ ticks of progress | fail (work resumes as a fresh goal) | pass |
| S3 | Working, hunger 0.05, `foodStock` 0.1 (2 ticks of eating) | Hunger interrupts; the meal is blocked when food runs out; the parked work goal resumes (`suspensionResolved`, same goal, its progress kept); then 20 ticks with no interruption and no decision | fail (no resume; a fresh work goal is committed next to the parked one, then churn every tick) | pass |
| S4a | Free time on `voluntary:idle` (tier 5), Purpose 0.3 (low, no serving task), food present, 20 ticks | No interruption, no decision | fail (20 interruptions) | pass |
| S4b | Free time on `voluntary:idle`, hunger 0.3 (low, not critical), food present | Interrupt on the first tick, `lowNeed:hunger` adopted (control: an actionable tier 4 still interrupts) | pass | pass |
| S4c | Free time on `voluntary:idle`, hunger 0.3, `foodStock` 0, 20 ticks | No interruption, no decision | fail (20 interruptions) | pass |

**Why R2 must use the same rule.** A third build applied R1 only (resume check unchanged). S1, S2, S4a–c pass, S3 fails: after the blocked meal the colonist works on a fresh copy of `shiftAssignment:work` (adopted at tick 13, progress 1) while the original copy (adopted at tick 5, progress 5) stays parked with the same key for the rest of the 400-tick probe, because a blocked tier-2 hunger candidate still "outranks" it. That is a current-plus-suspended duplicate of one key, the state class that #183 / #184 (F1) had to guard against. With R1 and R2 together the parked goal resumes and no duplicate exists.

## 5. Real runs — same commit, same seeds, both builds

Window "pre" = ticks before `foodStock` first reaches 0; "post" = from then on. Decisions are per colonist per day. Wall time is measured inside `tick()` only (save serialization excluded), single run per cell, runs sequential on a shared 4-core machine: treat it as rough. Save = v9 `serialize()` length.

### 5.1 8 colonists × 10 days

| Seed | Build | Food 0 (tick) | Decisions / col-day pre → post | `higherPriorityCondition` / day post | Events / day post | Tick ms / day pre → post | Save MB end of day 3 → day 10 |
|---|---|---|---|---|---|---|---|
| 1 | main | 4,799 | 25.5 → **391.8** | 2,892 | 39,674 | 449 → 1,235 | 6.30 → **88.13** |
| 1 | optA | 4,947 | 24.8 → **21.2** | 136 | 19,379 | 358 → 837 | 6.14 → **21.93** |
| 2 | main | 4,831 | 26.2 → **392.2** | 2,896 | 39,673 | 323 → 1,106 | 6.60 → **88.14** |
| 2 | optA | 5,075 | 23.1 → **26.2** | 174 | 20,059 | 395 → 833 | 5.94 → **22.68** |
| 3 | main | 5,055 | 25.1 → **401.3** | 2,960 | 40,028 | 365 → 1,165 | 6.61 → **88.00** |
| 3 | optA | 5,069 | 23.9 → **23.3** | 152 | 19,753 | 386 → 815 | 5.91 → **22.19** |

Decisions per day, Option A: seed 1 `87 155 338 179 154 159 188 188 164 183`; seed 2 `87 188 244 206 233 216 219 225 195 192`; seed 3 `87 210 250 165 205 189 168 195 197 213`. Total time inside `tick()` for the 10 days: main 9.7 / 8.4 / 8.8 s, optA 6.7 / 6.8 / 6.6 s.

### 5.2 3 colonists × 14 days

| Seed | Build | Food 0 (tick) | Decisions / col-day pre → post | `higherPriorityCondition` / day post | Events / day post | Tick ms / day pre → post | Save MB day 14 |
|---|---|---|---|---|---|---|---|
| 1 | main | 12,720 | 31.4 → **394.3** | 1,089 | 15,139 | 256 → 558 | **26.79** |
| 1 | optA | 13,397 | 31.6 → **32.5** | 84 | 8,055 | 279 → 557 | **12.86** |
| 2 | main | 12,727 | 29.8 → **378.9** | 1,045 | 14,841 | 229 → 555 | **26.16** |
| 2 | optA | 12,746 | 31.4 → **29.3** | 75 | 7,541 | 247 → 458 | **12.34** |
| 3 | main | 12,714 | 31.6 → **402.7** | 1,119 | 15,285 | 233 → 619 | **26.68** |
| 3 | optA | 13,620 | 31.7 → **19.7** | 47 | 7,133 | 244 → 382 | **12.08** |

At 3 colonists the wall-time gain is small (total 5.1 / 4.9 / 5.3 s main vs 5.2 / 4.5 / 4.0 s optA): the per-tick actionability queries cost about what the removed churn saved.

### 5.3 Determinism, save/load, replay (every run above)

- Same build, same seed, separate process: final save SHA-256 identical (8 col seed 1: main `59d1b122…`, optA `e816eb35…`).
- Save/load round trip: a v9 save from the end of day 2, 3, 5 and 9, loaded and run to the end, gives a final save byte-identical to the uninterrupted run (12/12 runs, both builds).
- `verifyReplay` from the loaded day-2 save to the final state: `match` (12/12).

### 5.4 What the numbers do and do not say

- **Food-out churn is gone.** 8 colonists: post-food-out decisions per colonist-day go from 392–401 to 21–26, which is 0.85–1.13× the same build's pre-food-out rate (the issue's acceptance bound is ≤ 2×). 3 colonists: 379–403 → 20–33 (0.62–1.03×).
- **Save growth.** Day-10 save at 8 colonists: 88.0–88.1 MB → 21.9–22.7 MB. Day-14 save at 3 colonists: 26.2–26.8 MB → 12.1–12.9 MB. These are this spike's own before/after numbers on `ed5ec5b`; they are not added to ADR-27's v9 reduction or to the older `600eb20` spike.
- **Pre-food-out behaviour also changes**, because blocked tier-4 Safety/Social/Purpose candidates stop interrupting tier-5 goals (§2 point 3). Trajectories diverge from day 2, so per-day pre-food-out numbers are not a like-for-like pair, and the food-out tick moves (by +14 to +906 ticks; never earlier in these 6 seed/size pairs). Before food-out, the pre-window rate is close on both builds (8 colonists 23.1–24.8 vs 25.1–26.2).
- **Residual consecutive-tick re-decisions are a different, pre-existing pattern.** 8 colonists seed 1, post-food-out, Option A: 863 goal adoptions follow an adoption by the same colonist on the previous tick, none with the same key; 756 of them are `criticalNeed:rest → shiftAssignment:work`. `main` shows the same pattern before food runs out (309 `criticalNeed:rest → shiftAssignment:work`, 82 `criticalNeed:hunger → shiftAssignment:work`). Cause, seen in S2's trace on both builds: the parked work goal resumes on the tick the need climbs back above its critical threshold, because the remaining `lowNeed` candidate (tier 4) does not outrank tier-3 work, so the meal or sleep ends far below the satisfaction point and the need drops back to critical a few ticks later. Out of scope here (§9); proposed as a separate issue.
- Conflict numbers in these runs are pre-C2 and are not for tuning.

## 6. Effect on existing tests

`bun test` on `main` `ed5ec5b`: 772 pass. On the Option A build: 763 pass, 4 fail, 1 error (one `describe` block aborted, so 5 of its tests did not run). No failure is in serialization, replay or determinism tests.

### 6.1 F1 regression tests ×3 (`simulation/tick.test.ts` "F1: offer expiry…", "F1: a double-booking cancellation…", "F1 guard: a cancelled re-commit…")

Their fixture (`lowPurposeOfferState`) reaches the F1 path through a blocked `lowNeed:purpose` interrupting a tier-5 conversation, after which Phase 5 re-commits the same key. Under Option A that interruption no longer happens, so the fixture no longer reaches the path. Argument that the path is unreachable through `tick()` under Option A: a re-commit of the interrupted key needs an interruption whose outranking candidate the Phase 5 Filter does not adopt; under R1 the outranking candidate is actionable on a snapshot that agrees with Phase 5 for every candidate of tier 1–4 (§3), and the Filter adopts the highest actionable tier. Proposal for the code PR: keep #184's guard code unchanged as a safeguard, and replace the three tests' expectation with "this fixture no longer interrupts and the offer resolves normally", stating why in the test comment. Open question Q4.

### 6.2 Slice 9 Comfort real-run test (`tick.test.ts` "…cannot reach ADR-16 relational-memory significance on its provisional tuning")

| | `main` | `optA` |
|---|---|---|
| Ticks c1 spends in `comfort` over one free period | 333 | 479 |
| c1 → zeke affinity at the end | 13.32 | 19.16 |
| Relational memory formed | no | yes |

On `main` the Comfort ends at step 333 because a blocked `lowNeed:purpose` interrupts it and the re-decision picks `voluntary:idle` (probe: every one of the 3 interruptions lists `lowNeed:purpose` as the only blocked candidate). Counterfactual on `main` itself, no rule change: the same fixture with c1's Purpose started at 0.9 instead of 0.5 (so it never drops below its low threshold, 0.4, within the free period, and no blocked `lowNeed:purpose` candidate exists) gives 479 Comfort ticks, affinity 19.16 and a relational memory, identical to Option A. So the difference is caused by the blocked-candidate interruption alone. So the recorded Stage 2 observation "Comfort's provisional delta cannot reach significance across a whole free period" was produced by this bug, not by the tuning; the validation plan's revision-4 note that hunger-decay interruption explains the shortfall does not match this probe. Under Option A an accepted Comfort sustained through the free period does form a relational memory, which is the first branch of `stage-2-validation-plan.md` §10 ("forms a relational memory … when ADR-16's significance criteria are met"). No tuning changes. The code PR would flip this test's expectation and correct the plan's note. Open question Q3.

### 6.3 #170 real-run pin (`main.test.ts` "#170 — an interaction-formed relational memory changes a later choice in a real run")

The seed-31 trajectory changes from day 2, the memory formed at tick 14404 on `main` does not form, and the block's setup throws (`target` undefined), aborting its 5 tests. The code PR re-pins it the same way C1 did (`design/confrontation-runaway-fix.md` §6.6 route (b)): search seeds over 14 days on the new build for a run where an interaction-formed relational memory flips a later choice, with the counterfactual and save/load checks unchanged. Same-build replay only.

## 7. Documents, ADR, save format

- **`design/decision-loop.md` amendment (Tier 3, v0.1.0 → v0.2.0)**, proposed text:
  - §2 trigger 2: "A higher-priority condition appears — an **actionable** candidate of a higher tier exists (§3's definition). A blocked higher-tier candidate does not interrupt; it becomes a trigger on the tick it becomes actionable."
  - §2 trigger 6: "Resolution of the condition that caused a suspension — no actionable candidate of a higher tier than the suspended goal remains (same test as trigger 2)."
  - DQ-D5: first half answered for interruption ("a blocked candidate re-checks every tick for actionability, without a re-decision; it re-decides when it becomes actionable"). The second half (Blocked-state onset, any player-visible signal for a starving colonist who keeps working) stays open.
- **ADR.** Proposed: no new ADR. ADR-01's order and ADR-02's condition-triggered rule are kept, and the change applies decision-loop §3's existing actionability definition. However, `ai-studio/governance/change-management.md` ("What Triggers an ADR") lists "a choice where multiple reasonable alternatives existed and were evaluated", which this is. Open question Q2.
- **Save format:** unchanged (v9). No new field.
- **Replay contract:** same-build replay only. A save or trace made on a build before this change replays differently after it (behaviour change), as with #170 and C1.
- **`design/stage-2-validation-plan.md`:** correct the Comfort note (§6.2) in the code PR.

## 8. Other options (from #193, not re-measured in this round)

- **B. Edge-triggered interruption** (interrupt only when an outranking key is new since the last decision): needs per-colonist memory of blocked keys, so a new state field and a save-format change right after v9. Not needed if A holds.
- **C. Retry pacing** (a blocked candidate may re-interrupt at most once per N ticks): adds a tuning constant and state, keeps churn at 1/N, and is a clock-triggered re-decision, which decision-loop §2 rules out.
- **D. Re-commit of the same key resumes the parked execution**: mitigation only; keeps the per-tick decisions and log growth.

A was evaluated first because it is the smallest change, adds no state, and §5 shows it meets the issue's acceptance bound on every seed.

## 9. Limits and noticed issues

- Tier 1's exemption is not exercised (no survival candidates exist yet).
- "Food returns" is tested only in a hand-built scenario (S2). No real run restocks food, so post-food-out real-run numbers are permanent starvation.
- A colonist at hunger 0 keeps working with no visible signal (DQ-D5 second half). Not changed here.
- Wall time is single-run and rough; the 3-colonist runs show no clear gain.
- **Noticed, out of scope — critical-edge oscillation** (§5.4): a critical-need goal ends when the need leaves "critical", not at its satisfaction point, because the resume check lets the parked tier-3 goal back in as soon as only a tier-4 candidate remains. Present on `main` before food-out. It is now the largest source of back-to-back re-decisions. Opened as its own issue on the Human's request; it is a decision-loop §2 / goal-system Risk 3 question, not part of #193.
- **Noticed for #177:** time per simulated day still grows within a run on both builds (8 colonists optA: 242 ms on day 1 → 1,058 ms on day 10).

## 10. Acceptance criteria for the code PR

- [ ] R1 and R2 implemented through one helper in `tick.ts`; no other `prototype/src` behaviour change; no tuning constant changed.
- [ ] Scenario tests S1–S4c added to `simulation/tick.test.ts` with the expectations in §4.
- [ ] §6's tests updated as decided under Q3/Q4, and the #170 pin re-found by seed search; each change explained in the PR.
- [ ] 8 colonists × 10 days, seeds 1–3: post-food-out decisions per colonist-day ≤ 2× the same run's pre-food-out rate (spike: 0.85–1.13×). 3 colonists × 14 days, seeds 1–3, reported.
- [ ] Same-build determinism (two processes, same SHA-256), save/load round trip and `verifyReplay` from a mid-run save, on 8 colonists × 10 days.
- [ ] Full `prototype` suite and `tsc` pass in CI.
- [ ] `decision-loop.md` amended (or ADR written) per Q2, with Human approval recorded.

### 10.1 Review checks the Human asked for (must be shown in the code PR, not only asserted)

- **F1 does not regress.** #184's guard code stays unchanged. The PR shows (a) the three F1 tests' fixtures now take the normal path and why (§6.1), (b) the code-level argument in §6.1 checked against the final diff, and (c) no crash and no current-plus-suspended duplicate of one key in the real runs of §5 (8 colonists × 10 days and 3 colonists × 14 days, seeds 1–3), counted by a scan of every tick.
- **Comfort changes because of the new rule.** The PR includes the §6.2 counterfactual as a test or a recorded run on the PR's base: on `main`, the same fixture without a low Purpose already reaches 479 Comfort ticks and significance; with a low Purpose it stops at 333 only because of blocked `lowNeed:purpose` interruptions. The Option A result must equal the no-low-Purpose `main` result.
- **The new #170 seed shows the whole cause and effect, not just a passing test.** The re-pinned test must assert each link on the new seed: the relational memory forms from real interactions (which ones, at which ticks), removing exactly that memory one tick before the decision flips the later choice away from the remembered person (ADR-18 D9 person-match), and save/load continuation stays byte-identical. The PR reports how many seeds were searched and how many qualified, and that no tuning or fixture was hand-tuned.

## 11. Implementation scope after approval

1. `prototype/src/simulation/tick.ts` — the helper and two call sites (§3).
2. `prototype/src/simulation/tick.test.ts`, `prototype/src/main.test.ts` — §4 tests, §6 updates.
3. `design/decision-loop.md` — §7 amendment (or the ADR).
4. `design/stage-2-validation-plan.md` — Comfort note.

Separate PR from this design document. Sequencing: #177's baseline (C1 + v9, before this fix) lands first, per the Human's order, so Stage 3 keeps a measured before/after.

## 12. Open questions for Human

- **Q1:** Adopt Option A (R1 + R2) as the rule for #193?
- **Q2:** Amend `decision-loop.md` only, or write a short ADR as well?
- **Q3:** Accept that the Slice 9 Comfort finding reverses (a sustained Comfort now forms a relational memory) and correct the test and the plan note in the code PR?
- **Q4:** Keep the F1 guard code and re-target its three tests as in §6.1?

## 13. Decision Log

| Date | Decision | By |
|---|---|---|
| 2026-12-24 | Evaluate Option A first; keep the tier 1 exception; one rule for interruption and suspension-resume; compare against C1 + v9 on the same seeds; no tuning change | Human (task brief) |
| 2026-12-24 | Option A recommended (this document) | Claude (Planner) — pending Human |
| 2026-12-24 | Open this as a plan-only Draft PR after #177's Draft PR (#197); answer Q1–Q4 before any code; critical-edge eat/sleep goes to its own issue | Human (#193 thread) |

## 14. Kanban Update

- **Card:** #193
- **Status:** design drafted; awaiting ChatGPT design review, then Human choice (Q1–Q4)
- **Changed files:** `design/blocked-candidate-interruption.md` (new)
- **Next:** Human picks; code PR per §11 after #177's baseline

## Changelog

- **0.1.1 (2026-12-24):** §6.2 adds the Comfort counterfactual on `main` (Purpose 0.9 → 479 ticks, 19.16, memory forms); §10.1 adds the three review checks the Human asked for (F1, Comfort, #170). Plan-only PR per Human; code waits for Q1–Q4.
- **0.1.0 (2026-12-24):** first draft — root cause re-checked on `ed5ec5b`, Option A rule, scenario tests, same-commit measurements, test impact, documentation/ADR determination.
