# D-199-IMPLEMENT-R3 — run log

`<wt>` is the worktree root. Date 2026-12-28, times local (+0700). Each run made through `run.sh` has its own `.log` with
the command, start, end and exit code. Raw outputs were not edited after they were written.

## Scope

F3 re-measured as design §6 defines it (at Phase 4), two P3 wording fixes in the design, one local commit (commit 5,
parent `dfc92fd9f32814bb49c6462e9ba5f363f1fa35b4`). No source file, earlier raw evidence or earlier run log was changed.

Start check: HEAD `dfc92fd9f32814bb49c6462e9ba5f363f1fa35b4`, branch `impl/199-critical-need-resume`, worktree clean,
no `f3-*` file and no `run-log-r3.md` present.

## Method

- `f3-phase4.preload.ts` wraps `generateCandidates`, `outranksActionably`, `suspensionResolves`, `serialize` and `tick`
  with `mock.module`. Each wrapper calls the real function with the same arguments and returns its value.
- `measure-v2.script.ts` is unchanged. It runs with `--preload`.
- `f3-phase4-compare.script.ts` reads the outputs and `new-c*-s*.jsonl`, checks the gates and writes nothing;
  its output is `f3-phase4-summary.json`.

## Measurement runs (`run.sh`, foreground, one per tool call)

Command pattern, from `<wt>/prototype`:
`bash ../_evidence-199-impl/run.sh <name> jsonl bash ../_evidence-199-impl/redact.sh timeout 300 bun --preload ../_evidence-199-impl/f3-phase4.preload.ts ../_evidence-199-impl/measure-v2.script.ts c2 <colonists> 14 <seed> f3-phase4`

| name | ended | exit | result |
|---|---|---|---|
| `f3-phase4-c3-s1` | 18:18:08 | 0 | **failed, kept, not used** (below) |
| `f3-phase4-c3-s1-a2` | 18:18:41 | 0 | pass |
| `f3-phase4-c3-s2` | 18:21:05 | 0 | pass |
| `f3-phase4-c3-s3` | 18:21:20 | 0 | pass |
| `f3-phase4-c3-s17` | 18:21:39 | 0 | pass |
| `f3-phase4-c8-s1` | 18:24:08 | 0 | pass |
| `f3-phase4-c8-s2` | 18:26:32 | 0 | pass |
| `f3-phase4-c8-s3` | 18:27:49 | 0 | pass |
| `f3-phase4-c8-s17` | 18:29:01 | 0 | pass |
| `f3-phase4-summary` (compare script, all 8) | 18:29:07 | 0 | pass |

The eight used runs come from the same wrapper version. After each of them the compare script was also run for that one
config, printed to the screen only (no log file).

## Failed attempt

`f3-phase4-c3-s1`: the record has `crashed: "f3-phase4: two Phase 4 decisions for colonist-1 @1441 @tick 1440"`, so the
metrics stop at tick 1440 and differ from the baseline. The process exit code was still 0 because `measure-v2` catches
the error. Cause: Bun also redirected the call to `outranksActionably` inside the real `suspensionResolves`
(`decide.ts:151`) to the wrapper, which counted it as a trigger-2 interruption. Fix: a flag makes the wrapper pass that
internal call through without recording it. The wrapper's own assertion stopped the run; no source file was involved.
The preload file was edited in place, so the first wrapper version is not kept as a file.

## Results

- 8/8: every `measure-v2` field except `label` and `wallMs` equals `new-c*-s*.jsonl`; final-save SHA-256 equal in full.
- Save byte length: the earlier evidence did not record it, so equality of bytes rests on SHA-256. The new lengths are in
  `f3-phase4-summary.json`, key `metrics`.
- F3: 476 wide intervals (180 hunger, 296 rest) reproduced; 476 §6 intervals, none longer than its bound, 0 `other`,
  0 open, 0 trigger 2.

## Limits

- On ticks where a candidate outranks the suspended goal (`O` true) the real `suspensionResolves` returns false whatever
  `H` is, so `H` there rests on the wrapper's copy of the condition. Where `O` is false the copy was checked against the
  real return value on every call.
- Natural runs only, one machine. They do not show behaviour for other seeds, colony sizes or durations.
- tsc, Vitest, CI and 28-day runs were not run. Nothing was installed, pushed or merged.

## Deviations

- Short inline checks were run with `bun -e` (twice) and `node -e` (to read outputs, and to verify the manifest against
  Git), and ordinary shell read commands were used (`sed`, `ls`, `cat`, `grep`, `date`). The work order named `bun` with
  the listed scripts. The inline checks wrote no file in the worktree. The per-need totals in design §15.2 are sums over
  the `table` rows of `f3-phase4-summary.json`, added up by one of these checks.
- No heredoc, here-string, process substitution or background command was used in this work order. No TEMP file was
  created on purpose. This does not prove that no tool created a temporary file.

## Carried over from R2

The owner accepted an exception for the **commit 3 message only**, which was passed through a heredoc: it cannot be
confirmed whether a temporary file was created in TEMP. The exception is not proof that no file was created, gives no
approval to delete anything in TEMP, and does not apply to any later commit.

## Status

Gate C2 M8 stays **BLOCKED**. Q4 (work time) awaits the owner. No Reviewer or owner acceptance of these results is
recorded.
