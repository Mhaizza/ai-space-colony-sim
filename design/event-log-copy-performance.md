# Event-log copy cost: design for issue #196

**Status:** Draft design (no implementation). Base: `main` `74965bf52500613fb3e772b355b9851e0d3eae1f` (#202 C2).
**Tracks:** GitHub issue #196 (phase-3, performance).
**Scope:** root cause, baseline measurement, Options A–D, a proposed option, candidate "flat" criteria for the owner to choose, and a code-phase test plan. No source, test, tuning or save-format change is made here.
**ADR:** none proposed. The recommended option (B scoped to `run()`) does not change the `SimulationState` log shape (see §4). If the owner picks A or C instead, an ADR (next free number 0029; 0030 is reserved by #199) is needed before code.

Raw evidence lives in `_evidence-196/` next to this branch's root (see §2.1).

## 1. Root cause (from reading the code at 74965bf)

1. `tick()` (`prototype/src/simulation/tick.ts:599`) leaves through `finish()` (`tick.ts:386`). `finish()` calls
   `appendTickRecords(state.eventLog, state.decisionLog, state.clock.tick, events)` (`tick.ts:387`).
2. `appendTickRecords` (`prototype/src/records/logs.ts:101-124`) builds the tick's new records, then returns
   `eventLog.concat(newEventRecords)` and, when the tick has a decision, `decisionLog.concat(newDecisionRecords)`.
   Only a tick with zero events returns the old arrays unchanged (`logs.ts:107-109`).
3. `concat` copies the whole existing array. So each tick costs O(L) where L is the log length so far, and a run of T ticks costs O(T × L) ≈ O(T²) for both logs. #180 / PR #185 removed the older per-*event* copy; the per-*tick* copy is what remains.
4. `BASE_TICKS_PER_STEP = 1` and `TICKS_PER_DAY = 1440`, so a day makes about 1,440 `eventLog` copies plus one `decisionLog` copy per tick that has a decision (measured: 1,463–1,523 `concat` calls per full day, §2.3).
5. Nothing else in `tick()` reads `state.eventLog` / `state.decisionLog`; `validateSimulationState` does not read the logs. The other readers run once per call, not per tick:
   - `core/serialization.ts`: `encodeEventLog` (map, O(L)), `assertDecisionLogMatchesEventLog` (`:747`) and `assertCanonicalStressEvents` (`:776`) on serialize; `rebuildDecisionLog` (`:688`) on load (ADR-27 D1).
   - `inspection/inspector.ts:125,131` `recentEvents` / `recentDecisions`: `slice(-limit)` then a detached JSON copy.
   - `replay/replay.ts:161` `compareTraces` compares both logs index by index; `verifyReplay` (`:183`) runs `run(initial, ticks)` and compares against `expected`. `STATE_FIELDS` (`:135`) does not include the logs.
6. Both logs are plain arrays, readonly by type only. `records/logs.test.ts:87-93` asserts the input log is not mutated and that the result is **not** frozen.
7. Callers that loop `tick()`: `simulation/run.ts:79-96` (`run()`, used by `main.ts` `demoRun`/`continueRun`/`verifySaveReplay` and by `verifyReplay`) and `testing/colonyHealth.ts:125` (the #177 harness calls `tick()` directly, once per step, because it needs per-tick food-out detection and per-day counts).

The decision log grows about 100× slower than the event log (≈1.8k vs ≈193k records after 8 colonists × 10 days), so its copy is a small part of the cost, but it has the same O(T × L) shape and the fix must cover both.

## 2. Baseline at 74965bf (measured, not simulated)

### 2.1 Method

- Harness: `runColonyHealth(createColonyState(seed, colonists), { days, now: () => performance.now() })` from `prototype/src/testing/colonyHealth.ts` and `colonyFixture.ts`, unchanged; no per-day save (same as the #196 probe). After the run, `serialize(finalState)` is hashed with SHA-256.
- Runtime: Bun 1.5.0 (`bun -e`, inline script, `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0`). Vitest is not installed in this worktree (no `node_modules`; installing was out of scope), so the #177 Vitest/Node path was **not** run. Node v24.24.0 is present but cannot load the `.js`-suffixed TS imports without a loader.
- Matrix: rounds 1–3 × {8 colonists × 10 days, 3 colonists × 14 days} × seeds 1–3 = 18 processes, one fresh process each, run one after another 2026-12-25 18:38:06–18:44:37 +07:00.
- Machine: Intel Core i5-8350U @ 1.70 GHz (4 cores / 8 threads), 23.9 GB RAM (≈4.5 GB free at start), Windows 11 Pro 10.0.26300, laptop (power plan not read; thermal and background noise likely).
- Files:
  - `_evidence-196/baseline-74965bf.jsonl`: one JSON line per process (per-day `events`, `decisions`, `eventLogRecords`, `decisionLogRecords`, `wallMs`, `foodPhase`; `foodOutTick`, `totalMs`, final save bytes and SHA-256).
  - `_evidence-196/baseline-74965bf.log`: start/run/end timestamps; no `FAILED` lines.
  - `_evidence-196/attribution-concat-74965bf.jsonl`: §2.3.

### 2.2 Results

Determinism across processes: for every config/seed, all 3 rounds gave the same final-save SHA-256, the same `foodOutTick` and identical per-day event/decision/log counts.

| Config | Seed | foodOutTick | Final save bytes | Final save SHA-256 |
|---|---|---|---|---|
| 8 × 10 d | 1 | 4947 | 23,180,860 | `3410ff3ebe9539c3a9222d5dc0187e351e856d097ae55b868f482a7c984fd4c3` |
| 8 × 10 d | 2 | 5075 | 23,797,987 | `198423eea343…` (full value in jsonl) |
| 8 × 10 d | 3 | 5069 | 23,135,513 | `315110f37e9e…` |
| 3 × 14 d | 1 | 13397 | 13,419,815 | `d08940b65947…` |
| 3 × 14 d | 2 | 12746 | 12,916,561 | `cf7df946e3e2…` |
| 3 × 14 d | 3 | 13620 | 12,570,234 | `18b544fe66c4…` |

8 colonists × 10 days, seed 1 (ms = rounds 1/2/3; mean; sample SD; CV):

| Day | Phase | Events | Decisions | eventLog | decisionLog | ms r1/r2/r3 | Mean | SD | CV |
|---|---|---|---|---|---|---|---|---|---|
| 1 | fed | 10513 | 87 | 10513 | 87 | 686/1323/1035 | 1015 | 319 | 31% |
| 2 | fed | 20142 | 155 | 30655 | 242 | 399/761/762 | 641 | 209 | 33% |
| 3 | fed | 22835 | 338 | 53490 | 580 | 415/554/746 | 572 | 166 | 29% |
| 4 | transition | 19935 | 179 | 73425 | 759 | 376/566/899 | 613 | 265 | 43% |
| 5 | foodOut | 19461 | 154 | 92886 | 913 | 522/630/707 | 620 | 93 | 15% |
| 6 | foodOut | 19942 | 159 | 112828 | 1072 | 2930/3724/3186 | 3280 | 405 | 12% |
| 7 | foodOut | 20238 | 188 | 133066 | 1260 | 5689/4619/4202 | 4837 | 767 | 16% |
| 8 | foodOut | 19324 | 188 | 152390 | 1448 | 6979/4995/4922 | 5632 | 1168 | 21% |
| 9 | foodOut | 20036 | 167 | 172426 | 1615 | 8643/6066/6706 | 7138 | 1342 | 19% |
| 10 | foodOut | 20358 | 200 | 192784 | 1815 | 9433/6662/6306 | 7467 | 1712 | 23% |

Mean ms per day for the other runs (counts are in the jsonl):

| Day | 8×10 s2 | 8×10 s3 | 3×14 s1 | 3×14 s2 | 3×14 s3 |
|---|---|---|---|---|---|
| 1 | 951 | 1072 | 532 | 510 | 512 |
| 2 | 541 | 763 | 475 | 421 | 440 |
| 3 | 403 | 595 | 278 | 317 | 334 |
| 4 | 440 | 534 | 349 | 239 | 223 |
| 5 | 510 | 538 | 338 | 333 | 305 |
| 6 | 3220 | 3356 | 361 | 241 | 335 |
| 7 | 4949 | 5188 | 354 | 357 | 324 |
| 8 | 6415 | 6621 | 294 | 283 | 279 |
| 9 | 8244 | 7276 | 347 | 370 | 365 |
| 10 | 9137 | 7433 | 344 | 296 | 325 |
| 11 | | | 314 | 329 | 355 |
| 12 | | | 308 | 379 | 395 |
| 13 | | | 1671 | 406 | 399 |
| 14 | | | 3885 | 4231 | 3570 |

Readings:

- Events per day are flat after ADR-28 (≈20k/day for 8 colonists, ≈7–9k/day for 3), and decisions per day are flat (≈150–340 and ≈55–130). Yet wall time per day grows: the cost follows log length, not activity.
- In this runtime (Bun / JavaScriptCore) the growth is not smooth: every run jumps 5–10× on the first day whose `eventLog` passes about 100,000 records (8×10 day 6 at 92.9k→112.8k; 3×14 s1 day 13 at 94.1k→102.4k; s2/s3 day 14 at ≈98.7k/97.6k→≈106k). It is the same for every seed and does not line up with food-out. **Hypothesis, not verified:** a JavaScriptCore storage/`concat` path change for arrays at or above 100,000 elements. Node/V8 (the Vitest runtime) was not measured and may show a smoother curve; the O(T × L) shape is the same on both.

### 2.3 Attribution (measured)

One extra process per config (8×10 seed 1, 3×14 seed 1) wraps `Array.prototype.concat` in memory with a timer (no file in `src` is changed). The wrapper overhead is inside `wallMs`.

| Run | Day | eventLog | wallMs | concat ms | concat calls | elements copied | concat share |
|---|---|---|---|---|---|---|---|
| 8×10 s1 | 2 | 30655 | 609 | 38 | 1469 | 31.2 M | 6% |
| 8×10 s1 | 5 | 92886 | 449 | 112 | 1485 | 121.6 M | 25% |
| 8×10 s1 | 6 | 112828 | 2823 | 2362 | 1506 | 149.6 M | 84% |
| 8×10 s1 | 10 | 192784 | 6202 | 5812 | 1486 | 264.9 M | 94% |
| 3×14 s1 | 12 | 94131 | 295 | 126 | 1481 | 130.0 M | 43% |
| 3×14 s1 | 13 | 102395 | 1293 | 1156 | 1482 | 142.1 M | 89% |
| 3×14 s1 | 14 | 110443 | 3305 | 3137 | 1481 | 154.0 M | 95% |

`concat` calls per day stay constant (≈1,500 = one per tick plus decision ticks). Elements copied per day grow linearly with log length, and after the ≈100k knee `concat` is 84–95% of the day. All rows are in `_evidence-196/attribution-concat-74965bf.jsonl`.

## 3. Constraints every option must keep

| ID | Constraint | Source |
|---|---|---|
| K-IMM | A state already returned to a caller never sees a later record; its `eventLog.length` and contents never change. | logs.ts purity contract, logs.test.ts:87-93 |
| K-REP | `verifyReplay(initial, expected)` replays independently and never mutates `initial` or `expected`; no expected value is edited. | replay.ts:183 |
| K-INS | `inspector.recentEvents/recentDecisions` keep returning detached copies in the same order. | inspector.ts:8-12, 125-135 |
| K-SAVE | `serialize()` output is byte-identical to `main` for the same run (SHA-256 in §2.2). | #196 acceptance |
| K-V9 | Save format v9 and ADR-27 D1/D2 stay as they are (no `decisionLog` key; stressEvaluated as seven numbers). | ADR-27 |
| K-BEH | No tuning or behaviour change: per-day event/decision counts identical to §2.2. | #196 acceptance |

## 4. Options

### A. Persistent / chunked log behind the same read API

The log becomes a structure that shares old chunks (for example a rope of frozen chunks plus a length), so append copies O(chunk) not O(L).

- K-IMM: yes, if each state holds its own length view.
- K-REP / K-INS / K-SAVE / K-V9: reachable, but every reader changes: `encodeEventLog`'s `map`, `compareTraces`' index access, `slice(-limit)`, `rebuildDecisionLog`, and about 94 test references that compare logs with `toEqual([...])`.
- Shape: `EventLog` stops being `readonly EventRecord[]`. **This changes the `SimulationState` log shape, so it needs an ADR.** A Proxy/Array-subclass variant that pretends to be an array keeps the type but is fragile (JSON, `Array.isArray`, spread) and slow.
- Verdict: the most general fix, the widest change. Keep it as the fallback if B is rejected.

### B. Ownership-tracked append

Append in place when the caller owns the array; copy otherwise.

- **B-tick (ownership across `tick()` calls)** fails K-IMM. Any in-place push into an array that an earlier returned state also holds makes that earlier state see the new record (its `eventLog.length` grows). A "copy if length differs" check catches branching from an old state but not the old state *observing* growth. Fixing that needs a per-state length view, which is shape change A again.
- **B-run (ownership scoped to `run()`) — recommended.** Inside `run(initial, totalTicks)`:
  1. The first step copies `initial.eventLog` / `initial.decisionLog` once into run-owned arrays (so `initial` is never touched).
  2. Later steps append in place to those run-owned arrays through an internal tick path (for example an internal `appendTickRecordsOwned` or an internal option of `finish`), with the same seq/tick/event records in the same order.
  3. Intermediate states never leave `run()`; only `finalState` (and the `events` array) is returned, so no caller can hold a state whose log later grows.
  4. The public `tick()` and the public `appendTickRecords` keep their current copy-on-append contract, so `logs.test.ts:87-93` and every direct `tick()` caller stay valid.
- K-IMM: yes for every state a caller can see. K-REP: yes, `verifyReplay` passes `initial` to `run()`, which copies before the first push; `expected` is only read. K-INS: unchanged. K-SAVE / K-V9 / K-BEH: same records, same order, same serialize code, so the bytes should be identical (to be proven by the SHA gate, §6).
- Shape: unchanged (`readonly EventRecord[]`), so **no ADR is required** under the work order's rule.
- Cost: O(events) per tick plus one O(L₀) copy per `run()` call.
- Open point H (owner/Reviewer decision): the #177 harness `colonyHealth.ts` calls `tick()` directly per step and so would **not** get faster with B-run, and the flat criterion in §5 is measured with that harness. Choices:
  - **H1:** `run()` (or an internal sibling) accepts an optional per-step observer that receives a narrow, read-only projection (clock, world food stock, the step's events), never the state with its aliased log; `colonyHealth` uses it.
  - **H2:** `colonyHealth` advances day by day with `run()` and only replays the transition day tick by tick to find `foodOutTick`.
  - **H3:** a separate run-scoped stepper object that owns the arrays and exposes `step()` plus a final `finish()`.
  H1 is the smallest change that keeps per-tick food-out detection; H1–H3 all touch `src/testing/colonyHealth.ts` and so are code-phase work.

### C. Keep the logs out of the per-tick state inside `run()`

`tick()` returns events only; `run()` accumulates the records and attaches the logs to the final state.

- Changes what an intermediate `TickResult` / state carries (logs absent or stale), which is a contract change for `tick()` callers and needs an ADR. In effect B-run already gets C's cost without changing the shape, so C adds risk without benefit.

### D. Accept the cost, bound it by run length

- Meets every K constraint trivially but fails the #196 acceptance (per-day time flat). On this machine 8 colonists reach 7–9 s per simulated day by day 10 (Bun), and the knee makes runs past ≈100k records 5–10× slower. Keep D only as the documented state if no code change is approved.

### Summary

| Criterion | A | B-tick | B-run | C | D |
|---|---|---|---|---|---|
| Old state never sees new record (K-IMM) | ✓ | — | ✓ | ✓ | ✓ |
| verifyReplay unchanged (K-REP) | ✓ | — | ✓ | ✓ | ✓ |
| Inspector unchanged (K-INS) | — | ✓ | ✓ | ✓ | ✓ |
| Save byte-identical, v9 kept (K-SAVE, K-V9) | ✓ | ✓ | ✓ | ✓ | ✓ |
| No SimulationState / TickResult shape change | — | ✓ | ✓ | — | ✓ |
| Per-day time flat (#196) | ✓ | ✓ | ✓ | ✓ | — |

(✓ for A/C on save means reachable with care, not free; A's "—" for the inspector means the inspector code must change even if its output does not.)

**Proposal:** B-run, with harness choice H1 subject to the owner's decision. No ADR. If the owner prefers A or C, stop and open ADR 0029 first.

## 5. Candidate "flat" criteria (owner decides; no number chosen here)

Noise seen in the baseline (18 processes, 3 rounds per config/seed):

- Day-level CV across rounds, days 2+: n = 66, median 0.16, p90 0.43, max 0.87. Day 1 is consistently slower (warm-up) and should be left out.
- Within one run, before the ≈100k knee, max/min day time over days 2+ ranges 1.11–2.42 (median ≈1.73, n = 18). This is an upper bound on noise because `concat` already grows to 25–43% of the day before the knee (§2.3).
- Baseline ratio R = mean(last two days) / mean(days 2–3), per run: 4.95–22.2 (8×10: 7.8–22.2; 3×14: 5.0–9.1).

Candidates:

| ID | Criterion | What the baseline gives | Note |
|---|---|---|---|
| F1 | Timing ratio R ≤ x on every config/seed, 3 rounds, day 1 excluded | baseline 4.95–22.2; same-run noise band 1.11–2.42 | x from the noise band: e.g. its max (2.42) or median (≈1.73). Noisy on a laptop. |
| F2 | Slope of ms/day against day (days 2..N, 3 rounds) has a 95% CI that includes 0, or is below y% of the mean per day | baseline slope clearly positive | Needs a fixed regression recipe; more robust than one ratio. |
| F3 | Deterministic: elements copied per day (or per tick) do not grow with log length, e.g. ≤ c × events in that day | baseline 31 M → 265 M copied per day while events stay ≈20k | Counter, not timer: identical on every machine and round. |

Suggestion for the owner's choice (not a number): F3 as the hard gate (machine-independent), plus F1 or F2 as a sanity check, measured on the same configs, seeds and 3 rounds as §2, on both Bun and the Vitest/Node path if Node is installed in the worktree by an approved step.

## 6. Code-phase test plan

1. **Immutability (K-IMM).** Keep a state from mid-run (via `run()` for k ticks, and via direct `tick()`); run further from it and from its successor; assert the kept state's `eventLog`/`decisionLog` length and a SHA-256 of `serialize(kept)` and of `recentEvents(kept, n)` are unchanged. Also assert `initial` passed to `run()` is unchanged (hash before/after).
2. **Determinism, two processes.** Run the §2 matrix in two fresh processes; final-save SHA-256 must equal each other **and** the §2.2 baseline values; per-day events/decisions/log lengths must equal the baseline jsonl.
3. **Save/load mid-run.** Serialize at a mid-run day (before and after the knee, e.g. day 3 and day 7 for 8×10), `deserialize`, `continueRun` to the end; the final save must equal the uninterrupted run's bytes (and the baseline SHA). Include `checkColonyDeterminism` from `colonyHealth.ts`.
4. **verifyReplay.** `verifyReplay(initial, expected)` reports a full match; hash `initial` and `expected` before and after to show neither is mutated; no expected value in any test is edited.
5. **Existing purity tests.** `records/logs.test.ts` (including `:87-93` "does not mutate the input log" and the not-frozen assertion) and the tick/run purity tests stay unchanged and green; the full suite and `tsc --noEmit` pass.
6. **Flat gate.** Whichever of F1–F3 the owner picks, on the §2 matrix, recorded next to this baseline.

## 7. Collision and scope checks (done before writing)

- `design/event-log-copy-performance.md` and `ai-studio/adr/0029*` did not exist on 74965bf. No remote branch (read via the GitHub API) carries an `ai-studio/adr/0029*` or `0030*` file or a design file named for the event log / #196. Only open PR: #167 (ADR-23 draft).
- #176 (Claude Duet) and #199 (reserves ADR 0030) were not touched; this document creates no file they own.
- No issue was edited (so no "Start Task" comment was posted on #196).
- `AGENTS.md`'s test count (~640) looks stale; not changed here (out of scope).
