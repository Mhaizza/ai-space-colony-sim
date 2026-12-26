# Design — Blocked Higher-Tier Candidates Must Not Interrupt (#193)

**Version:** 0.2.1 (records the Human's decisions; content otherwise as v0.2.0, ChatGPT round 2 Approved at `ad9a4d1`)
**Phase:** Phase 3 — Stage 3 (food-out decision churn)
**Status:** Approved (plan and ADR only). ChatGPT review round 1 (PR #198 at `5ac23fc`) returned Changes requested; v0.2.0 addressed it; round 2 at `ad9a4d1` Approved for the plan and ADR-28. Human decisions 2026-12-25 (#193 thread): Q1–Q4 answered as in §12, ADR-28 Accepted. Plan only: no `prototype/src` change is made by this document. The code (Option A) merged as PR #201 (`9fdc7ec`, 2026-12-24), after #177's baseline (PR #197), with no tuning change; #193 closed as completed on 2026-12-24.
**Author:** Claude (Planner)
**Tracks:** GitHub issue #193. Related: #177 (Stage 3 measurement — runs first, per Human), #176 (C1 merged as #194; C2 merged as #202 after ADR-26 was Accepted; #176 closed), #186 / ADR-27 (save v9, merged as #195).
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

**Tier 1 exception (stated exactly, review P2).** A tier-1 (station survival) candidate counts as outranking in R1 and R2 **whether or not it is actionable**: it interrupts any goal of tier 2–5 and keeps any suspended goal of tier 2–5 parked for as long as it exists. This mirrors `decide.ts` (`filterToWinningTier`: tier 1 is adopted unconditionally and never queried for actionability; ADR-01 "immediate behavioral override, all colonists, no exceptions"; personality-traits B6). Stage 1/2 generate no survival candidates (`goals.ts` `generateSurvivalCandidates` returns `[]`), so this branch cannot be reached through `tick()` today. It is therefore tested at the predicate level (§10): the code PR exports the predicate as a pure function and unit-tests it with a synthetic tier-1 candidate that has no serving task.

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

**Why they fail.** Their fixture (`lowPurposeOfferState`) reaches the F1 path through a blocked `lowNeed:purpose` interrupting a tier-5 conversation, after which Phase 5 re-commits the same key. Under Option A that interruption no longer happens, so the fixture no longer reaches the path. Argument that the path is unreachable through `tick()` under Option A: a re-commit of the interrupted key needs an interruption whose outranking candidate the Phase 5 Filter does not adopt; under R1 the outranking candidate is actionable on a snapshot that agrees with Phase 5 for every candidate of tier 2–4 (§3), and the Filter adopts the highest actionable tier. A tier-1 candidate is adopted unconditionally, so it is never followed by a same-key re-commit either.

**What the code PR does (review P1-1: the guard must keep real tests, not only a run scan).**

1. #184's guard code (`abandonInitiatorGoal` in Phase 6 of `tick.ts`) stays unchanged in behaviour.
2. The three tests are re-targeted to the normal path ("this fixture no longer interrupts and the offer resolves normally"), with the reason in the test comment.
3. **Pre-#193 v9 regression fixtures.** A v9 save written by `main` before #193 can still hold the F1 duplicate (the same goal key in the current and suspended slots, backed by one pending offer), and v9 saves keep loading after this change. The code PR commits such saves as test fixtures, generated on `main` `ed5ec5b` by the existing F1 fixtures run for one tick (generator and checker in the project files `c1v9/f1-fixtures/`), and asserts on the Option A build, after each event: the expected slots and offer status, `validateSimulationState`, and a save/load round trip that is byte-identical. Spike results on the Option A build:

| Fixture (generated on `main`) | Next tick on Option A | Slots after | Validate / save-load |
|---|---|---|---|
| Duplicate + pending offer, offer expires next tick (seed 1) | `suspensionResolved`, offer `expired`/`timeout` | current and suspended both cleared | pass / byte-identical |
| Duplicate + pending offer, current copy has no execution, suspended copy has a parked `conversation` execution (seed 6) | `suspensionResolved`, `executionResumed`, offer `accepted`, `executionBegun` | one active copy running `conversation`, suspended slot empty | pass / byte-identical |

   The code PR's parked fixture must give the parked execution non-zero progress (the spike's had 0), so the test can tell whether the accepted offer on the resume tick keeps the resumed progress or restarts it, and must assert which happens. If it restarts, that is reported as a finding, not hidden.
4. **Cancellation branch.** A loaded state cannot reach the double-booking cancellation of the duplicate's own offer: load validation allows one pending offer per responder (ADR-21 D5, checked in the spike: a fixture with two pending offers to `zeke` is rejected on load), and offer ids only grow, so no lower-id pending offer for the same responder can exist or appear later. To keep this branch tested, the code PR moves the slot-clearing logic of `abandonInitiatorGoal` into an exported pure function (no behaviour change) and unit-tests it: duplicate with no executions → both slots cleared; current copy with a running execution → kept; suspended copy with a parked execution → kept together with its execution; only one slot holding the key → only that slot cleared. The existing in-tick F1 guard tests that still pass under Option A (for example "a new offer expiring the tick its key's parked execution resumes leaves the resumed execution running") stay unchanged.

### 6.2 Slice 9 Comfort real-run test (`tick.test.ts` "…cannot reach ADR-16 relational-memory significance on its provisional tuning")

| | `main` | `optA` |
|---|---|---|
| Ticks c1 spends in `comfort` over one free period | 333 | 479 |
| c1 → zeke affinity at the end | 13.32 | 19.16 |
| Relational memory formed | no | yes |

On `main` the Comfort ends at step 333 because a blocked `lowNeed:purpose` interrupts it and the re-decision picks `voluntary:idle` (probe: every one of the 3 interruptions lists `lowNeed:purpose` as the only blocked candidate). Counterfactual on `main` itself, no rule change: the same fixture with c1's Purpose started at 0.9 instead of 0.5 (so it never drops below its low threshold, 0.4, within the free period, and no blocked `lowNeed:purpose` candidate exists) gives 479 Comfort ticks, affinity 19.16 and a relational memory, identical to Option A. So the difference is caused by the blocked-candidate interruption alone. The variable is c1's Purpose: it starts at 0.5, decays 0.0003 per tick and crosses its low threshold 0.4 after about 333 ticks, the exact step where the Comfort ends. The recorded Stage 2 observation "Comfort's provisional delta cannot reach significance across a whole free period" was produced by this bug, not by the tuning; the validation plan's revision-4 note that hunger-decay interruption explains the shortfall does not match this probe. Under Option A an accepted Comfort sustained through the free period does form a relational memory, which is the first branch of `stage-2-validation-plan.md` §10 ("forms a relational memory … when ADR-16's significance criteria are met"). No tuning changes. The code PR flips this test's expectation and adds the counterfactual as its own test (same fixture on the Option A build and, as recorded evidence, on `main` with Purpose 0.9). The old observation is kept as history in `stage-2-validation-plan.md`: the note is not deleted but marked superseded by #193, with the variable and the counterfactual stated. Open question Q3.

### 6.3 #170 real-run pin (`main.test.ts` "#170 — an interaction-formed relational memory changes a later choice in a real run")

The seed-31 trajectory changes from day 2, the memory formed at tick 14404 on `main` does not form, and the block's setup throws (`target` undefined), aborting its 5 tests. The replacement must meet the same four requirements C1 was held to, unchanged (`design/confrontation-runaway-fix.md` §6.6, from `design/relational-memory-influence.md` §7 F2 / §8; review P1-2):

1. **Real interaction, on its own.** The memory forms inside `run()` from a real interaction: the formation tick carries an interaction on that pair, and the interaction deltas inside the formation window reach `relationshipChangeSignificance` (15) on their own, with no atrophy share and no cool-off share.
2. **Counterfactual.** Removing exactly that one memory, one tick before the later decision, flips that decision, and every other decision-log row is identical.
3. **Save/load.** A save after formation and before the decision, loaded and continued, is byte-identical to the uninterrupted run.
4. **Nothing hand-authored.** Default roster, default tuning, seed found by a real search.

Search order, as in C1 §6.6: (a) a positive interaction-formed memory that flips a later choice toward the remembered colonist; (b) a negative Confrontation-formed memory, including the cumulative route (two or more Confrontations on the same pair at least W apart, |−24| ≥ 15), runs of at least 14 days. The PR reports every seed searched and which qualified. **If seeds 1–50 give no scenario that meets all four, the code PR stops and brings it to the Human; it does not lower any requirement, hand-author a fixture or change tuning.** Same-build replay only.

## 7. Documents, ADR, save format

- **ADR-28 (new, Accepted 2026-12-25, in this PR):** `ai-studio/adr/0028-actionable-interruption-rule.md` records R1, R2, the tier-1 exception, the snapshot argument and the options weighed (A–D). `ai-studio/governance/change-management.md` ("What Triggers an ADR") requires an ADR for "a choice where multiple reasonable alternatives existed and were evaluated", which this is (review P2). Number: 0026 is held by the C2 cool-off ADR (drafted in its own thread, not on `main` yet) and 0027 is save v9, so this takes 0028; checked against `main` `ed5ec5b` and open PRs on 2026-12-24. ADR-28 must be Accepted before the code PR starts.
- **`design/decision-loop.md` amendment (Tier 3, v0.1.0 → v0.2.0)**, made in the code PR after ADR-28 is Accepted, proposed text:
  - §2 trigger 2: "A higher-priority condition appears — a candidate of a higher tier exists that is **actionable** (§3's definition), or is a tier-1 survival candidate (tier 1 is never filtered by actionability, ADR-01). A blocked tier 2–4 candidate does not interrupt; it becomes a trigger on the tick it becomes actionable (ADR-28)."
  - §2 trigger 6: "Resolution of the condition that caused a suspension — no candidate of a higher tier than the suspended goal remains that is actionable or tier 1 (the same test as trigger 2, ADR-28)."
  - DQ-D5: first half answered for interruption ("a blocked tier 2–4 candidate is re-checked every tick for actionability, without a re-decision; it re-decides when it becomes actionable"). The second half (Blocked-state onset, any player-visible signal for a starving colonist who keeps working) stays open.
- **Save format:** unchanged (v9). No new field.
- **Replay contract:** same-build replay only. A save or trace made on a build before this change replays differently after it (behaviour change), as with #170 and C1. Pre-#193 v9 saves still load (§6.1 point 3).
- **`design/stage-2-validation-plan.md`:** mark the Comfort note superseded by #193, keeping the old text as history (§6.2).

## 8. Other options (from #193, not re-measured in this round)

- **B. Edge-triggered interruption** (interrupt only when an outranking key is new since the last decision): needs per-colonist memory of blocked keys, so a new state field and a save-format change right after v9. Not needed if A holds.
- **C. Retry pacing** (a blocked candidate may re-interrupt at most once per N ticks): adds a tuning constant and state, keeps churn at 1/N, and is a clock-triggered re-decision, which decision-loop §2 rules out.
- **D. Re-commit of the same key resumes the parked execution**: mitigation only; keeps the per-tick decisions and log growth.

A was evaluated first because it is the smallest change, adds no state, and §5 shows it meets the issue's acceptance bound on every seed.

## 9. Limits and noticed issues

- Tier 1's exemption cannot be reached through `tick()` (no survival candidates exist yet); it is covered only by the predicate-level test (§10).
- "Food returns" is tested only in a hand-built scenario (S2). No real run restocks food, so post-food-out real-run numbers are permanent starvation.
- A colonist at hunger 0 keeps working with no visible signal (DQ-D5 second half). Not changed here.
- Wall time is single-run and rough; the 3-colonist runs show no clear gain.
- **Noticed, out of scope — critical-edge oscillation** (§5.4): a critical-need goal ends when the need leaves "critical", not at its satisfaction point, because the resume check lets the parked tier-3 goal back in as soon as only a tier-4 candidate remains. Present on `main` before food-out. It is now the largest source of back-to-back re-decisions. Opened as its own issue on the Human's request; it is a decision-loop §2 / goal-system Risk 3 question, not part of #193.
- **Noticed for #177:** time per simulated day still grows within a run on both builds (8 colonists optA: 242 ms on day 1 → 1,058 ms on day 10).

## 10. Acceptance criteria for the code PR

- [x] ADR-28 Accepted by the Human (2026-12-25). [ ] #177's baseline merged to `main` before the code PR starts.
- [ ] R1 and R2 implemented through one exported pure predicate (candidates, tier, skills, snapshot → boolean), used at both call sites in `tick.ts`; no other `prototype/src` behaviour change; no tuning constant changed; no new state.
- [ ] Predicate-level tests: an actionable lower-tier-number candidate outranks; a blocked tier 2–4 candidate does not; a synthetic **tier-1** candidate with no serving task **does** outrank; a candidate of equal or lower priority never does.
- [ ] Scenario tests S1–S4c added to `simulation/tick.test.ts` with the expectations in §4.
- [ ] F1: the three tests re-targeted, the pre-#193 v9 fixtures and the pure-function tests of §6.1 added.
- [ ] Comfort: test flipped, counterfactual test added, validation-plan note marked superseded (§6.2).
- [ ] #170: re-pinned under all four requirements of §6.3, or stopped and brought to the Human.
- [ ] 8 colonists × 10 days, seeds 1–3: post-food-out decisions per colonist-day ≤ 2× the same run's pre-food-out rate (spike: 0.85–1.13×). 3 colonists × 14 days, seeds 1–3, reported.
- [ ] Same-build determinism (two processes, same SHA-256), save/load round trip and `verifyReplay` from a mid-run save, on 8 colonists × 10 days.
- [ ] Full `prototype` suite and `tsc` pass in CI.
- [ ] `decision-loop.md` amended per §7.

### 10.1 Review checks the Human asked for (must be shown in the code PR, not only asserted)

- **F1 does not regress.** The guard keeps real tests: the pre-#193 v9 fixtures (expiry, parked execution) with validation and byte-identical save/load after each event, and pure-function tests of the cancellation and keep-the-execution branches (§6.1). In addition, a scan of every tick of the §5 real runs finds no crash and no current-plus-suspended duplicate of one key; the scan supports the tests and does not replace them.
- **Comfort changes because of the new rule.** The counterfactual of §6.2 is in the PR: on `main`, the same fixture with Purpose 0.9 already reaches 479 Comfort ticks and significance; with Purpose 0.5 it stops at 333 only because of blocked `lowNeed:purpose` interruptions. The Option A result must equal the Purpose-0.9 `main` result.
- **The new #170 seed shows the whole cause and effect.** All four requirements of §6.3, each asserted in the test on the new seed, with the seed search reported; if none qualifies, stop.

## 11. Implementation scope after approval

1. `prototype/src/simulation/tick.ts` — the exported predicate and its two call sites (§3); `abandonInitiatorGoal`'s slot logic moved into an exported pure function with no behaviour change (§6.1).
2. `prototype/src/simulation/tick.test.ts`, `prototype/src/main.test.ts` and a predicate test file — §4, §6, §10 tests; pre-#193 v9 fixture files under the prototype's test fixtures.
3. `design/decision-loop.md` — §7 amendment.
4. `design/stage-2-validation-plan.md` — Comfort note marked superseded.

Separate PR from this design document and from ADR-28. Sequencing, per the Human: #177's baseline (C1 + v9, before this fix) lands on `main` first, so Stage 3 keeps a measured before/after; ADR-28 is Accepted before any code.

## 12. Human decisions (were open questions Q1–Q4)

Answered by the Human on 2026-12-25 (#193 thread), confirming ChatGPT round 1's recommendations:

- **Q1:** Option A, R1 + R2. No tuning change and no new state.
- **Q2:** ADR-28 Accepted, and `decision-loop.md` amended as in §7 (in the code PR).
- **Q3:** The new Comfort result is accepted; the old Slice 9 observation is kept as history with the variable and the counterfactual stated (§6.2).
- **Q4:** The F1 guard code stays; its three tests are re-targeted and the pre-#193 v9 regression fixtures are added (§6.1).

## 13. Decision Log

| Date | Decision | By |
|---|---|---|
| 2026-12-24 | Evaluate Option A first; keep the tier 1 exception; one rule for interruption and suspension-resume; compare against C1 + v9 on the same seeds; no tuning change | Human (task brief) |
| 2026-12-24 | Option A recommended (this document) | Claude (Planner) — pending Human |
| 2026-12-24 | Open this as a plan-only Draft PR after #177's Draft PR (#197); answer Q1–Q4 before any code; critical-edge eat/sleep goes to its own issue (#199) | Human (#193 thread) |
| 2026-12-25 | Round 1 Changes requested: fix the plan and send round 2; no implementation or merge now; #177's baseline on `main` before #193 code | Human (#193 thread) |
| 2026-12-25 | Round 2 Approved at `ad9a4d1` (plan and ADR only). Q1–Q4 as in §12; ADR-28 Accepted. Code PR separate, after #177's baseline is on `main`; no tuning change, no merge without the Human's word | Human (#193 thread) |

## 14. Kanban Update

- **Card:** #193
- **Status:** plan Approved (round 2 at `ad9a4d1`); Q1–Q4 decided; ADR-28 Accepted
- **Changed files:** `design/blocked-candidate-interruption.md` (new), `ai-studio/adr/0028-actionable-interruption-rule.md` (new, Accepted)
- **Next:** code PR per §11 once #177's baseline is on `main`

## Changelog

- **0.2.1 (2026-12-25):** records the Human's decisions: round 2 Approved at `ad9a4d1`, Q1–Q4 answered (§12), ADR-28 Accepted; Status and Decision Log updated. No other content change.
- **0.2.0 (2026-12-25):** closes ChatGPT round 1 (PR #198 at `5ac23fc`). P1-1: §6.1 keeps real F1 guard tests — pre-#193 v9 fixtures (expiry and parked execution, spike-checked on the Option A build with validation and byte-identical save/load) and pure-function tests for the cancellation branch, which a loaded state cannot reach (ADR-21 D5); §10.1 no longer lets a run scan stand in for them. P1-2: §6.3 restates C1 §6.6's four #170 requirements in full, with the stop rule. P2: §3 and §7 state the tier-1 exception exactly in R1/R2 and in the amendment text, §10 adds predicate-level tests, and ADR-28 is drafted (change-management requires an ADR when alternatives were evaluated). §6.2 states the Comfort variable and keeps the old note as history. §12 records round 1's recommended answers, pending the Human.
- **0.1.1 (2026-12-24):** §6.2 adds the Comfort counterfactual on `main` (Purpose 0.9 → 479 ticks, 19.16, memory forms); §10.1 adds the three review checks the Human asked for (F1, Comfort, #170). Plan-only PR per Human; code waits for Q1–Q4.
- **0.1.0 (2026-12-24):** first draft — root cause re-checked on `ed5ec5b`, Option A rule, scenario tests, same-commit measurements, test impact, documentation/ADR determination.
