# D-199-IMPLEMENT and D-199-IMPLEMENT-R2 — run log

`<wt>` is the worktree root. Times are local (+0700). Each measurement or test run has its own `.log` with the command,
start, end and exit code. Raw files were not edited after they were written.

## Commits

| # | SHA | Parent | Content |
|---|---|---|---|
| base | `99182dd62227c23f58589fad643001855f802c78` | — | accepted design (PR #205) |
| 1 | `3c94a9cc67c3e32b2caf28f8b20722e0920aaf88` | `99182dd` | base measurements, before any code change (2026-12-27 08:44) |
| 2 | `fcb926b4a23455257a8f8eeaa72fecec9f5623fc` | `3c94a9cc` | code, tests, `decision-loop.md` amendment, evidence (2026-12-28 10:31) |
| 3 | `6130a2529844a7cf03436cabffa9f502572d0337` | `fcb926b4` | evidence and documents only (2026-12-28 12:10) |
| 4 | the commit that contains this version of the file | `6130a252` | document corrections only |

## Order of work

1. **Base measurement** on `99182dd`. The v1 script (`measure.script.ts`, `base-c*`) read a field that does not exist, so
   the hold bound was not evaluated; it is superseded by `measure-v2.script.ts` (`base-v2-*`). See `superseded-v1.md`.
2. Commit 1.
3. Code change, then tests: `stop-170`, `stop-c2-targeted`, `stop-full-suite` (each exit 1; 2026-12-27 08:48; full suite
   886 pass / 3 fail before any re-pin). Round 1 stopped and reported.
4. **R2** (approved 2026-12-27 23:22): cause proof with the hold turned off (`rc-*`), searches and re-pins (`pin-*`),
   then `post-*` runs. Details: `r2-cause-and-pins.md`.
5. Commit 2 stopped on four lines with trailing white space in raw test output; the owner allowed exactly these lines
   (2026-12-28 10:25). Then `pre-commit2-cooloff` and commit 2.
6. Measurement matrix on `fcb926b` (`new-*`, `rep-*`, `det-*`), tests (`new-test-*`), validator (`new-validator`),
   classifier fixtures, comparison (`compare.script.ts` → `compare-199.json`). The classifier fixture output differed
   from the earlier one only in line endings.
7. Optional extra probe `new-170-values` (below); the work stopped and was reported.
8. After the owner's approval (2026-12-28 11:48): observer per colonist (16 runs, `obs-*`, summary
   `observer-per-colonist.json`, all checks true), documents, validator (`doc-validator`), private-data scan, manifest, commit 3.
9. Commit 4, after the owner's approval (2026-12-28 15:56), document corrections only: this run log; design §15.3 base
   adoptions for 3 colonists, 356–471 → 356–498 (an error made when copying into the document; the raw data is
   unchanged); the design Author line; and the manifest row for this file.

## Failed runs (non-zero exit)

| Log | Reason |
|---|---|
| `stop-170`, `stop-c2-targeted`, `stop-full-suite` | old seed-pinned values after the code change (step 3) |
| `pin-runowned-tests` | run while the constants edit had been refused by the edit tool, so it held the old values; `pin-runowned-tests-2` is the run after the edit |
| `new-170-values` | optional probe, wrong import (below) |

All other logs in this folder record exit 0.

## Deviations and exceptions

- **#170 search moved to the background.** The 50-seed search passed the 600 s tool limit and the tool moved it to the
  background (not requested). All three parts finished with exit 0. The tool keeps its own output file for such a move
  outside the worktree. The owner allowed this as an exception. A later, separate move is the next item.
- **Manifest hash check moved to the background (while preparing commit 3).** The first run of the manifest hash check
  passed 120 s and the tool moved it to the background (not intended); it created a result file in TEMP, outside the
  worktree. The job was stopped and its result was not used. The check was run again in the foreground and passed
  197/197. The TEMP file is kept, not deleted. No measurement result came from this command. The owner accepted this
  one occurrence as an exception (2026-12-28 15:56); it does not cover any later one.
- **Commit 3 message passed through a heredoc.** It therefore cannot be proven that the shell created no temporary file.
- **Trailing white space, four lines, owner exception (2026-12-28 10:25):** `pin-runowned-tests.txt:6`,
  `stop-c2-targeted.txt:19`, `stop-full-suite.txt:39` and `:52`. No exception applies to any later file.
- **Observer runs:** for some configurations the base run and the new run were started one after the other in one tool
  call (foreground, one configuration per call, each with `timeout 540`).

## The `new-170-values` event

- An extra command, not required by the work order and **not evidence for any gate**, meant to print numeric values of the
  #170 scene.
- Exit 1 at 2026-12-28 10:48:11: it imported `createInitialState` from the wrong module.
- Its error message contained a path on the local machine, because this run was not passed through `redact.sh`.
- The output file `new-170-values.jsonl` (1001 bytes, SHA-256
  `fda7fb25ee91ca1c888a706bdd5bb36684ec729933a7404319e6dacca7993b8f`) was **moved on the owner's approval
  (2026-12-28 11:48)**. It was not deleted: it is kept on the local machine outside Git, and it is **excluded from the
  repository and from the manifest**.
- `new-170-values.log` is kept unchanged (SHA-256 `b040531632ae7d92af73f5ed11e40719b602fc3914069925605825c7c217432c`).
- The numeric total for #170 requirement 1 is therefore not recorded; the requirement is checked by the tests.

## Not run

tsc, Vitest, CI, 28-day runs. No install, no push, no pull request, no merge. M8 stays **BLOCKED**.
