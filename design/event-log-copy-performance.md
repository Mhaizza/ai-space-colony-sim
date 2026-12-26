# Event-log copy cost: design for issue #196

**Status:** Draft design, revision R6 (no implementation). Owner decision of 26 Dec 2026 04:15 ICT recorded in §5.2: B-run + H1 + F3 structural gate chosen, F1 ≤ 2.42 as a sanity guard only. Implementation is **not** approved yet (separate approval needed; #196 before #199). Base: `main` `74965bf52500613fb3e772b355b9851e0d3eae1f` (#202 C2).
**Revision R2:** answers Reviewer round 1 (P1-1 H1 observer, P1-2 F3 counter, P2 tests). Changed: §2.1, new §2.4–§2.5, §4 B-run step 1, new §4.1 (H1 contract), §5 F3, §6, new §8. B-run / H1 / F3 remain a **proposal**; nothing here accepts an ADR or approves code.
**Revision R3:** answers Reviewer round 2 (N1–N5) and Jarvis's finding on §6 test 10. Changed: §1 item 5, §2.1 runner, new §2.6–§2.8, §4.1 rule 6, §5, §5.1, §6 tests 6, 10 and 11, new §8.1. B-run / H1 / F3 and every number offered for F1 are still a **proposal** for the owner, not a pass or an approval.
**Revision R4:** answers Reviewer round 3 (R3-1 – R3-7). Changed: header, §2.1 runner (new `reproduce-r4.sh`), §2.6 (R4 scanner: cached-length loops, element reads in loops, `push.apply`, `for-in`, `Object.entries`/`keys`, counted allowlist, transitive per-tick closure, honest limits), §2.7 (m4 day 1, append-only vs whole-day timing, new §2.7.1 day-level probe), §5, §5.1, §6 tests 6 and 11, new §8.2. The R3 scanner, allowlist, fixtures and logs are kept unchanged as R3 evidence. No threshold was changed or chosen; B-run / H1 / F3 / F1 stay a **proposal**.
**Revision R5:** answers Reviewer round 4 (R4-1 – R4-5). Changed: header, §2.6.1 limits, new §2.6.2 (R5 scanner: per-tick guard for F3-d, replay and inspector functions; H1 boundary exception defined but not enabled; `inLoop` pinned for every allowlist entry; more marked misses), §2.7.1 table (2.416), §5 F1 guard wording, §5.1 m3/m4 wording and F3-d row, §6 test 11, a line-number note on §8.1/§8.2, new §8.3. The R3/R4 scanners, allowlists, fixtures, outputs and logs are kept unchanged. No threshold or other criterion was changed; B-run / H1 / F3 / F1 stay a **proposal**, and the H1 exception is **not** chosen or accepted.
**Revision R6:** records the owner's decision (26 Dec 2026 04:15 ICT, §5.2) and the two P3 findings of Reviewer round 5 as non-blocking limits (R5-1, R5-2; §2.6.2, §8.4). Changed: header, §2.6.2 (guarded-name note, limits), §2.7.1 limits wording, §4 B-run / H1 / proposal line, §5 F1 text, new §5.2, §5.1 F3-d row and gate, §6 tests 6 and 11, §8 R2 reading-only item, new §8.4. Text only: no scanner, fixture, evidence file or source was changed or rerun. The "proposal" wording of R2–R5 above is kept as history; from R6 the choice is a decision, not an implementation, a pass or an ADR acceptance.
**Tracks:** GitHub issue #196 (phase-3, performance).
**Scope:** root cause, baseline measurement, Options A–D, the option the owner chose (R6, §5.2), the "flat" criteria and the code-phase test plan. No source, test, tuning or save-format change is made here.
**ADR:** none proposed. The chosen option (B scoped to `run()`, with the optional H1 observer) does not change the `SimulationState` log shape or `TickResult` (see §4), so this document finds no ADR need. If the code phase finds that H1 or B-run needs a state-shape or `TickResult` change, stop and ask the owner before any ADR (next free number 0029; 0030 is reserved by #199); this document creates none. If the owner had picked A or C, an ADR would be needed before code.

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
   - `records/logs.ts:138-144` `reconstructTrace` (R3, N3): spreads `eventLog.map(...)` and `decisionLog.map(...)` into one new array (`:140-141`) and sorts it, so it reads and copies **both** whole logs, O(Le + Ld). It has no non-test caller at 74965bf. It is classed **F3-d** (§5.1): reported on its own, allowed only outside a run, and never called per tick. The m3 scan enforces this (§2.6).
6. Both logs are plain arrays, readonly by type only. `records/logs.test.ts:87-93` asserts the input log is not mutated and that the result is **not** frozen.
7. Callers that loop `tick()`: `simulation/run.ts:79-96` (`run()`, used by `main.ts` `demoRun`/`continueRun`/`verifySaveReplay` and by `verifyReplay`) and `testing/colonyHealth.ts:125` (the #177 harness calls `tick()` directly, once per step, because it needs per-tick food-out detection and per-day counts).

The decision log grows about 100× slower than the event log (≈1.8k vs ≈193k records after 8 colonists × 10 days), so its copy is a small part of the cost, but it has the same O(T × L) shape and the fix must cover both.

## 2. Baseline at 74965bf (measured, not simulated)

### 2.1 Method

- Harness: `runColonyHealth(createColonyState(seed, colonists), { days, now: () => performance.now() })` from `prototype/src/testing/colonyHealth.ts` and `colonyFixture.ts`, unchanged; no per-day save (same as the #196 probe). After the run, `serialize(finalState)` is hashed with SHA-256.
- Runtime: Bun 1.5.0 (`bun -e`, script text passed inline, `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0`). Vitest is not installed in this worktree (no `node_modules`; installing was out of scope), so the #177 Vitest/Node path was **not** run. Node v24.24.0 is present but cannot load the `.js`-suffixed TS imports without a loader.
- Matrix: rounds 1–3 × {8 colonists × 10 days, 3 colonists × 14 days} × seeds 1–3 = 18 processes, one fresh process each, run one after another 2026-12-25 18:38:06–18:44:37 +07:00.
- Machine: Intel Core i5-8350U @ 1.70 GHz (4 cores / 8 threads), 23.9 GB RAM (≈4.5 GB free at start), Windows 11 Pro 10.0.26300, laptop (power plan not read; thermal and background noise likely).
- Files:
  - `_evidence-196/baseline-74965bf.jsonl`: one JSON line per process (per-day `events`, `decisions`, `eventLogRecords`, `decisionLogRecords`, `wallMs`, `foodPhase`; `foodOutTick`, `totalMs`, final save bytes and SHA-256).
  - `_evidence-196/baseline-74965bf.log`: start/run/end timestamps; no `FAILED` lines.
  - `_evidence-196/attribution-concat-74965bf.jsonl`: §2.3.
- Scripts (R2): the exact script text that produced the §2.2 and §2.3 files is saved as `_evidence-196/baseline-74965bf.script.ts` and `_evidence-196/attribution-concat-74965bf.script.ts`. Both were compared with the text recorded in the run transcript and are character-identical (1,039 and 1,264 characters). The only difference in how they are now passed is that `$(cat …)` drops the final newline, which does not change the program.
- Runner (R2): `_evidence-196/reproduce.sh` runs every script the same way (`cd prototype; BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun -e "<script text>" -- <args>`), in the foreground, one process at a time, and refuses to overwrite an existing output file. Commands, from the worktree root in Git Bash:

  ```sh
  bash _evidence-196/reproduce.sh baseline-matrix <out.jsonl> <out.log>      # §2.2 matrix (18 processes)
  bash _evidence-196/reproduce.sh baseline-one    <out.jsonl> 3 14 1 1       # one baseline process
  bash _evidence-196/reproduce.sh attribution     <out.jsonl> 8 10 1         # §2.3 concat wrapper
  bash _evidence-196/reproduce.sh copies-matrix   <out.jsonl>                # §2.4 copy counter, 6 configs
  bash _evidence-196/reproduce.sh copies          <out.jsonl> 3 14 1         # §2.4 one config
  bash _evidence-196/reproduce.sh checks          <out.json>                 # §2.5 init / P2 checks
  ```
- Reproduction check (R2, run 2026-12-25 23:12, one process each, 3 × 14 seed 1). Raw output is in `rerun-*.jsonl` and the timeline in `run-log-r2.txt`.
  - `baseline-one`: every non-time field matches all three original rounds, including the SHA-256 `d08940b6…`.
  - `attribution`: `concatCalls` and `concatResultElems` match the original on every day.
  - `copies`: the output line is byte-identical to the §2.4 line.
  - Only times differ. For example, day 14 of the attribution script took 3,305 ms in the original run and 4,704 ms in the rerun (+42%). That is why §5 treats time as a sanity check only.
- Runner (R3, N4): `_evidence-196/reproduce-r3.sh`. Limit of the R2 runner: it opens the output with `> "$out"` / `>> "$out"` **before** Bun runs, so a failed run leaves an empty or partial file and that name then refuses every rerun. The R3 runner:
  - collects stdout in a shell variable (command substitution, a pipe, no temp file) and writes the output **once, after every process of the mode succeeded**, with `noclobber`;
  - refuses an existing output name (exit 2), and never deletes or rewrites a file, so each rerun takes a new name;
  - appends the exact command, start/end time and exit status to `_evidence-196/run-log-r3.txt`.

  ```sh
  bash _evidence-196/reproduce-r3.sh checks            <out.json>       # §2.5 checks (copy-probe.script.ts, unchanged)
  bash _evidence-196/reproduce-r3.sh scan              <out.json>       # §2.6 m3 scan of prototype/src
  bash _evidence-196/reproduce-r3.sh fixtures          <out.json>       # §2.6 m3 scan against scan-fixtures/
  bash _evidence-196/reproduce-r3.sh hidden-copy       <out.jsonl> 3 14 1 3   # §2.7 m1/m4/F1 probe, 3 rounds
  bash _evidence-196/reproduce-r3.sh supplement-matrix <out.jsonl>      # §2.8 normal rounds, 6 configs
  bash _evidence-196/reproduce-r3.sh savebytes-matrix  <out.jsonl>      # §2.8 measureSaveEachDay, 6 configs
  bash _evidence-196/reproduce-r3.sh compare           <out.json> <normal.jsonl> <savebytes.jsonl> baseline-74965bf.jsonl
  ```

  Shown by a real run (2026-12-26 01:27–01:33, `run-log-r3.txt`):
  - `checks` → `checks-r3-74965bf.json`, which is byte-identical to the R2 `checks-74965bf.json` (`cmp`, same SHA-256). So the checks are now repeatable to a new path.
  - The same command again was refused (exit 2) and wrote nothing.
  - A deliberately failing `compare` (missing input) exited 1 and left **no** output file.
- Runner (R4, R3-6): `_evidence-196/reproduce-r4.sh`, same rules as R3 (write once after success, `noclobber`, refuse an existing name, never delete or rewrite), logging to a **new** file `_evidence-196/run-log-r4.txt`. Optional arguments are logged as `${*:+ $*}`, so no log line ends with a space. The same one-line fix was made to `reproduce-r3.sh:24`; that runner was not run again, so `run-log-r3.txt` is unchanged (exception recorded in §8.2).

  ```sh
  bash _evidence-196/reproduce-r4.sh scan     <out.json>                         # §2.6 m3 R4 scan of prototype/src
  bash _evidence-196/reproduce-r4.sh fixtures <out.json> scan-fixtures           # §2.6 R4 scanner on the R3 fixtures
  bash _evidence-196/reproduce-r4.sh fixtures <out.json> scan-fixtures-r4        # §2.6 R4 scanner on the R4 fixtures
  bash _evidence-196/reproduce-r4.sh dayprobe <out.jsonl> 3 14 1 <round>         # §2.7.1 ONE round per command
  ```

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

Limit (Reviewer P1-2): "elements copied" here is `concatResultElems`, which a `concat` wrapper measures. Code that copies with `slice`, spread, `Array.from` or a `push` loop would show 0 under this wrapper. So this column is **attribution only and is not usable as the F3 gate**. §2.4 defines the counter that F3 uses.

### 2.4 Copy counter that does not depend on the copy method (R2, measured)

Script: `_evidence-196/copy-probe.script.ts`, mode `copies`. It drives `tick()` exactly as `colonyHealth.ts:124-127` does: one `tick(state, BASE_TICKS_PER_STEP)` per step, with the same `foodOutTick` rule. At each step, for each log ℓ ∈ {eventLog, decisionLog}, it reads `in = state.ℓ` and `n = in.length` before the step, and `out = next.ℓ` after it. It then applies one rule:

- `copiedℓ(step) = (out === in) ? 0 : n`. Records that already existed and now sit in a different array object.
- `appendedℓ(step) = out.length − n`. New records.
- Checks run on every step:
  - `in.length` is still `n` (the caller's array was not mutated).
  - When `out !== in`, `out[i] === in[i]` holds for the first, middle and last old record (the old records are carried by reference).
  - `appended` equals the step's events, and the step's decision events for the decision log.

The rule looks only at array identity and length. So it gives the same number whether the code uses `concat`, `slice`, spread, `Array.from`, a `push` loop or in-place growth: an in-place push shows `copied = 0` and `appended = Δlength`. One case it cannot see is a copy that is made and then thrown away inside the step; §5 F3 covers that with a structural rule.

Results for the 6 configs (`copy-probe-74965bf.jsonl`, 23:09:46–23:11:46, one process per config):

- **Same run as the baseline.** For all 6 configs, `finalSaveSha256`, `finalSaveBytes`, `foodOutTick` and the per-day events, decisions and log lengths equal §2.2.
- **No faults.** `inputMutated = 0`, `prefixFail = 0` and `appendMismatch = 0` in every config.
- **Cross-check with §2.3.** On every day of 8×10 s1 and 3×14 s1:
  - `eCopied + eAppended + dCopied + dAppended` equals `concatResultElems` exactly.
  - `eNewArrays + dNewArrays` equals `concatCalls`.

  So at base the two methods agree. The new counter does not need a wrapper.

| Run | Day | eventLog at day end | event appended | event copied | copied ÷ appended | decisionLog | decision appended | decision copied | new arrays e/d | steps with 0 events / 0 decisions |
|---|---|---|---|---|---|---|---|---|---|---|
| 8×10 s1 | 1 | 10,513 | 10,513 | 8,122,977 | 773 | 87 | 87 | 1,392 | 1136/27 | 304/1413 |
| 8×10 s1 | 2 | 30,655 | 20,142 | 31,141,491 | 1546 | 242 | 155 | 4,913 | 1440/29 | 0/1411 |
| 8×10 s1 | 5 | 92,886 | 19,461 | 121,518,719 | 6244 | 913 | 154 | 37,356 | 1440/45 | 0/1395 |
| 8×10 s1 | 6 | 112,828 | 19,942 | 149,528,720 | 7498 | 1,072 | 159 | 65,465 | 1440/66 | 0/1374 |
| 8×10 s1 | 10 | 192,784 | 20,358 | 264,821,153 | 13008 | 1,815 | 200 | 78,287 | 1440/46 | 0/1394 |
| 3×14 s1 | 1 | 4,142 | 4,142 | 3,100,575 | 749 | 27 | 27 | 108 | 1135/9 | 305/1431 |
| 3×14 s1 | 2 | 12,244 | 8,102 | 12,186,016 | 1504 | 103 | 76 | 3,195 | 1440/46 | 0/1394 |
| 3×14 s1 | 12 | 94,131 | 8,422 | 129,922,759 | 15427 | 1,112 | 94 | 43,308 | 1440/41 | 0/1399 |
| 3×14 s1 | 14 | 110,443 | 8,048 | 153,977,027 | 19132 | 1,324 | 104 | 52,026 | 1440/41 | 0/1399 |

**Totals.** Across all 6 runs, 7,273,446,027 event records were copied to append 902,947 records, and 2,564,337 decision records were copied to append 9,428. Per run, the event-log copies are 1.06–1.37 billion elements. Every day after day 1 makes a new eventLog array on all 1,440 steps.

**Zero-event steps.** Steps with no events occur only on day 1 (304–726 per run). Steps with events but no decision occur on most steps of every day. These steps are the P2 fixtures (§2.5, §6).

### 2.5 Init-copy and P2 checks at base (R2, measured)

Script: `copy-probe.script.ts`, mode `checks`. Output: `_evidence-196/checks-74965bf.json`. It ran 23:09:33–23:09:36 in one process.

- **`run(x, 0)` identity.**
  - `run(x, 0).finalState === x` for a fresh state and for a state after one day.
  - `events` is empty.
- **Counting Proxy on the input logs.** The probe wraps `x.eventLog` and `x.decisionLog` in a Proxy that counts index `get`/`has`, plus `set`, `defineProperty` and `deleteProperty`. Here x is 3 colonists, seed 1, after 1 day, with L₀ = 4,142 events and 27 decisions. It then calls `run(proxied, k)`. Any copy method has to read the indices through the Proxy, and any write into the caller's array hits a write trap.

  | Case | event index reads | decision index reads | writes into caller arrays | caller lengths unchanged | save equals the unwrapped run |
  |---|---|---|---|---|---|
  | `run(x, 1)` | 4,142 | 0 | 0 | ✓ | ✓ |
  | `run(x, 1440)` | 4,142 | 27 | 0 | ✓ | ✓ |
  | `run(deserialize(serialize(x)), 1440)` (continue after load) | 4,142 | 27 | 0 | ✓ | ✓ |

  At base each input log is read exactly once (L₀) per `run()` call, and never written. The first row also shows a P2 risk. On a step with events but no decision, the caller's **decisionLog array is handed on by reference** (0 reads), so a B-run that copies "on first append" would still hold the caller's array until the first decision. §4 step 1 forbids that.
- **First step with no decision.** The state at tick 1440 (3 colonists, seed 1) gives 6 events and 0 decisions on its next step. The resulting `decisionLog` is the same array as the input, and the caller's logs and save hash are unchanged after `tick` and `run(x, 2)`.
- **First step with no events.** None was found in 4,320 steps scanned from tick 1440. §2.4 shows that such steps exist only on day 1, so the code-phase fixture must be taken from day 1 (§6 test 7).
- **Event objects are aliased at base.** The event object that `tick()` returns is the same object stored in the new `eventLog` record (`eventObjectAliasedInLog: true`). The same is true for `run().events` (`runEventsAliasLogEvents: true`). A decision record's `outcome` is the same object as the decision event's `outcome` (`decisionOutcomeAliasedWithEvent: true`). A caller that mutates a returned event therefore mutates the log today. §4.1 forbids passing these objects to the H1 observer.

### 2.6 m3 lexical scan with a per-function allowlist (R3, N1/N2/N3, measured)

Files:
- Script: `_evidence-196/copy-scan.script.ts`.
- Allowlist: `_evidence-196/copy-scan-allowlist-r3.json`.
- Fixtures: `_evidence-196/scan-fixtures/*.fixture.ts`.
- Output: `copy-scan-base-74965bf.json` (scan of `prototype/src`) and `copy-scan-fixtures-r3.json`.

**What it is.** A **lexical** scan. It blanks comments and string/template contents (newlines kept), then looks for copy-like operations. It has **no type information** (N2):
- A variable counts as a log only when:
  - it is named `eventLog`/`decisionLog`;
  - or it carries an explicit `EventLog`/`DecisionLog`/`EventRecord[]`/`ReadonlyArray<EventRecord>` (or decision) annotation;
  - or it is an alias bound directly from one of those.
- Learned names are valid only inside the smallest named function that holds them.
- It does **not** claim to follow types: an unannotated parameter that receives a log, a name built at run time, and code inside a template literal `${}` are not seen. The fixtures mark these as `@expect-miss`, so the limit is shown, not hidden.

**Operations it reports.**
- Methods: `concat`, `slice`, `splice`, `toSpliced`, `toSorted`, `toReversed`, `with`, `map`, `filter`, `flatMap`, `flat`, `reduce`, `reduceRight`, `forEach`, `push`, `unshift`, `copyWithin`, `fill`, `sort`, `reverse`.
- Static calls: `Array.from`, `Array.of`, `Object.assign`, `Object.values`, `structuredClone`, `JSON.parse(JSON.stringify(…))`.
- Spread `...x`.
- Loops: `for…of x`, and `for`/`while` bounded by `x.length` (a hand-written copy loop).
- Indirect calls: `Array.prototype.x.call/apply/bind`, `Reflect.apply`, `[].x.call`, and a computed method call `x["…"](`.
- Alias bindings `const a = …eventLog` and `const { eventLog } = …`.
- A log passed as a call argument (with the callee name).
- A call of an `outsideRunOnly` function from a per-tick function (`tick`, `finish`, `run`, `appendTickRecords`, `appendTickRecordsOwned`). R3 checks **direct** calls only; R4 follows helpers transitively (§2.6.1).

**Two contexts (N1).**
- In `records/logs.ts` (and `logs.*.fixture.ts`), **every** copy-like operation is a finding, whatever its receiver. Each must match the allowlist entry of **its own function**, as `"<rule>:<receiver>"`. In R3 the key alone is checked, whatever the number of sites; R4 also checks the count `n` and the loop position (§2.6.1).
- So a discarded hidden copy (`eventLog.slice();` inside the owned append) fails, even though the arrays' identity and length are unchanged.
- In other files, an operation on a log name is a finding and must be listed for that file and function.

**Allowlist at 74965bf** (classes):

| Function | Class | Allowed keys |
|---|---|---|
| `createEventLog`, `createDecisionLog` | create | none |
| `appendEvent`, `appendDecision` | public copy, test helper | `spread:log` |
| `appendEvents`, `appendDecisionsFromEvents` | public copy, test helper | `loop:events`, `alias:log` |
| `appendTickRecords` | public copy-on-append (direct `tick()` path, K-IMM) | `loop:events`, `push:newEventRecords`, `push:newDecisionRecords`, `concat:eventLog`, `concat:decisionLog` |
| `reconstructTrace` | **F3-d, outsideRunOnly** (N3) | `spread`/`map` of both logs, `sort:entries` |
| `appendTickRecordsOwned` (proposed) | run-owned append, F3-b′ | `loop:events`, `push:eventLog`, `push:decisionLog` (nothing else) |
| other files | F3-d save/load/inspection/replay, plus `tick.ts` `finish` → `appendTickRecords` | `serialization.ts` (rebuild/encode/asserts, serialize/deserialize arguments), `inspector.ts` `slice(-limit)`, `replay.ts` `compareTraces`/`verifyReplay` arguments |

**Results (real run).**
- **Scan of `prototype/src` at 74965bf:** 30 files, 41 findings, **0 FAIL**. Every log copy in `src` is now listed with a reason and a class. The list adds three things to R2's reading list (§8):
  - the `rebuildDecisionLog`/`encodeEventLog`/assert loops;
  - the `replay.ts` arguments;
  - `reconstructTrace`.
- **`reconstructTrace` (N3):** no call from a per-tick function was found. The fixture `run.positive.fixture.ts:16` calls it inside `run`, and the scan fails it (`call-outside-run-only`).
- **Fixtures:** 7 files and 77 expectations; **77 met, 0 unmet**.

| Fixture | What it models | Scan result |
|---|---|---|
| `logs.owned-clean.fixture.ts` | the code of `logs.ts` @74965bf copied verbatim (doc comments shortened) plus a push-only `appendTickRecordsOwned` | PASS (19 findings, all allowed) |
| `logs.owned-hidden-slice.fixture.ts` | owned append + discarded `eventLog.slice()` | FAIL on that line only |
| `logs.owned-hidden-loop.fixture.ts` | owned append + discarded index-loop copy | FAIL on that line only |
| `logs.positive-ops.fixture.ts` | every operation above inside `appendTickRecordsOwned`, `slice(-5)` boundary, computed-name copy | 28 findings, all FAIL; template `${}` copy is a marked miss |
| `run.positive.fixture.ts` | alias, destructure, annotated `EventRecord[]` param, argument pass, `for…of`, per-tick `reconstructTrace` | 11 FAIL; 3 marked misses (template, run-time name, unannotated param body) |
| `run.negative.fixture.ts` | `.length`, index read, `===`, comment, string, `eventLogLength`, `events.push(...result.events)` | 0 findings |
| `inspector.boundary.fixture.ts` | `slice(-limit)` in the listed `recentEvents` vs. an unlisted function vs. a non-log array | allowed / FAIL / none |

The fixtures found two bugs in the R3 scanner itself, and both were fixed before the outputs above were written:
- `[].slice.call` was missed (a `\b` before `[`).
- `EventRecord[]` annotations were missed (a `\b` after `]`).

### 2.6.1 m3 R4: more copy forms, counted allowlist, transitive per-tick check (R4, R3-1/R3-3/R3-5, measured)

The Reviewer showed that the R3 scan passed real copies written in other forms. The R3 files above stay unchanged as R3 evidence. R4 adds:
- Script: `_evidence-196/copy-scan-r4.script.ts`. Allowlist: `_evidence-196/copy-scan-allowlist-r4.json`. New fixtures: `_evidence-196/scan-fixtures-r4/*.fixture.ts`.
- Outputs (via `reproduce-r4.sh`, `run-log-r4.txt`, 2026-12-26 03:06:46–03:06:48): `copy-scan-base-r4-74965bf.json`, `copy-scan-fixtures-r4-old.json` (R4 scanner on the R3 fixtures), `copy-scan-fixtures-r4-new.json`.

**New forms (R3-1).**
- **Cached-length loops.** A name bound as `n = x.length` (with `const`/`let`/`var`, a type annotation, or a plain assignment) is remembered in its function. A `for`/`while`/`do…while` header that uses `x.length` or a visible cached name `n` is a `loop` finding on `x`. This replaces R3's "header must contain `.length`" rule.
- **Element reads inside a loop.** `log[...]` inside any loop body (`for`, `while`, `do`, and the callbacks of `forEach`/`map`/`filter`/`flatMap`/`reduce`/`reduceRight`/`some`/`every`/`find…`) is a `loop-index` finding, whatever bounds the loop (for example `for (k < tick) shadow[k] = eventLog[k]`).
- **`for…in`** over a log is a `loop` finding.
- **More static calls:** `Object.entries`, `Object.keys`, `Object.getOwnPropertyNames`, `Object.fromEntries`, `Reflect.ownKeys`.
- **Indirect calls on any receiver:** `<expr>.<name>.call/apply/bind(…)` with a log in its arguments (`tmp.push.apply(tmp, eventLog)`, `Function.prototype.apply.call(Array.prototype.push, tmp, eventLog)`). In the logs context every such call is a finding.

**Counted allowlist (R3-5).** Each allowed key now carries `n`, the number of sites allowed in that function, in source order. A site beyond `n` FAILs (`over-count`). For `records/logs.ts` each key also pins `inLoop`: a site inside a loop body when the entry says outside (or the reverse) FAILs (`loop-position`). `n` counts **lexical sites**, not run-time calls; `inLoop` is what catches one site that runs once per event. The scan also lists keys whose count differs from `n` (`underCount`, reported, not a FAIL); at 74965bf these are only the three `appendTickRecordsOwned` keys, because that function does not exist yet.

**Transitive per-tick check (R3-3).** R3 checked only direct calls from the five per-tick functions. R4 builds a **name-based call graph** of the scanned files and takes its closure from those roots (175 functions at 74965bf). A call of an `outsideRunOnly` function from any function in that closure FAILs and shows the path (`via run -> stepHelper -> deeperHelper -> reconstructTrace`). Outside the closure the call is reported as F3-d.

**Results (real run, R4).**
- **Scan of `prototype/src` at 74965bf:** 30 files, 46 findings, **0 FAIL**. The five new findings are read-only element reads inside loops, now listed as F3-d with their reason:
  - `serialization.ts:751` `assertDecisionLogMatchesEventLog` (`decisionLog[next]`, serialize time);
  - `replay.ts:109-110` `firstEventDivergence` and `replay.ts:120-121` `firstDecisionDivergence` (`expected[i]`/`actual[i]`, the replay divergence walk outside `run`). Before they were listed, the R4 scan failed exactly these four `replay.ts` lines.
- **R3 fixtures under the R4 scanner:** 77 / 77 met. `logs.owned-hidden-loop.fixture.ts` now gives 2 FAIL on the copy line (`loop` and `loop-index`).
- **R4 fixtures:** 7 files, 49 expectations, **49 met, 0 unmet**:

| Fixture (`scan-fixtures-r4/`) | What it models | Scan result |
|---|---|---|
| `logs.r4-positive.fixture.ts` | inside `appendTickRecordsOwned`: cached-length `for`, `while (j < n)`, `do…while`, `for (k < tick)` element copy, `push.apply`, `Function.prototype.apply.call`, `for…in`, `Object.entries`/`keys`, `Reflect.ownKeys`; boundaries `const n = eventLog.length` and `eventLog[eventLog.length - 1]` | every positive FAIL (15 FAIL of 18 findings; 3 are the allowed push-only append); boundaries give no finding; 3 marked misses |
| `logs.r4-boundary.fixture.ts` | clean owned append written as an index loop over `const count = events.length` | PASS (`loop:events` and both pushes allowed) |
| `logs.r4-count-extra.fixture.ts` | `appendTickRecords` @74965bf plus a second `eventLog.concat` | first concat allowed, second FAIL `over-count` |
| `logs.r4-count-inloop.fixture.ts` | one `concat` per event inside the events loop (the pre-#180 shape) | FAIL `loop-position` |
| `run.r4-positive.fixture.ts` | other-file forms on `state.eventLog`: cached-length loop, `for…in`, `Object.entries`, `push.apply(… as EventRecord[])`, `while` element read; negatives on a plain `items` array and object literals, `Math.max.apply` | positives FAIL, negatives none, 2 marked misses |
| `run.r4-transitive.fixture.ts` | `run → stepHelper → deeperHelper → reconstructTrace`; a call outside the closure; a helper passed as a value through a hook | FAIL with path; F3-d; F3-d (marked **known miss**) |
| `inspector.r4-count.fixture.ts` | two `slice(-limit)` in `recentEvents` (n = 1) | first allowed, second FAIL `over-count` |

Two scanner bugs were found by these fixtures and fixed before the outputs above: the cached-length pattern took a whole parameter list as a "type annotation" (it missed `const count = events.length`), and spaces were removed before judging `apply` arguments, which glued `eventLog as T` into one word.

**Limits (stated, not hidden).** m3 is still a lexical heuristic. It does **not** prove that the run path has no copy. Known misses, each kept as an `@expect-miss` or a commented case in the fixtures:
- recursion or a helper whose parameter is not annotated (`cp(eventLog, 0, sink)` in logs context, where no argument-pass rule applies);
- a manual iterator loop (`it = eventLog[Symbol.iterator](); for (r = it.next(); …)`);
- reading through a closure (`const at = (i) => eventLog[i]; … at(i)`);
- a name built at run time, code inside a template literal `${}`, an unannotated parameter body (R3 misses, still present);
- a function passed as a value (callback, hook, method table): it is not a call edge, so it is outside the per-tick closure. The call graph also matches by name only: same-named functions in different files are merged and method calls `.name(` count as calls of `name`, which can over-report; a call through an import renamed with `as`, or through a variable that holds a function, is not followed, which under-reports.
- `loop-index` reports reads as well as writes, so a read-only walk is a finding that needs a listed reason (the five F3-d entries above).
- (R5, R4-2) more forms the R4 and R5 scanners do not see, each kept as an `@expect-miss` in `scan-fixtures-r5/logs.r5-misses.fixture.ts` (logs context) or `run.r5-misses.fixture.ts` (other file):
  - `log.at(i)` inside a loop whose bound is not a length (`for (k < tick) sink[k] = eventLog.at(k)`): `.at` is not a copy method and `loop-index` only matches `log[`;
  - an optional-chain element read `log?.[i]` inside a loop (same reason);
  - `JSON.stringify(eventLog)` in the logs context (only `JSON.parse(JSON.stringify(…))` is a rule; in another file the argument-pass rule does catch it, shown as `@expect arg-pass`);
  - a `do` loop **without braces** (`do sink[q] = eventLog[q++]; while (q < tick);`): only `do {` opens a loop body, so its element reads are not seen; a `while` bound that names `log.length` is still a `loop` finding;
  - a prototype method taken by destructuring and called without a dot (`const { slice } = Array.prototype; slice.call(eventLog)`) in the logs context;
  - an iterable constructor `new Set(eventLog)` / `new Map(…)` in the logs context (caught as `arg-pass` in another file);
  - `Object.getOwnPropertyDescriptors(eventLog)` in the logs context;
  - a method reference called through parentheses, `(0, eventLog.slice)()`, in both contexts;
  - in another file: a rest destructure `const [...copy] = state.eventLog`, and a copy through an object-property alias (`const o = { l: state.eventLog }; o.l.slice()`).
  This list is what the fixtures found, not a complete list: the heuristic does not prove that no other form exists.
m3 is therefore one detector among three. m4 (§2.7) sees built-in copies at run time, and code review must still check what m3 and m4 cannot see.

### 2.6.2 m3 R5: per-tick guard, H1 boundary exception, `inLoop` for every entry (R5, R4-1/R4-2/R4-3, measured)

The R4 files stay unchanged as R4 evidence. R5 adds:
- Script: `_evidence-196/copy-scan-r5.script.ts`. Allowlist: `_evidence-196/copy-scan-allowlist-r5.json`. New fixtures: `_evidence-196/scan-fixtures-r5/*.fixture.ts` (10 files).
- Runner: R5 was run without bash, so the script is its own runner, with the same rules as `reproduce-r4.sh`. The output name must contain `-r5`. An existing name is refused (exit 2). The JSON is built in memory and written once after success with flag `wx` (never overwrites). Each call appends its command, start/end time and exit to `run-log-r5.txt`.
- Outputs (`run-log-r5.txt`, 2026-12-26 03:52:37–03:52:45 +07:00): `copy-scan-fixtures-r5-new.json`, `copy-scan-fixtures-r5-old-r3.json` (R5 scanner on `scan-fixtures/`), `copy-scan-fixtures-r5-old-r4.json` (on `scan-fixtures-r4/`), `copy-scan-base-r5-74965bf.json` (scan of `prototype/src`; `prototype/` is identical to 74965bf on this branch).

**Per-tick guard (R4-1).**
- The allowlist has a new list `forbiddenInPerTick`:
  - F3-d save/load: `serialize`, `deserialize`, `readEventLog`, `rebuildDecisionLog`, `encodeEventLog`, `assertDecisionLogMatchesEventLog`, `assertCanonicalStressEvents`;
  - replay: `firstEventDivergence`, `firstDecisionDivergence`, `firstStateDivergence`, `compareTraces`, `verifyReplay`;
  - inspector: `recentEvents`, `recentDecisions`, `inspect`, `summarizeReplay`;
  - the public copy helpers whose allowlist entry already says "must stay unreachable from run()": `appendEvent`, `appendEvents`, `appendDecision`, `appendDecisionsFromEvents`.
- These names, together with the R4 `outsideRunOnly` function `reconstructTrace`, are guarded.
- A call of a guarded name from **any** function in the transitive per-tick closure (the R4 name-based call graph from `tick`, `finish`, `run`, `appendTickRecords`, `appendTickRecordsOwned`) FAILs with its path, for example `via run -> stepOnce -> checkDay -> assertDecisionLogMatchesEventLog`.
- The guard allows a per-tick caller **no** site. Every site is its own FAIL, and a site inside a loop records `inLoop: true`. A call from outside the closure is reported as F3-d.
- Guarded names not chosen, and why: generic helpers such as `detach`, `isPlainObject`, `definedKeys` and `firstDifference` are left out. Because the graph matches by name, guarding them would fail any same-named per-tick helper. `firstStateDivergence` and `compareTraces`, which reach `firstDifference`, are guarded.
  - (R6, Reviewer R5-2, non-blocking) `jsonValueEqual` (`core/serialization.ts:726` at 74965bf) is also **not** guarded and was missing from this list. It is a generic value compare. A per-tick call of it is not a guard FAIL; it would show only through the argument-pass rule (a log passed to it) or through a guarded caller. Not fixed in the scanner; recorded as a limit.

**H1 boundary exception: defined, not enabled, not chosen (R4-1; R6: H1 is now chosen, the exception is still not enabled, see the last bullet).** H1 (§4.1) would put one `serialize(state)` inside `run()` for the opt-in `saveBytes` at a day boundary. Under the guard that site would FAIL. The exception that H1 would need is written down in `perTickBoundaryExceptions.H1-saveBytes`, with `enabled: false`:
- It admits exactly one edge, `measureBoundarySaveBytes -> serialize`, in `simulation/run.ts`. The boundary function name is a placeholder for the code phase.
- It admits at most `n = 1` site, and that site must not be inside a loop of the boundary function (`inLoop: false`).
- When enabled, that one edge is not followed by the per-tick closure. `serialize`'s own O(L) reads are then F3-d `serializeRead` (reported, not gated, §5.1).
- Even when enabled, these still FAIL:
  - any other caller of `serialize` or of a helper;
  - a second site;
  - a site in a loop.
- What the lexical rule cannot check: that the boundary function runs only once per day boundary and only when `measureSaveBytes` is on. That stays with code review and with the F3-d count (L per boundary).
- **The exception is not applied at src.** Only the owner can change `enabled`, by choosing H1; this document does not. The three fixture entries that are enabled are `fixtureOnly`, and a scan of `src` ignores them.
- (R6) The owner chose H1 on 26 Dec 04:15 ICT (§5.2). That is a design decision only. `copy-scan-allowlist-r5.json` is raw R5 evidence and still says `enabled: false`; it is not edited. Turning the exception on belongs to the code phase, under its own approval, together with the boundary function it names.

**`inLoop` for every entry (R4-3).**
- Every `otherFiles` entry now pins `inLoop`, to the position seen at 74965bf. Examples: `recentEvents`/`recentDecisions` `slice` `false`; `rebuildDecisionLog` `push` and the `replay.ts`/`serialization.ts:751` element reads `true`.
- The R5 scanner FAILs a finding that matches an entry without `inLoop` (`unpinned`). The scan output lists unpinned entries: for `src` the list is empty, and the only unpinned entry is the deliberate fixture entry.

**Results (real run, R5).**
- **Scan of `prototype/src`:** 30 files, 80 findings, **0 FAIL**, per-tick closure 175 functions (same as R4).
  - None of the 21 guarded names is in the closure.
  - The findings are the 46 R4 findings (same verdicts) plus 34 guarded call sites, all outside the closure and reported F3-d. Examples: `main.ts` `demoRun`/`continueRun`/`verifySaveReplay`, `serialization.ts` `serialize`→helpers, `replay.ts` `verifyReplay`/`compareTraces`, `inspector.ts:180-181` `inspect`, and `testing/colonyHealth.ts:166` `runColonyHealth` → `serialize` (the #177 harness's `measureSaveEachDay`, outside `run()`), `:255-266` `checkColonyDeterminism`.
  - `underCount` is the same three `appendTickRecordsOwned` keys as R4.
  - `H1-saveBytes` has `enabled: false` and 0 sites.
- **R3 fixtures under R5:** 77 / 77 met. **R4 fixtures under R5:** 49 / 49 met (no regression).
- **R5 fixtures:** 10 files, 47 expectations, **47 met, 0 unmet**. Markers may name a reason prefix (`@expect <rule>#<reason>`), so a FAIL for the wrong reason does not count.

| Fixture (`scan-fixtures-r5/`) | What it models | Scan result |
|---|---|---|
| `run.r5-guard-direct.fixture.ts` | `tick`/`finish` call `serialize`, `compareTraces`, `verifyReplay`, `recentEvents`, `deserialize`, `inspect` directly; one call outside the closure | 6 FAIL (`guarded`), 1 reported F3-d |
| `run.r5-guard-transitive.fixture.ts` | `run → stepOnce → dayEnd → serialize/inspect`, `run → stepOnce → checkDay → assertDecisionLogMatchesEventLog/firstEventDivergence`; `afterRun → compareTraces`; a helper passed as a value | 4 FAIL with path; F3-d; F3-d (marked **known miss**) |
| `run.r5-guard-count.fixture.ts` | two `firstDecisionDivergence` sites and one `recentDecisions` inside a loop, in `tick` | 3 findings, 3 FAIL (every site counted) |
| `run.r5-h1-disabled.fixture.ts` | the H1 shape (`run → boundarySaveBytes → serialize` at a boundary) with the exception disabled | FAIL "defined but NOT enabled"; `serialize`'s helper FAILs too |
| `run.r5-h1-mechanism.fixture.ts` | exception enabled for this fixture only: two `serialize` sites in the boundary function | first allowed, second FAIL `over-count`; `serialize`'s helpers reported F3-d |
| `run.r5-h1-misuse.fixture.ts` | exception enabled for this fixture only: site inside a loop of the boundary function, and a call from `stepOnce` | FAIL `loop-position`; FAIL `guarded`; helper FAIL |
| `inspector.r5-inloop.fixture.ts` | the one allowed `slice(-limit)` moved into a loop (n = 1 still met) | FAIL `loop-position`; the unmoved `recentDecisions` slice allowed |
| `inspector.r5-unpinned.fixture.ts` | an allowlist entry without `inLoop` | FAIL `unpinned` |
| `logs.r5-misses.fixture.ts` | the R4-2 forms in the logs context (§2.6.1 limits) | 8 marked misses; push-only append allowed |
| `run.r5-misses.fixture.ts` | the R4-2 forms in another file | 6 marked misses; `JSON.stringify` and `new Set` FAIL `arg-pass` |

**Limits (R5).**
- The guard uses the same name-based call graph as R4, so the R4 limits apply:
  - a function passed as a value (callback, hook, method table) is not a call edge;
  - an import renamed with `as`, or a variable that holds a function, is not followed;
  - same-named functions are merged, and `.name(` counts as a call of `name` (this can over-report).
- The guard checks names. A copy of the same work written inline in a per-tick function is a copy-form question (§2.6.1), not a guard question.
- The H1 exception cannot check "once per day boundary"; see above.
- (R6, Reviewer R5-1, non-blocking) The guard's call pattern (`copy-scan-r5.script.ts:307`) does not match a generic call `name<T>(` or an optional call `name?.(`, although the call-graph edges (`:275`) do match `<T>`. A guarded name called in those two forms from the closure is not a FAIL.
- (R6, Reviewer R5-1, non-blocking) The overall result (`copy-scan-r5.script.ts:400`) does not treat `guardedInClosure > 0` as FAIL on its own; it relies on the per-site FAILs. At 74965bf `guardedInClosure` is 0, so the R5 result is unaffected, but a reader must check that field as well as the FAIL count.
- Neither limit is fixed in R6 and no fixture was rerun (owner decision, §5.2). A code-phase scan should fix both or keep them listed here.

### 2.7 Hidden-copy probe: m1 vs m4 vs F1 (R3, N1, measured)

Script: `_evidence-196/hidden-copy-probe.script.ts`. Output: `hidden-copy-probe-r3.jsonl`, 3 rounds of 3 × 14 seed 1, one process each, 01:27:35–01:28:48.

**Setup.**
- The real `tick()` at 74965bf runs, and its per-step events are fed to the three fixture versions of `appendTickRecordsOwned`: clean, hidden slice and hidden loop. Each version has its own run-owned arrays.
- **m4** wraps copy-like built-ins in memory: Array methods, `Symbol.iterator` (spread, `for…of`), `Array.from`, `Object.assign` and `structuredClone`. Nothing in `src` is changed. Only while a fixture call is armed, m4 counts the elements of arrays of length ≥ 1,000.
- Self-calibration on a 5,000-element array: every form is seen, except an index loop (0). `Array.from` counts twice (10,000), because it also calls the iterator. So m4 is a detector, not an exact counter.
- **F1 (append-only, R4 wording)** times only the fixture call, per day. R = mean(last two days) / mean(days 2–3), day 1 excluded. This is **not** the whole-day F1 of §5; the R column below is an append-only ratio. §2.7.1 measures the whole day.

| Version | m1 identity/length fails | owned logs = real logs (seq, tick, event `===`) | m4 elements, day 14 | R, rounds 1/2/3 | max/min days 2+ |
|---|---|---|---|---|---|
| clean | 0 / 0 / 0 | ✓ | 0 | 0.76 / 1.50 / 0.69 | 4.30 / 2.77 / 3.03 |
| hidden slice | 0 / 0 / 0 | ✓ | 153,977,027 | 57.1 / 59.7 / 62.4 | 86.7 / 111.0 / 88.4 |
| hidden loop | 0 / 0 / 0 | ✓ | **0** | 5.32 / 5.93 / 6.20 | 6.16 / 7.41 / 7.31 |

Readings:
- **Identity alone does not see a hidden copy.** Both hidden versions keep the same array objects and the right lengths, so m1 passes on every step.
- **m4 sees the discarded `slice`.** Its daily count equals §2.4's `event copied` for 3 × 14 s1 on **days 2–14 only** (for example 12,186,016 on day 2 and 153,977,027 on day 14). On **day 1** it does not: m4 counted 3,925,076, §2.4 counted 3,100,575. The reason (R4, R3-4): the fixture `slice()` runs on **every** step, while the base `concat` in §2.4 runs only on steps with at least one event (`logs.ts:107-109`). Day 1 has 305 steps with no event (`stepsNoEvents`, §2.7.1); from day 2 on every step has events, so the two counts meet.
- **m4 misses the hand-written loop.** m3 fails it (R3 `loop`, R4 `loop` and `loop-index`). The append-only ratio sees it (R 5.3–6.2 > 2.42 on the append call alone); whether the whole-day F1 sees it is §2.7.1.
- **The clean version's append-only R stays under 2.42 in all 3 rounds.** Its max/min over days 2+ (2.8–4.3) is above 2.42, because a day of the clean append takes only 2–9 ms. A max/min band therefore cannot be used on a few-ms timer, and F1 uses R.
- **Limit.** These R values time the append call alone. They do not show what the whole-day F1 of §5 would read: `tick()` (≈ 200–370 ms per day at 3 colonists before the knee, §2.8) dilutes a hidden copy. §2.7.1 measures that.

### 2.7.1 Day-level probe: append-only vs whole-day R (R4, R3-2, measured)

Script: `_evidence-196/hidden-copy-day-probe.script.ts`. Outputs: `hidden-copy-day-probe-r4-round1.jsonl`, `-round2.jsonl`, `-round3.jsonl`; 3 × 14 seed 1, one process and one command per round (`run-log-r4.txt`, 03:06:51–03:07:48), same machine and Bun 1.5.0 as §2.7.

**Setup.** Per day it times:
- `tickMs`: the real `tick()` at 74965bf;
- `baseCopyMs`: the part of `tickMs` spent in the base copy-on-append. An in-memory wrapper on `Array.prototype.concat` times only calls whose `this` is the pre-step `state.eventLog` or `state.decisionLog`;
- `appendMs`: each R3 fixture append (clean, hidden slice, hidden loop), unchanged.

From these it forms `dayEst = tickMs − baseCopyMs + appendMs`, an **estimate** of a B-run day (owned append, no base copy), and the same R as §5 (day 1 excluded).

| Series | clean, rounds 1/2/3 | hidden slice | hidden loop |
|---|---|---|---|
| R append-only (as §2.7) | 1.65 / 3.28 / 2.07 | 6.59 / 6.37 / 5.27 | 6.66 / 7.50 / 5.34 |
| R `dayEst` (estimated B-run day) | 1.35 / 1.95 / 1.15 | **2.416** / 3.095 / **2.043** | 3.18 / 3.86 / 2.70 |
| R `tickMs + appendMs` (base tick still copies) | 10.7 / 14.5 / 9.2 | 10.0 / 12.7 / 8.5 | 9.5 / 12.4 / 7.9 |

(R5, R4-4) The hidden-slice cell shows 3 decimals because round 1 (2.416) is just under the 2.42 option; rounded to 2 decimals it would read as equal to it. Values from `hidden-copy-day-probe-r4-round1/2/3.jsonl`, read again in R5, not rerun.

Other values: `R_tickMinusCopy` (estimated day without any append) 1.35 / 1.93 / 1.14. All three rounds: owned logs equal the real logs; day 1 has 305 steps with no event, days 2–14 have none.

Readings (only what this evidence shows):
- **Append-only and whole-day R are different numbers.** The R3 claim "F1 catches the hidden loop (R 5.3–6.2)" holds for the append-only ratio only.
- **Estimated whole day, hidden loop:** R 2.70–3.86, above 2.42 in all 3 rounds, with a smaller margin than append-only.
- **Estimated whole day, hidden slice:** R 2.04 and 2.416 in rounds 3 and 1, **below** 2.42, and 3.10 in round 2. So a whole-day F1 at 2.42 would **not** reliably catch a discarded `slice` at 3 × 14. m3 and m4 catch it (§2.6, §2.7).
- **Estimated whole day, clean:** 1.15–1.95, under 2.42, but round 2 is close (1.95). The 2.42 option is not changed here, and this probe does not choose it.
- **Base tick:** with the base copy still in `tick()`, R is 8–15 for every version. That is the cost #196 is about; it hides the difference between the versions.
- **Limits.** `dayEst` is an estimate by subtraction, not a B-run (no B-run code exists; R6: B-run is chosen as the design, but its implementation is not approved yet). On days 13–14 `baseCopyMs` jumps to 1.1–3.7 s; part of the garbage-collection cost of the base copy may fall outside the timed `concat`, so `tickMs − baseCopyMs` may still hold some base-copy cost. The wrapper adds a small cost to every `concat`. Three versions' owned arrays are alive together, which uses memory a B-run would not. One machine, one config, one seed.
- **Consequence:** whole-day F1 is a backstop, not the detector; m3 and m4 are the detectors, and a hidden copy may stay under an F1 threshold.

### 2.8 Supplementary baseline for §6 test 10 (R3, Jarvis finding, measured)

Jarvis found two gaps:
- §6 test 10 asked for extrema to match the §2.2 jsonl, but `baseline-74965bf.script.ts` keeps no extrema.
- §2.2 never ran `measureSaveEachDay`.

Script: `_evidence-196/baseline-supplement.script.ts`. Same harness call, same 6 configs, same seeds and days, one process each.

Outputs:
- `baseline-supplement-74965bf.jsonl`: normal mode, 01:28:59–01:30:48. It keeps **every** `DayHealth` field, including `pairsWithRecord`, `minAffinity`, `maxAffinity`, `hostileOrFracturedDirections`, `eventLogRecords` and `decisionLogRecords`.
- `baseline-savebytes-74965bf.jsonl`: `measureSaveEachDay: true`, a separate round in its own processes, 01:30:51–01:32:48. Its `wallMs` is printed but marked `wallMsComparable: false`, because a 12–23 MB serialize per day changes the heap. Only counts and `saveBytes` are evidence from it.
- `compare-r3.json`: `allOk: true` for all 6 configs.
  - Normal vs. §2.2 (all 3 rounds): `foodOutTick`, final save SHA-256 and bytes, and per-day `foodPhase`/events/decisions/both log counts are equal.
  - Savebytes vs. normal: all 20 count and extrema fields are equal on every day. Day-end `saveBytes` is present on every day, and its last value equals the final save bytes. Normal rows have `saveBytes: null`.

Last-day values (full rows in the jsonl):

| Config | Seed | pairs | minAffinity | maxAffinity | hostile/fractured | eventLog | decisionLog | saveBytes day 1 → last |
|---|---|---|---|---|---|---|---|---|
| 8 × 10 | 1 | 26 | −52.5 | −21.000000000000405 | 4 | 192,784 | 1,815 | 1,190,907 → 23,180,860 |
| 8 × 10 | 2 | 27 | −40 | −0.5 | 0 | 195,754 | 2,005 | 1,238,165 → 23,797,987 |
| 8 × 10 | 3 | 28 | −52.5 | −1.02 | 8 | 191,964 | 1,859 | 1,190,735 → 23,135,513 |
| 3 × 14 | 1 | 3 | −40 | 100 | 0 | 110,443 | 1,324 | 448,638 → 13,419,815 |
| 3 × 14 | 2 | 3 | −40 | 21.15000000000149 | 0 | 106,602 | 1,272 | 402,962 → 12,916,561 |
| 3 × 14 | 3 | 3 | −40 | 49.889999999995645 | 0 | 105,400 | 1,153 | 496,064 → 12,570,234 |

Extrema are compared with `===` on the parsed numbers, so tiny float tails count.

**N5 init cost.** The normal mode also times, after the run and outside every `wallMs`, `slice()` of the final logs. This is the F3-a copy that a B-run `run()` would make when it starts from that state.
- 3 times each: eventLog 105–196k records took 2.1–6.8 ms; decisionLog 1.2–2.0k records took ≤ 0.03 ms.
- Day-1 `wallMs` of these normal rounds was 453–511 ms (8 colonists) and 226–267 ms (3 colonists).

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
- **B-run (ownership scoped to `run()`) — recommended; chosen by the owner in R6 (§5.2), not implemented.** Inside `run(initial, totalTicks)`:
  1. When `totalTicks > 0`, `run()` copies `initial.eventLog` **and** `initial.decisionLog` into run-owned arrays **before the first step, without any condition**. The copy does not wait for the first event or the first decision, so `initial` is never touched. §2.5 shows why this matters: at base a step with no decision hands the caller's `decisionLog` on by reference, and day 1 has steps with no events at all. When `totalTicks === 0`, `run()` returns `{ finalState: initial, events: [] }` with no copy, as at base (`checks-74965bf.json`: identity ✓).
  2. Later steps append in place to those run-owned arrays through an internal tick path (for example an internal `appendTickRecordsOwned` or an internal option of `finish`), with the same seq/tick/event records in the same order.
  3. Intermediate states never leave `run()`; only `finalState` (and the `events` array) is returned, so no caller can hold a state whose log later grows.
  4. The public `tick()` and the public `appendTickRecords` keep their current copy-on-append contract, so `logs.test.ts:87-93` and every direct `tick()` caller stay valid.
- K-IMM: yes for every state a caller can see. K-REP: yes, `verifyReplay` passes `initial` to `run()`, which copies before the first push; `expected` is only read. K-INS: unchanged. K-SAVE / K-V9 / K-BEH: same records, same order, same serialize code, so the bytes should be identical (to be proven by the SHA gate, §6).
- Shape: unchanged (`readonly EventRecord[]`), so **no ADR is required** under the work order's rule.
- Cost: O(events) per tick plus one O(L₀) copy per `run()` call.
- Open point H (owner/Reviewer decision; R6: the owner chose **H1**, §5.2): the #177 harness `colonyHealth.ts` calls `tick()` directly per step and so would **not** get faster with B-run, and the flat criterion in §5 is measured with that harness. Choices:
  - **H1 (chosen in R6, not implemented; full contract in §4.1):** `run()` (or an internal sibling) accepts an optional observer. Each step it receives a **detached projection**: clock, food and deep copies of the step's events. At set boundaries (each day for the harness) it also receives relationship extrema, both log lengths and an optional save size computed inside `run()`. It never receives the state, a log or any object that the log holds. `colonyHealth` uses it.
  - **H2:** `colonyHealth` advances day by day with `run()` and only replays the transition day tick by tick to find `foodOutTick`.
  - **H3:** a separate run-scoped stepper object that owns the arrays and exposes `step()` plus a final `finish()`.
  H1 is the smallest change that keeps per-tick food-out detection; H1–H3 all touch `src/testing/colonyHealth.ts` and so are code-phase work.
  - Note on H2: it calls `run()` once per day, so the init copy (L₀ per call, §5 F3-a) happens once a day. The total is O(D × L) per harness run, which is the shape #196 removes. H2 therefore cannot meet F3 unless the init copy is also removed. H1 keeps a single `run()` call.

### 4.1 H1 observer contract (R2, answers Reviewer P1-1)

**What `colonyHealth.ts` needs today (read at 74965bf):**

| Need | Read at | Frequency |
|---|---|---|
| `state.clock.tick`, `state.world.foodStock` after each step (food-out detection) | `:125-127` | every step |
| the step's events (kind, `status`, `colonistAId`/`colonistBId`) | `:128-149` | every step |
| `state.world.foodStock` at day start and day end (`foodPhase`, `foodStockAtDayEnd`) | `:117`, `:152`, `:157` | every day |
| relationship extrema (`pairExtremes`: pair count, min/max affinity, hostile-or-fractured directions) | `:153`, `:81-98` | every day |
| `eventLog.length`, `decisionLog.length` | `:164-165` | every day |
| `saveByteLength(serialize(state))` when `measureSaveEachDay` | `:166` | every day (optional) |
| `now()` around the day's steps; the save size is **outside** `wallMs` | `:123`, `:151` | every day |
| `finalState` | `:170` | once, at the end |

**Proposed shape** (names are illustrative, to be fixed in the code phase):

```ts
interface StepProjection {            // built after every step
  readonly tick: number;              // clock.tick after the step
  readonly foodStock: number;         // world.foodStock after the step
  readonly events: readonly TickEvent[]; // structuredClone of the step's events: new objects, same order
}
interface BoundaryProjection {        // built after the step where clock.tick % boundaryTicks === 0
  readonly tick: number;
  readonly foodStock: number;
  readonly eventLogLength: number;    // numbers only, never the array
  readonly decisionLogLength: number;
  readonly relationshipExtrema: { pairs: number; minAffinity: number; maxAffinity: number; hostileOrFracturedDirections: number };
  readonly saveBytes: number | null;  // UTF-8 bytes of serialize(state), computed inside run(); null unless requested
}
interface RunObserver {
  readonly onStep?: (p: StepProjection) => void;
  readonly boundaryTicks?: number;    // the harness passes TICKS_PER_DAY
  readonly measureSaveBytes?: boolean;
  readonly onBoundary?: (p: BoundaryProjection) => void;
}
```

**Rules:**

1. **No alias leaves `run()`.**
   - `run()` never passes the observer a `SimulationState`, a log array, a log record, the relationship store, the prng or any object reachable from the state.
   - `events` are deep copies (`structuredClone`; it keeps `-0`, `Infinity` and `undefined`, unlike JSON), so a mutation cannot reach the log record (§2.5 shows the alias exists today).
   - The extrema are computed inside `run()` by the same code as `pairExtremes`, which moves to a shared helper, and only numbers come out.
   - `saveBytes` is computed inside `run()`, and only the number leaves.
2. **No whole-log copy for the projection.** Log lengths are O(1). Events are copied per step, so the cost is O(events of that step) (counted as F3-c). The relationship copy is limited to numbers (O(pairs), 28 pairs at 8 colonists). The only O(L) work at a boundary is the opt-in `serialize` for `saveBytes`, which is counted on its own (F3-d) and is not part of the flat gate.
3. **Mutation by the callback.** The projection objects are new on every call and `run()` never reads them back, so a callback that mutates them changes only its own copy. The state, the logs, `initial` and the final result stay the same. A code-phase test asserts this (§6 test 9).
   - Optional for tests: `Object.freeze` on the projection, so a mutation throws in strict mode. Not required.
4. **Re-entrancy.**
   - The callback holds no handle to the running state, so it cannot step or branch this run.
   - It may call `run()` or `tick()` on another state. That is safe only if `run()` keeps every piece of mutable bookkeeping (run-owned arrays, F3 counters) in locals of that call and none at module level. This is a hard rule for the code phase (§6 test 9).
   - The return value of the callback is ignored. It cannot stop or change the run.
5. **Exceptions.** If the callback throws, `run()` stops and rethrows. No partial state is returned, the run-owned arrays become garbage, and `initial` is untouched because of the up-front copy (§4 step 1).
6. **Order and timing (`colonyHealth`).**
   - `onStep` runs before `onBoundary` for the same step.
   - The harness keeps the same `foodOutTick` rule: in `onStep`, `if (foodOutTick === null && p.foodStock === 0) foodOutTick = p.tick`. This is the same after-step clock and food read as `:127`, so `foodOutTick` must stay equal to §2.2 for all 6 configs (§6 test 2).
   - `fedAtStart` for day d is the `foodStock` of the previous boundary, or `initial.world.foodStock` for day 1. The harness reads this from its own `initial` before it calls `run()`, as `:113`/`:117` do now.
   - `wallMs` uses the same boundaries as base:
     - **Start:** day 1 starts with `now()` just before `run()`. Each later day starts with `now()` as the **last** statement of the previous `onBoundary`. At base `started = now()` also runs after the previous day's extrema, save and push (`:123`).
     - **End:** `now()` as the **first** statement of the day-end `onStep` (the step where `p.tick % TICKS_PER_DAY === 0`), like `:151`.
   - So `wallMs` still excludes the extrema and the optional save measurement, which run inside `run()` between the day-end `onStep` and `onBoundary`.
   - The one new cost inside `wallMs` is the per-step event clone and the projection object. That cost is O(events per step), it is reported (F3-c), and it is not subtracted.
   - **Init cost (R3, N5).** Day 1's `wallMs` starts before `run()`, so it also holds the F3-a copy of `initial`'s logs (§4 step 1). That copy is O(L₀) and is not 0 when `initial` is not empty, for example `continueRun` after a load, or the harness started from a saved state.
     - `run()` times that copy itself and gives it to the observer once, before the first `onStep`, as `initMs` together with `L₀e`/`L₀d` (for example in an `onRunStart` projection; the name is fixed in the code phase).
     - The harness reports `initMs` as its own field and does **not** subtract it from day 1.
     - **Owner ruling A (26 Dec 2026 16:53 ICT, D-196-IMPLEMENT-A).** `run()` does **not** call the clock for the init copy when **both** `initial.eventLog.length === 0` and `initial.decisionLog.length === 0`; then `initMs = 0` when a clock is given (null without one). The copy itself is still made: both run-owned arrays are created before the first step of every `run(x, n > 0)`, never skipped and never an alias, also for empty logs. `run(x, 0)` returns `x` itself with no copy. When either log is non-empty, the copy is timed with the same clock and reported as `initMs`, still not subtracted from day 1. Reason: the existing harness test with a fake clock (`colonyHealth.test.ts`, fresh colony, day-1 `wallMs` = 5) must keep its expected value; a fresh colony has nothing to copy. No-clock determinism, null semantics and the day-1 boundaries above are unchanged.
     - F1/F2 never use day 1 (§5), so the init copy cannot move the flat check.
     - At base, the same copy of 105–196k records takes 2.1–6.8 ms on this machine (§2.8).
7. **Without an observer** `run()` builds no projection at all, so `main.ts`, `verifyReplay` and `checkColonyDeterminism` do no extra work.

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

**Decision (R6, owner, 26 Dec 2026 04:15 ICT; §5.2):** B-run, with harness choice H1 (§4.1) and the F3 structural gate (§5.1). This was the R2–R5 proposal; it is now chosen as the design. No code exists, and implementation needs a separate approval. No ADR, because neither the `SimulationState` log shape nor `TickResult` changes; the H1 observer is a new **optional** parameter of `run()`. If the owner prefers A or C, or if the code phase finds that the observer needs a state-shape change, stop and open ADR 0029 first.

## 5. Candidate "flat" criteria (R6: the owner's choice is in §5.2)

Noise seen in the baseline (18 processes, 3 rounds per config/seed):

- Day-level CV across rounds, days 2+: n = 66, median 0.16, p90 0.43, max 0.87. Day 1 is consistently slower (warm-up) and should be left out.
- Within one run, before the ≈100k knee, max/min day time over days 2+ ranges 1.11–2.42 (median ≈1.73, n = 18). This is an upper bound on noise because `concat` already grows to 25–43% of the day before the knee (§2.3).
- Baseline ratio R = mean(last two days) / mean(days 2–3), per run: 4.95–22.2 (8×10: 7.8–22.2; 3×14: 5.0–9.1).

Candidates:

| ID | Criterion | What the baseline gives | Note |
|---|---|---|---|
| F1 | Timing ratio R ≤ x on every config/seed, 3 rounds, day 1 excluded | baseline 4.95–22.2; same-run noise band 1.11–2.42 | x from the noise band: e.g. its max (2.42) or median (≈1.73). Noisy on a laptop. R3: F1 or F2 is a **required** sanity guard; R ≤ 2.42 is offered as an option only (below). R6: the owner chose F1 R ≤ 2.42 as the sanity guard (§5.2). |
| F2 | Slope of ms/day against day (days 2..N, 3 rounds) has a 95% CI that includes 0, or is below y% of the mean per day | baseline slope clearly positive | Needs a fixed regression recipe; more robust than one ratio. |
| F3 | Deterministic copy counter of both logs (definition below), not a timer | §2.4: 8×10 s1 copies 31.1 M → 264.8 M event records per day (773–13,008 × the records appended); 1.06–1.37 billion per run | Same on every machine and round (§2.1 rerun: byte-identical). |

F1 and F2 (R2) are **time sanity checks only**. Each compares the code-phase run with the §2.2 baseline **on the same runtime** (Bun 1.5.0 here, on the same machine, same configs and seeds, 3 rounds). They are never compared across Bun and Node. The §2.1 rerun shows the same script moving by up to +42% on one day, so neither can be the hard gate.

**F1/F2 as a required sanity guard (R3, N1).**
- The code-phase gate (§5.1) **must** include F1 or F2. It is not optional.
- The guard is valid only under all of these conditions:
  - same runtime and same machine as §2.2;
  - the 6 configs with the same seeds;
  - 3 rounds, one fresh process each;
  - day 1 excluded (§4.1 rule 6, N5).
- The guard is needed because m4 does not see a hand-written loop copy (§2.7). (R5, R4-5) What the evidence shows for that case:
  - m3 catches it only in the forms it recognises: the hidden-loop fixture fails m3 (§2.6, §2.6.1), and the forms listed in §2.6.1 limits are not caught.
  - Timing **may** see it: in §2.7.1 the estimated whole day (`dayEst`, an estimate by subtraction, not a B-run; one config, 3 colonists × 14 days, seed 1, 3 rounds) gave hidden-loop R 2.70–3.86, lowest 2.70, above 2.42 in 3 of 3 rounds.
  - That is not shown for other configs, other seeds, other loop forms or a real B-run. So F1/F2 is a backstop for this case, not a proof that it is caught.

**F1 option for the owner (R2–R5 text; R6: chosen as the sanity guard, §5.2; still not a pass):** R ≤ **2.42** on every config/seed and every round.
- 2.42 is the top of the same-run noise band above.
- In §2.7 the **append call alone** gave R = 0.69–1.50 (clean) and R = 5.3–6.2 (hidden loop). These are append-only ratios, not whole-day F1 (R4, R3-2).
- In §2.7.1 the **estimated whole day** gave R = 1.15–1.95 (clean), 2.70–3.86 (hidden loop) and 2.04–3.10 (hidden slice, under 2.42 in 2 of 3 rounds). So at this threshold F1 does not reliably catch every hidden copy; it is a guard, and m3/m4 are the detectors. These are estimates, not a B-run.
- Other values the owner could have picked: ≈ 1.73 (median of the band), or an F2 slope rule. (R6: not chosen.)
- This document does not choose a value; the owner chose 2.42 in R6 (§5.2). No F1 run on B-run exists, so nothing has passed it.

**Suggestion (R2–R5 proposal; R6: chosen by the owner, §5.2):** F3 as the hard gate, with F1 or F2 as the required sanity guard. The owner picks the x or y for F1/F2 (R6: F1 with x = 2.42).

### 5.2 Owner decision log (R6)

**26 Dec 2026 04:15 ICT, owner (boss), relayed by Jarvis and the MPT Manager.** The #196 part, in the owner's words:

> #196 เลือก B-run + H1 + F3 structural gate; F1 ≤2.42 เป็น sanity guard (ทุก config/seed/round, วัน 1 excluded, same runtime/machine) ไม่ใช่หลักฐานเดียว; ต้อง K-IMM/K-REP/K-SAVE/K-BEH และ m1–m4.
>
> #196 ต้องทำ implementation ก่อน #199 หลังอนุมัติแยกอีกครั้ง.

Same decision, in this document's terms:
- **Chosen:** B-run (§4 B), harness H1 (§4.1), and the F3 structural gate (§5.1) as the hard gate.
- **F1 R ≤ 2.42** is a **sanity guard** only, never the only evidence. It applies on every config/seed and every round, with day 1 excluded, on the same runtime and the same machine as §2.2.
- **Also required:** K-IMM, K-REP, K-SAVE and K-BEH (§3), and the measures m1–m4 (§5.1).
- **Not yet done or approved:**
  - No B-run or H1 implementation exists. Implementation needs its own approval.
  - #196 is implemented before #199.
  - Nothing here is a pass. No gate has been run on B-run code, and no ADR is accepted or created (see the header ADR line).
- **Non-blocking limits recorded with this decision (Reviewer round 5):** R5-1 (guard call pattern and `guardedInClosure` result) and R5-2 (`jsonValueEqual` not guarded) in §2.6.2. The owner ruled that a text-only fix is enough, with no scanner change and no fixture rerun.
- **Consequence for the gate:** the F1/F2 choice in §5.1 and §6 test 6 is F1 R ≤ 2.42, under the conditions above. The H1 `saveBytes` boundary exception (§2.6.2) stays disabled in the R5 evidence. Enabling it is code-phase work under the implementation approval.

### 5.1 F3 definition (R2, answers Reviewer P1-2)

**Counters.** They are per `run()` call and per log ℓ ∈ {eventLog, decisionLog}. They are kept in locals of that call (§4.1 rule 4).

| Counter | Meaning | Gate |
|---|---|---|
| F3-a `initCopiedℓ` | old records written into the run-owned array before the first step | `= L₀ℓ` when `totalTicks > 0` (L₀ = `initial.ℓ.length`), `= 0` when `totalTicks === 0`. One time per `run()` call; `continueRun` after load is one call, so it pays L₀ once. Measured at base: 4,142 / 27 (§2.5). |
| F3-b `stepCopiedℓ(s)` | records that existed before step s and were written again into any array during step s | `= 0` for every step s of the run |
| F3-b′ `appendedℓ(s)` | new records added during step s | `=` the step's events (ℓ = eventLog) or its decision events (ℓ = decisionLog), i.e. bounded by the new records of the step |
| F3-c `projectionCopied` | event objects deep-copied for the H1 observer | `≤` events of the step; 0 with no observer. Reported, not gated. |
| F3-d `serializeRead` | records read by the opt-in `saveBytes` serialize at a boundary, and by any snapshot outside the run (`inspector` `slice(-limit)`, `serialize` by the caller, `reconstructTrace` over both logs, `verifyReplay`'s `compareTraces`) | reported on its own; **not** part of the gate; L per boundary when `measureSaveBytes` is on, 0 otherwise. `reconstructTrace` is outside-run only: a call from a per-tick function fails m3 (§2.6). (R5) The same holds for every name in the R5 guard list (`serialize`, the replay and inspector helpers, §2.6.2); the H1 `saveBytes` boundary serialize would need the `H1-saveBytes` exception, which is defined but disabled in the R5 evidence (§2.6.2). R6: H1 is chosen (§5.2); enabling the exception is code-phase work |

**Structural limit.** For one `run(initial, T)` call with N new event records and M new decision records:

- Total log element writes = `L₀e + L₀d + N + M` **exactly**, with F3-a contributing `L₀e + L₀d` and F3-b′ contributing `N + M`.
- No other write is allowed.
- At most one live run-owned array per log at any time.
- At base, the same run writes `Σ stepCopied + N + M` (§2.4: 1.06–1.37 billion for a 10–14 day run, against N ≈ 0.1–0.2 million).

**How the counters are measured.** The counters cannot depend on `concat`, `slice`, spread or `push`, so four measures are combined (m4 added in R3):

1. **m1, identity/length rule at each step.** This is §2.4's rule, `copied = (out === in) ? 0 : n` and `appended = out.length − n`, applied inside `run()`'s step loop to the run-owned arrays. Because the rule reads only identity and length, it is the same for every copy method. The direct-`tick()` path keeps base behaviour (copy on append), and the §2.4 probe measures that path unchanged.
2. **m2, counting Proxy for F3-a.** A test passes `initial` with Proxy-wrapped logs (§2.5).
   - The test asserts that the index reads equal `L₀` for each log, once per `run()` call, whatever T is.
   - It asserts that no write trap fires on the caller's arrays, and that the save equals the unwrapped run.
   - Any copy method has to read through the Proxy, so a `slice` or spread copy cannot hide from it.
3. **m3, structural rule for hidden copies.** m1 cannot see a copy that is made and then thrown away inside a step. Identity alone never sees one: in §2.7 both hidden versions pass m1 on every step. Two code-phase rules close that gap:
   - **(i)** Only `records/logs.ts` may create or grow a log array, through one run-owned append function that counts its own writes by the same identity/length rule.
   - **(ii) (R3)** A static scan (§2.6) covers `prototype/src/**/*.ts` (not tests) **including `records/logs.ts`**.
     - Inside `logs.ts`, every copy-like operation **that the scan recognises** must be listed in the allowlist of its own function, with its count `n` and loop position (R4). A discarded `slice`, a spread, a `push.apply`, a `for…in`, `Object.entries`, or a loop bounded by `log.length` or a cached copy of it, or one that reads `log[...]`, inside the run-owned append therefore fails (fixtures in §2.6.1). Copies written in a form the scan does not recognise (§2.6.1 limits: recursion through an unannotated helper, a manual iterator, a read through a closure, and the N2 misses below) are **not** caught by m3.
     - Outside `logs.ts`, every operation on a log, every alias and every log passed as an argument must be listed for its file and function. Every allowed read is classed F3-d.
     - The full operation list is in §2.6 and §2.6.1. Since R3 it includes `toSpliced`/`toSorted`/`toReversed`/`with`, `Object.assign`, `Array.prototype.x.call`, `Reflect.apply`, copy loops, aliases and indirect calls; since R4, cached-length loops, element reads in loops, `for…in`, `Object.entries`/`keys`/`getOwnPropertyNames`/`fromEntries`, `Reflect.ownKeys`, `x.name.call/apply/bind` on any receiver, and `outsideRunOnly` calls reached transitively from a per-tick function; since R5, any call of a guarded F3-d, replay or inspector name (`forbiddenInPerTick`) from the per-tick closure, the `H1-saveBytes` boundary exception (defined, disabled), and a FAIL for an allowlist entry without `inLoop` (§2.6.2).
   - **Limit (N2).** The scan is lexical and has no type information. It does not claim to see:
     - a log reached through an unannotated parameter;
     - a log reached through a name built at run time;
     - code inside a template `${}`;
     - (R4) recursion or a helper with an unannotated parameter, a manual iterator loop, a read through a closure, and a per-tick function reached only as a value (§2.6.1);
     - (R5) `.at(i)` or `?.[i]` in a loop with a non-length bound, `JSON.stringify` of a log inside `logs.ts`, a brace-less `do`, and the other forms in the §2.6.1 R5 list. That list is not complete.
     The fixtures show each of these as a marked miss. m4 and the F1/F2 guard cover part of this gap at run time.
   - The scan is tested against the fixtures in `_evidence-196/scan-fixtures/`, (R4) `_evidence-196/scan-fixtures-r4/` and (R5) `_evidence-196/scan-fixtures-r5/` (positive, negative and boundary). These model the real `logs.ts`, `run.ts` and `inspector.ts` code (§2.6, §2.6.1).
4. **m4 (R3), runtime detector for discarded copies.** In a test process only, copy-like built-ins are wrapped and armed around each run step. An armed read of a log-sized array (≥ 1,000 elements) counts as a hidden copy.
   - Gate: 0 armed elements on every step of the run path.
   - It sees `slice`, `concat`, `map`, `filter`, spread, `for…of`, `Array.from`, `Object.assign`, `structuredClone`, the `to*` methods and `Array.prototype.slice.call`.
   - It does **not** see a hand-written index loop (§2.7). (R5, R4-5) m3 catches that case in the forms it recognises (not those in §2.6.1 limits). F1/F2 may see it: the §2.7.1 `dayEst` estimate (not a B-run; one config/seed, 3 rounds) put the hidden loop at R ≥ 2.70, above 2.42 in 3 of 3 rounds. That is not shown in general (§5).

**Structural budget, and how it is checked (R3).** The budget per `run()` call is:
- exactly `L₀e + L₀d` element writes for the init copy (F3-a);
- exactly `N + M` writes for appends (F3-b′);
- 0 re-copies (F3-b);
- one live owned array per log.

No single measure proves the budget, so it is checked by four measures together:

| Part of the budget | Checked by |
|---|---|
| init writes = L₀, caller never written | m2 (Proxy reads = L₀, no write trap) |
| appends = N + M, same array object every step | m1 (identity constant, length = L₀ + appended so far) |
| no discarded copy through a built-in | m4 (0 armed elements) |
| no copy in the run path in the forms m3 recognises (§2.6, §2.6.1); not every written form | m3 (per-function counted allowlist in `logs.ts` and other files, transitive per-tick closure) |
| a copy that all of the above miss | F1/F2 guard (timing) may see it, but not reliably (§2.7.1: a hidden `slice` stayed under 2.42 in 2 of 3 rounds); code review covers the rest |

**Gate (R2–R5 proposal; R6: chosen by the owner, §5.2; not run, because no B-run code exists).** The gate runs on the 6 configs of §2.4, in one process per config, on Bun:

- F3-a and F3-b′ hold exactly, F3-b is 0 on every step, and the structural-limit sum holds.
- m2 passes for `run(x, 1)`, `run(x, 1440)` and continue-after-load.
- m3 (ii) passes, with the per-function allowlist for `logs.ts`, and the scan still meets every fixture expectation.
- m4 counts 0 armed elements on the run path.
- The F1 sanity guard the owner chose (R6) passes: whole-day R ≤ 2.42 on every config/seed and every round (same runtime, same machine, 6 configs, 3 rounds, day 1 excluded). It is a guard, never the only evidence.
- K-SAVE holds: final save SHA-256 equals §2.2.
- K-BEH holds: per-day counts equal the §2.2 jsonl.
- K-IMM and K-REP hold (§6 tests 1, 4, 7 and 8).

**Before and after.** The same `copies` mode, run on the code-phase branch on its direct-`tick()` path, must reproduce `copy-probe-74965bf.jsonl` byte for byte, because the public `tick()` keeps its contract. The run-path numbers come from m1 inside `run()`.

## 6. Code-phase test plan

1. **Immutability (K-IMM).** Keep a state from mid-run (via `run()` for k ticks, and via direct `tick()`); run further from it and from its successor; assert the kept state's `eventLog`/`decisionLog` length and a SHA-256 of `serialize(kept)` and of `recentEvents(kept, n)` are unchanged. Also assert `initial` passed to `run()` is unchanged (hash before/after).
2. **Determinism, two processes.** Run the §2 matrix in two fresh processes; final-save SHA-256 must equal each other **and** the §2.2 baseline values; per-day events/decisions/log lengths must equal the baseline jsonl.
3. **Save/load mid-run.** Serialize at a mid-run day (before and after the knee, e.g. day 3 and day 7 for 8×10), `deserialize`, `continueRun` to the end; the final save must equal the uninterrupted run's bytes (and the baseline SHA). Include `checkColonyDeterminism` from `colonyHealth.ts`.
4. **verifyReplay.** `verifyReplay(initial, expected)` reports a full match; hash `initial` and `expected` before and after to show neither is mutated; no expected value in any test is edited.
5. **Existing purity tests.** `records/logs.test.ts` (including `:87-93` "does not mutate the input log" and the not-frozen assertion) and the tick/run purity tests stay unchanged and green; the full suite and `tsc --noEmit` pass.
6. **Flat gate.** F3 as defined in §5.1 (m1 + m2 + m3 + m4), plus the required F1 sanity guard the owner chose in R6 (R ≤ 2.42 on every config/seed and round, §5.2), on the same runtime as §2.2 (same machine, 6 configs, 3 rounds, day 1 excluded). `initMs` is reported on its own (§4.1 rule 6). The results are recorded next to this baseline. Each output gets a new name through `reproduce-r3.sh` or (R4) `reproduce-r4.sh`, which write only after success (§2.1). F1 is computed on the **whole day** (as §2.7.1), not on the append call alone, and reported next to the append-only ratio.
7. **(P2) First step with no events, and first step with no decision.**
   - Take two real states as fixtures:
     - a day-1 state whose next step has 0 events (§2.4: 304–726 such steps on day 1);
     - the tick-1440 state of 3 colonists, seed 1, whose next step has events but 0 decisions (§2.5).
   - For each fixture, call `run(x, 1)` and `run(x, 2)`. Assert that `x.eventLog` and `x.decisionLog` keep their length, contents and SHA-256 of `serialize(x)`.
   - Assert that no write trap fires when the logs are Proxy-wrapped (m2). This checks, for these two fixtures, that the copy in §4 step 1 is unconditional.
   - Also assert F3-a = L₀ for both logs in both cases, including the log that gains nothing on that step.
8. **(P2) `run(x, 0)` identity.**
   - `run(x, 0).finalState === x` (same object, not just equal) and `events.length === 0`.
   - Check this for a fresh state, a mid-run state and a just-loaded state.
   - F3-a = 0, and the Proxy sees 0 reads.
9. **(P2 / P1-1) Observer detachment, mutation and re-entrancy.**
   - **Detached:** every `StepProjection.events[i]` is `!==` the event in the final `eventLog` with the same seq, and `!==` the `run().events` entry, while `toEqual` holds. A decision event's `outcome` is `!==` the decision record's `outcome`.
   - **Mutation:** a callback deletes fields, pushes into arrays and reassigns numbers on every projection it gets. The final save SHA-256, `run().events` and the `initial` hash still equal a run without an observer.
   - **Re-entrancy:** a callback calls `run()` on a second colony inside `onStep` and `onBoundary`. Both runs give the same saves as when run alone, and each run's F3 counters are its own.
   - **Throw:** a callback throws on step k. `run()` rethrows, and `initial` is unchanged (hash).
   - **No alias in the projection:** walk every value reachable from a projection and assert that none is `===` an object reachable from the final state.
10. **(P1-1) Harness equivalence (R3: against the supplementary baseline).** `runColonyHealth` on H1 is run on the 6 configs.
    - Compare with `baseline-supplement-74965bf.jsonl` (§2.8), field by field with `===`: `foodOutTick`, and every per-day `DayHealth` field except `wallMs`. This covers `foodPhase`, all counts, `pairsWithRecord`, `minAffinity`, `maxAffinity`, `hostileOrFracturedDirections`, `eventLogRecords` and `decisionLogRecords`.
    - The §2.2 jsonl has no extrema, so it is used only for counts and the SHA-256.
    - With `measureSaveEachDay`, in a separate run whose timing is not compared, the per-day `saveBytes` must equal `baseline-savebytes-74965bf.jsonl`.
    - `finalState` saves must equal the §2.2 SHA-256.
11. **(P1-2 / N2) Static copy guard.** This is the m3 (ii) scan of §2.6, in its R5 form (§2.6.1, §2.6.2).
    - It passes on the code-phase tree, with `logs.ts` judged by its per-function counted allowlist (`n`, `inLoop`), every allowlist entry pinned for `inLoop`, and `outsideRunOnly` and guarded (`forbiddenInPerTick`) calls judged against the transitive per-tick closure. The owner chose H1 in R6 (§5.2). In the code phase, under its own approval, the `H1-saveBytes` exception is enabled for the real boundary function only, and its `n = 1`/`inLoop: false` limits are checked. The R5-1 limits (§2.6.2) are fixed or stay listed, and `guardedInClosure` must be 0.
    - It still meets every expectation in `_evidence-196/scan-fixtures/`, `_evidence-196/scan-fixtures-r4/` and `_evidence-196/scan-fixtures-r5/` (direct, transitive and counted guarded calls, H1 exception disabled/enabled/misused, a slice moved into a loop, an unpinned entry, cached-length loops, element reads in loops, `push.apply`, `for…in`, `Object.entries`, count and loop-position cases, transitive call):
      - the clean owned append passes;
      - the hidden slice and hidden loop fail;
      - each listed operation fails;
      - the negatives give no finding;
      - the boundary is allowed only in the listed function;
      - the marked misses stay misses, so the lexical limit stays documented.

## 7. Collision and scope checks (done before writing)

- `design/event-log-copy-performance.md` and `ai-studio/adr/0029*` did not exist on 74965bf. No remote branch (read via the GitHub API) carries an `ai-studio/adr/0029*` or `0030*` file or a design file named for the event log / #196. Only open PR: #167 (ADR-23 draft).
- #176 (Claude Duet) and #199 (reserves ADR 0030) were not touched; this document creates no file they own.
- No issue was edited (so no "Start Task" comment was posted on #196).
- `AGENTS.md`'s test count (~640) looks stale; not changed here (out of scope).

## 8. R2 closure of Reviewer round 1 findings, and limits

| Finding | What changed | Where |
|---|---|---|
| P1-1 H1 projection too narrow; state alias; harness needs | The H1 contract now has: a list of what `colonyHealth` reads, with line numbers; detached `StepProjection` and `BoundaryProjection` (clock, food, cloned events, relationship extrema, both log lengths, optional `saveBytes` computed inside `run()`); no state, log or record alias; no whole-log copy; rules for mutation, re-entrancy and throws; `onStep` → `onBoundary` order; `foodOutTick` and `wallMs` boundaries matched to `colonyHealth.ts:113-166` | §4 (H1 bullet), §4.1, §6 tests 9–10 |
| P1-2 F3 depended on the `concat` wrapper; init vs incremental; both logs; reproducibility | F3 is now four counters per log: F3-a init = L₀ per `run()` call, including continue after load; F3-b re-copy = 0 per step; F3-b′ append = new records; F3-c and F3-d (projection, serialize/snapshot) reported separately. There is an exact structural-limit sum. Three measures (identity/length m1, counting Proxy m2, structural rule and static scan m3) cover any copy method. The original baseline and attribution scripts are saved verbatim, and a runner and a new copy probe were added; all three were rerun and reproduce exactly. F1 and F2 are time sanity checks on the same runtime only. | §2.1, §2.3 note, §2.4, §2.5, §5, §5.1, §6 tests 6 and 11 |
| P2 first step with no events / no decision | B-run copies both logs before the first step without condition. Fixtures taken from real runs. Base behaviour measured: a step with no decision hands the caller's `decisionLog` on by reference. | §4 step 1, §2.5, §6 test 7 |
| P2 `run(x, 0)` identity | Kept, and measured at base (✓) | §4 step 1, §2.5, §6 test 8 |
| P2 event objects shared with the log | Measured at base (shared). H1 forbids passing them; a test asserts `!==` | §2.5, §4.1 rule 1, §6 test 9 |

**Proven by a real run (R2, Bun 1.5.0, foreground, one process at a time):**
- the §2.4 copy counts for 6 configs;
- the equality between those counts and §2.3 `concatResultElems` / `concatCalls`;
- the §2.5 checks;
- the reproduction of all three scripts (§2.1).

**From reading the code only:**
- the H1 needs table;
- that B-run with H1 keeps K-IMM, K-REP, K-SAVE and K-BEH;
- that the m3 scan list covers every copy path in `src` (R6: this R2 reading is **not** proven and is too broad; R3–R5 found more copy forms, and §2.6.1/§2.6.2 list forms the scan still misses). At base the only log copies are `logs.ts:45,59` (spread, used only by tests), `logs.ts:121-122` (concat) and `inspector.ts:127,133` (`slice(-limit)`).

**Not tested:**
- any B-run or H1 code (none exists);
- the m1 counter inside `run()`, m3 itself, and tests 7–11;
- Node/V8 and Vitest (not installed in this worktree);
- `checkColonyDeterminism`;
- the `measureSaveEachDay` path (R3: now measured at base, §2.8);
- the Proxy method under V8.

The Proxy check also relies on the engine following the spec's `HasProperty`/`Get` order for `concat` on a Proxy. Bun did here: reads and has-checks both equalled L₀.

### 8.1 R3 closure of Reviewer round 2 (N1–N5) and Jarvis's finding

(R5, R4-5) The line numbers in this table are those of the R3 revision (commit 5c266eb). Later revisions moved them; use the section names. They are kept as R3 history.

| Item | What changed | Where |
|---|---|---|
| N1 m3 must cover `records/logs.ts` with a per-function allowlist, detect a hidden discarded copy, and make F1/F2 a required guard; offer F1 R ≤ 2.42 as an option | `logs.ts` is scanned like every other file, against `copy-scan-allowlist-r3.json`, with one entry per function. Any unlisted operation fails. The hidden `slice` and the hidden index loop each fail m3 in their fixtures. The new m4 runtime detector sees the discarded `slice` (count equals §2.4), and m1 passes both hidden versions; measured in §2.7. F1/F2 is required in the gate (same runtime and machine, 3 rounds, day 1 excluded). R ≤ 2.42 is an owner option, not a pass. | §2.6, §2.7, §5 (lines 477–498), §5.1 m3/m4, structural budget and gate (526–570) |
| N2 no type claims; more copy forms; alias/indirect audit; fixtures that copy real `logs.ts` code | The scan states it has no type information and lists what it cannot see. Added `toSpliced`, `toSorted`, `toReversed`, `with`, `Object.assign`, `Array.prototype.slice.call` / `[].slice.call` / `Reflect.apply`, `for…of` and index-loop copies, alias, destructure, computed calls and argument passes. Seven fixture files under `_evidence-196/scan-fixtures/` hold verbatim `logs.ts` code, with positive, negative and boundary cases, and marked misses. 77/77 expectations met. | §2.6 (208–272), §5.1 m3 limit (532), §6 test 11 |
| N3 `reconstructTrace` | Classed F3-d, outside-run only. A call from a per-tick function fails m3 (fixture `run.positive.fixture.ts:16`). | §1 item 5 (line 25), §2.6 (247, 256), §5.1 F3-d row (510) |
| N4 rerunnable runner with new output paths | `reproduce-r3.sh` collects output in memory and writes the new file only after success, with `noclobber`. It refuses an existing name (exit 2, shown), and a failed run writes nothing (exit 1, shown). Old evidence files are untouched. Rerunning `checks` gives bytes identical to `checks-74965bf.json`. | §2.1 (59–78), `run-log-r3.txt` |
| N5 day-1 `wallMs` holds L₀ | Init cost is a separate `initMs`, not subtracted from day 1, and F1 excludes day 1. The init `slice` is measured at base: eventLog 2.1–6.8 ms and decisionLog ≤ 0.03 ms at final L. | §2.8 (324), §4.1 rule 6 (433–435), §5 (489) |
| Jarvis: test 10 used extrema that the §2.2 script never wrote, and `measureSaveEachDay` was never on | Supplementary base run on 74965bf, 6 configs, same seeds and days. It records every `DayHealth` field, including the relationship extrema and both log counts. `saveBytes` comes from a separate opt-in run with `wallMsComparable: false`. `compare-r3.json` shows all counts equal to all 3 §2.2 rounds (`allOk: true`). The raw jsonl, the exact commands and the SHA-256 are kept. | §2.8 (296–327), §6 test 10 (596–600) |

**Proven by a real run (R3, Bun 1.5.0, foreground, one process at a time, 26 Dec 01:27–01:33 ICT, `run-log-r3.txt`):**
- the m3 scan of `prototype/src`: 30 files, 41 findings, 0 FAIL;
- the m3 scan of the fixtures: 77/77 expectations met (after the 2 scanner fixes in §2.6);
- the hidden-copy probe of §2.7: m1, m4 and the F1 ratio for the clean, hidden-slice and hidden-loop appends;
- the supplementary and `saveBytes` baselines, and `compare-r3.json`;
- the runner's refusal (exit 2) and its failed-run behaviour (exit 1, no file).

**From reading the code only:**
- that the allowlist entries match the intent of each `logs.ts` function;
- that `reconstructTrace` has no non-test caller;
- that the H1 contract and B-run keep K-IMM, K-REP, K-SAVE and K-BEH.

**Not tested:**
- any B-run, H1 or `appendTickRecordsOwned` code in `src` (none exists; the owned append lives only in a fixture);
- m4 inside a real `run()`, and m1 inside `run()`;
- Node/V8, Vitest, `tsc`, and `checkColonyDeterminism`.

**Limits:**
- m3 is lexical: no types, no cross-file flow. The marked misses in the fixtures stay misses.
- m4 does not see index loops, and it counts `Array.from` twice.
- The probe times only the append step, with a timer of a few ms per day.
- Laptop timing noise; F1 numbers apply only on the same machine and runtime.

### 8.2 R4 closure of Reviewer round 3 (R3-1 – R3-7)

(R5) The line numbers in this table are those of the R4 revision (commit f23aace). R5 moved them; the R5 numbers are in §8.3.

| Item | What changed | Where |
|---|---|---|
| R3-1 m3 missed cached-length loops, `push.apply`, `for…in`, `Object.entries`; "any written form" overclaimed | New R4 scanner: cached-length loop names, element reads inside loops, `for…in`, `Object.entries`/`keys`/`getOwnPropertyNames`/`fromEntries`, `Reflect.ownKeys`, `x.name.call/apply/bind` on any receiver. Positive, negative and boundary fixtures in the logs context and in another file (49/49 met); R3 fixtures still 77/77. Known misses listed and kept as marked misses. The §5.1 wording now says m3 catches the forms it recognises, not every written form. | §2.6.1 (282–325, limits 318–325), §5.1 m3 (612–621), structural budget table (640–641) |
| R3-2 append-only timing was presented as F1 | §2.7 R values are now labelled append-only. New day-level probe, 3 rounds, same machine and Bun, day 1 excluded: estimated whole-day R for clean 1.15–1.95, hidden loop 2.70–3.86, hidden slice 2.04–3.10 (under 2.42 in 2 of 3 rounds). The 2.42 option is unchanged and not chosen. | §2.7 (335, 346–348), §2.7.1 (350–376), §5 F1 option (574–579) |
| R3-3 per-tick check was direct calls only | Name-based call graph, closure from the five per-tick roots (175 functions at base); a transitive call fails with its path (fixture). Calls through a function value or a renamed import are stated as limits. | §2.6 (241), §2.6.1 (297, 323) |
| R3-4 "m4 equals §2.4 exactly" | Now "days 2–14 only". Day 1: m4 3,925,076 vs §2.4 3,100,575, because the fixture `slice` runs on every step and the base `concat` skips the 305 steps with no event (`logs.ts:107-109`). | §2.7 readings (345) |
| R3-5 allowlist checked the key, not the count | Each entry has `n` (sites allowed, source order) and, in `logs.ts`, `inLoop`. Over-count and loop-position FAIL (fixtures `logs.r4-count-extra`, `logs.r4-count-inloop`, `inspector.r4-count`). | §2.6 (244), §2.6.1 (295), `copy-scan-allowlist-r4.json` |
| R3-6 runner wrote trailing spaces | `reproduce-r4.sh` logs `${*:+ $*}`; same fix at `reproduce-r3.sh:24`. New log `run-log-r4.txt` has no line ending in a space. | §2.1 (79–86), §8.2 exception below |
| R3-7 header said revision R2 | Header now says R4; an R4 revision line was added. | header lines 3 and 6 |

**Recorded exception (R3-6).** `_evidence-196/run-log-r3.txt` lines 1, 3, 5, 7, 16 and 24 end with one space (the R3 runner logged an empty `$*` after a space). The file is raw R3 evidence and is **not edited**; its SHA-256 stays `7f8560ed1c252837a75ffddfb063844d407da1d686f12567020910dc24caf0b1`. Those lines were committed in R3, so they are not new findings of `git diff --check 5c266eb..HEAD`.

**Proven by a real run (R4, Bun 1.5.0, foreground, one command per process, 26 Dec 03:06:46–03:07:48 ICT, `run-log-r4.txt`):**
- R4 scan of `prototype/src`: 30 files, 46 findings, 0 FAIL, per-tick closure 175 functions;
- R4 scanner on `scan-fixtures/`: 77/77 met; on `scan-fixtures-r4/`: 49/49 met;
- the day-level probe, 3 rounds of 3 × 14 seed 1 (§2.7.1).

**From reading the code only:**
- that the five new F3-d entries (`serialization.ts:751`, `replay.ts:109-110,120-121`) are read-only and outside `run`;
- that no transitive per-tick path reaches `reconstructTrace` at base beyond what the scan reports (the scan reports none).

**Not tested:**
- any B-run, H1 or `appendTickRecordsOwned` code in `src` (none exists);
- the whole-day F1 on a real B-run (only the §2.7.1 estimate);
- other configs and seeds for the day-level probe (only 3 × 14 seed 1);
- Node/V8, Vitest, `tsc`, `checkColonyDeterminism`;
- `reproduce-r3.sh` after its one-line fix (not run again, by design, so that `run-log-r3.txt` stays unchanged).

**Limits:**
- m3 is a lexical heuristic; the R4 misses in §2.6.1 stay misses.
- The call graph is by name, inside the scanned files only.
- `dayEst` is a subtraction estimate; GC from the base copy may remain in it.

### 8.3 R5 closure of Reviewer round 4 (R4-1 – R4-5)

Line numbers below are those of this R5 revision.

| Item | What changed | Where |
|---|---|---|
| R4-1 (P2) a per-tick call of an F3-d, replay or inspector function was not a FAIL; define the H1 boundary exception | New guard list `forbiddenInPerTick` (21 names with `reconstructTrace`). Any call from the per-tick closure FAILs with its path; every site counts; calls outside the closure are reported F3-d. `H1-saveBytes` exception defined (one edge, `n = 1`, `inLoop: false`) with `enabled: false`; not chosen. Fixtures: direct, transitive (with a marked value-passing miss), call-counting, H1 disabled, H1 mechanism, H1 misuse. | §2.6.2 lines 339–400 (guard 346–356, H1 357–367); §5.1 m3 line 694, F3-d row 673; §6 test 11 lines 766–768; `copy-scan-allowlist-r5.json`; `scan-fixtures-r5/run.r5-guard-*.fixture.ts`, `run.r5-h1-*.fixture.ts` |
| R4-2 (P3) limits list incomplete | `.at(i)` in a loop with a non-length bound, `?.[i]` in a loop, `JSON.stringify(eventLog)` in the logs context, brace-less `do`, plus destructured prototype method, iterable constructor, `getOwnPropertyDescriptors`, parenthesised method reference, rest destructure and object-property alias. Each is a marked miss (or a shown catch in another file). Stated as not complete. | §2.6.1 limits lines 326–336; §5.1 limit line 700; `scan-fixtures-r5/logs.r5-misses.fixture.ts`, `run.r5-misses.fixture.ts` |
| R4-3 (P3) `inLoop` not pinned for otherFiles | Every `otherFiles` entry in the R5 allowlist pins `inLoop` to its 74965bf position. An entry without `inLoop` FAILs (`unpinned`); src has none. Fixture moving `slice(-limit)` into a loop FAILs `loop-position`. | §2.6.2 lines 368–371; `copy-scan-allowlist-r5.json`; `scan-fixtures-r5/inspector.r5-inloop.fixture.ts:13`, `inspector.r5-unpinned.fixture.ts:10` |
| R4-4 (P3) table showed 2.42 for 2.416 | Hidden-slice `dayEst` cell now 2.416 / 3.095 / 2.043, with a note why. | §2.7.1 lines 439, 442 |
| R4-5 (P3) F1 wording overclaimed | §5 and §5.1 m4 now say: m3 catches the recognised forms; timing may see the hidden loop (`dayEst` estimate, not a B-run, one config/seed, lowest 2.70, above 2.42 in 3/3 rounds); not shown in general. §8.1/§8.2 line numbers marked as R3/R4-era. | §5 lines 649–652; §5.1 m4 line 706; §8.1 line 816; §8.2 line 852 |

**Proven by a real run (R5, Bun 1.5.0, PowerShell, foreground, one command per process, 26 Dec 03:52:37–03:52:45 ICT, `run-log-r5.txt`):**
- R5 scanner on `scan-fixtures-r5/`: 10 files, 47/47 expectations met;
- R5 scanner on `scan-fixtures/`: 77/77 met; on `scan-fixtures-r4/`: 49/49 met (no regression);
- R5 scan of `prototype/src` (identical to 74965bf): 30 files, 80 findings, 0 FAIL, closure 175, no guarded name in the closure, no unpinned entry, `H1-saveBytes` disabled with 0 sites.

**From reading only:**
- the `dayEst` values in §2.7.1 (R4 jsonl, not rerun);
- that each guarded name is an F3-d, replay or inspector function, or a public copy helper, at 74965bf.

**Not tested:**
- any B-run, H1 or boundary-function code (none exists; the H1 exception is shown only by `fixtureOnly` entries);
- the day-level probe or any timing (not rerun in R5);
- `reproduce-r3.sh` / `reproduce-r4.sh` (R5 used no bash);
- Node/V8, Vitest, `tsc`, `checkColonyDeterminism`.

**Limits:**
- m3 stays a lexical heuristic; the R5 list of misses is not complete.
- The guard uses the name-based graph: a function passed as a value, a renamed import or a function variable is not followed.
- The H1 exception cannot check "once per day boundary"; that stays with code review and F3-d.
- (R6) The guard misses `name<T>(` and `name?.(` calls, the result does not FAIL on `guardedInClosure > 0` by itself, and `jsonValueEqual` is not guarded (§2.6.2, §8.4).

### 8.4 R6: owner decision and Reviewer round 5 P3 (R5-1, R5-2)

R6 changes text only, in this file. The line numbers in §8.3 are those of the R5 revision (commit c7fda5b); R6 moved them.

| Item | What changed | Where |
|---|---|---|
| Owner decision 26 Dec 04:15 ICT | Recorded in the owner's words, with what it means: B-run + H1 + F3 structural gate chosen; F1 R ≤ 2.42 a sanity guard only (every config/seed/round, day 1 excluded, same runtime and machine); K-IMM/K-REP/K-SAVE/K-BEH and m1–m4 required; implementation needs separate approval, #196 before #199. "Proposal" wording updated where it states current status; R2–R5 revision lines kept as history. No ADR need found; none created or accepted. | header; §4 B-run, H1 and decision line; §5 F1 text; new §5.2; §5.1 F3-d row and gate; §6 tests 6 and 11 |
| R5-1 (P3, non-blocking) | Recorded as a limit: guard pattern misses `name<T>(` and `name?.(`; the result does not count `guardedInClosure > 0` as FAIL on its own. Scanner not changed, no fixture rerun. | §2.6.2 limits; §6 test 11 |
| R5-2 (P3, non-blocking) | `jsonValueEqual` added to the list of unguarded helpers, with its effect. | §2.6.2 guarded-name note |
| Wording that claimed more than the evidence | The R2 reading "covers every copy path" is marked as not proven; test 7 "proves" became "checks, for these two fixtures"; the `dayEst` limit says B-run is chosen but not built. | §8 R2 reading list; §6 test 7; §2.7.1 limits |

**Proven by a real run (R6):** nothing. No scanner, fixture, probe or test was run.

**From reading only (R6):** `copy-scan-r5.script.ts:275`, `:307` and `:400`, and `jsonValueEqual` at `core/serialization.ts:726` on 74965bf, to confirm the R5-1/R5-2 findings.

**Not tested:** everything listed in §8.3, plus any B-run, H1 or gate run after the owner's decision.

### 8.5 Implementation (D-196-IMPLEMENT-A): owner ruling A and limits

- **Ruling A (owner, 26 Dec 2026 16:53 ICT).** The first implementation attempt stopped on a conflict between §4.1 rule 6 (time the init copy; day 1 starts before `run()`) and the existing test `colonyHealth.test.ts` (fake clock, fresh colony, day-1 `wallMs` = 5; timing the empty copy made it 15). The owner chose option A, now written into §4.1 rule 6: no init clock call when both logs are empty (`initMs = 0`), the copy is still made, `run(x, 0)` keeps identity; non-empty logs are timed and reported separately. No other design rule changed.
- **Evidence** is in `_evidence-196-impl/` (runner `reproduce-impl.sh`, log `run-log-impl.txt`); `_evidence-196/` is read only and unchanged.
- **Limits.**
  - The run-owned arrays are new arrays, but the records in them are the same immutable record objects as in `initial`'s logs (a shallow `slice`, as the base `concat` did). "No alias" means no shared array, not deep-copied records.
  - `initMs` is wall time of one `slice` per log; it depends on the machine and is reported, not gated.
  - m3 is still a lexical heuristic. The implementation scanner (`copy-scan-impl.script.ts`) closes R5-1 (`name<T>(`, `name?.(`) and R5-2 (`jsonValueEqual` guarded) and adds function expressions and one-parameter arrows as call-graph nodes; a function passed as a value is still not followed (kept as a marked miss).
  - m4 is armed only between observer calls (tickOwned and the m1 bookkeeping of every step after the first observer call). It does not cover the init copy (F3-a, counted by m1/m2) or the H1 boundary serialize (F3-d, measured separately with `measureSaveBytes`), and it does not see a hand-written index loop (calibration shows 0). *Corrected in §8.6: the exact armed windows start at the end of `onRunStart`, so the first step is covered.*
  - Tooling: tests ran with Bun's test runner (`bun test`), not Vitest; `tsc` and Vitest are not installed in this worktree and were not installed.

### 8.6 Implementation fix round (D-196-IMPL-R2, after Jarvis's review of 1edfac9)

- **`ownedArrayChanges` (P2-2).** It now counts an identity change of either log array after a step, whatever its length (`countStepCopies` in `simulation/runStepCopies.ts`), so an empty array replaced by another empty array is a change with 0 copied records. The copy counts keep the identity/length rule. The F3 gate (§5.1: the same array object on every step) therefore also holds for empty logs.
- **m4 exact coverage (P2-3).** Copy built-ins are counted only while armed. Armed windows: from the return of `onRunStart` to the call of the first `onStep`, and from the return of each `onStep`/`onBoundary` to the call of the next `onStep`/`onBoundary`/`onRunEnd`. So m4 covers, for **every** step including the first: `tickOwned`, the m1 bookkeeping, `events.push`, the `onStep` event clone (F3-c) and, at a boundary, `relationshipExtrema`. It does **not** cover: the init copy (made before `onRunStart`; counted by m1/m2), the time inside observer callbacks, or the H1 boundary serialize (`measureSaveBytes` is off in m4; F3-d is measured by the savebytes runs). Only arrays of at least 1000 elements are counted. m4 does **not** see a hand-written index loop (calibration: `indexLoop` = 0); that gap is covered only by m1/m2 and the m3 reading.
- **m2/m4 on all 6 configs (P2-3).** The fix-round evidence runs m2 and m4 for {8, 3} colonists × seeds 1–3 (m4 with 10 and 14 days); m4 also checks the run() save against the baseline SHA-256. F1 is compared with 2.42 from the raw value (no rounding first). Evidence: `_evidence-196-impl/` files ending in `-rev2` (runner `reproduce-rev2.sh`, log `run-log-rev2.txt`); the earlier files are kept unchanged.
- **Tests (P2-1, P3-b).** `runOwned.test.ts` imports `node:crypto` and `node:fs` with the repo's `@ts-expect-error` pattern (no `@types/node`); this was checked by reading against `memory.test.ts`/`tick.test.ts`, not by `tsc`. A unit test now resumes 8 colonists × 10 days, seed 1, at day 3 and day 7 against the baseline save.
