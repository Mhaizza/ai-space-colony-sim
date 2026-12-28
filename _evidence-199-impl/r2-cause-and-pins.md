# D-199-IMPLEMENT-R2: cause proof and re-pins

## 1. Cause (before any pin was changed)

- Hold turned off (`rc-holdoff.preload.ts`, `prototype/src` not edited): `runOwned.test.ts`, `coolOff.tick.test.ts` and `main.test.ts`
  give 81 pass, 0 fail, including SHA `3410ff3e…4fd4c3` / 23180860 bytes and the old (g), (j), #170 values (`rc-holdoff-tests.txt`).
- Lockstep hold-on vs hold-off (`rc-diverge.script.ts`, `rc-diverge-*.jsonl`): in all four cases the previous state is byte-equal,
  and each colonist that differs meets every ADR-30 hold condition computed from that state (active `criticalNeed:hunger`,
  execution in progress with the same key, suspended `shiftAssignment:work`, need below the satisfaction point 0.85).

| Case | First different tick | Colonists | How the old assertion changes |
|---|---|---|---|
| coolOff (g) seed 5 | 1747 | c1, c2 | 0 positive interactions after the difference, so the pair ends at the cap (-40), not above it (old rule: -34.1) |
| coolOff (j) seed 11 | 1747 | c1, c2 | 295 positive interactions instead of 540; no relational memory within 3000 ticks (old rule: tick 2775) |
| runOwned 8 x 10, seed 1 | 1711 | colonist-5 | the state differs from tick 1711, so save bytes, SHA and log counts differ |
| #170 seed 26 | 1747 | c1, c2, c3 | c1 toward c3 ends at -1 with no positive interaction, so the memory at tick 5709 does not form |

Other fields that differ on the first tick are results of the same choice:
- eating vs working changes needs, world food, executions and (in j, runOwned, #170) the pair affinity credited that tick;
- runOwned only: `deprivationBaselines` differs because the meal raises hunger above its baseline, and `tick.ts` moves the baseline
  up to the level whenever that happens. The working colonist's hunger falls, so its baseline does not move.

## 2. coolOff.tick.test.ts

- (g) and (i): seed 5 -> **1**. Seeds passing all: 1, 3, 4, 13, 14, 15, 16, 17, 22, 23, 25, 28, 30, 34, 38, 43, 46, 49, 50.
- (j positive): seed 11 -> **10**, formation tick 2775 -> **2840**. Seeds passing all: 10, 14, 16, 17, 30, 34, 43, 46, 50.
- All 50 seeds and the failing check of each: `pin-cooloff-g.jsonl`, `pin-cooloff-j.jsonl`.
- M4c, separate from the re-pin: seeds 1-50 on the (g) fixture, 3001 to 3197 cool-off-only ticks per seed, **0 relational memories**
  on those ticks in every seed (seed 5 included), maximum drift 0. `otherMemoryEventsOnCoolOffTicks` in the raw file counts
  non-relational memory events (from needs or stress) that fell on the same ticks; the test and this count concern relational ones.

## 3. runOwned.test.ts (P3-b)

| Value | Old | New (two separate processes, equal) |
|---|---|---|
| SHA-256 | `3410ff3ebe9539c3a9222d5dc0187e351e856d097ae55b868f482a7c984fd4c3` | `54c126c27789f740e24c123318c1b795c466c835334c6a3fc40924c1cd143dc1` |
| Bytes | 23180860 | 20111029 |
| Loaded counts, day 3 | [53490, 580] | [49285, 319] |
| Loaded counts, day 7 | [133066, 1260] | [124598, 621] |

Resume at day 3 and 7 is byte-equal to the straight run and the loaded state is unchanged (`pin-runowned-p1.jsonl`, `-p2.jsonl`).

## 4. #170 (main.test.ts)

- Seed 26 was checked first. The old scene is gone, but **seed 26 has another scene that meets all four requirements**
  (c1 about c2, formed 9826, decision 10071), so the premise "no other scene in seed 26" did not hold. It is used, following
  the order "seed 26 first, then 1-50".
- Search of all seeds 1-50 (`pin-170-s*.jsonl`, each formation with its reason): qualifying seeds are 16, 19, **26**, 34, 37, 48.
  If "first seed of 1-50" is meant instead, the scene would be seed 16 (c2 about c1, formed 10065, decision 11040).
- Changed identifiers: other party c3 -> c2, formation 5709 -> 9826, decision 6720 -> 10071, keys
  `conversation:c3` / `conversation:c2` -> `conversation:c2` / `comfort:c3`, the faded-memory colonist c2 -> c3, and descriptions.
  No assertion removed or loosened. Seed and owner unchanged.

## Run notes

- The 50-seed #170 search passed the 600 s tool limit and was moved to the background by the tool (not requested); it
  finished with exit 0 in all three parts. The tool keeps its own output file for such a move outside the worktree.
- After the pins: edited tests 114/0, C2 targeted 56/0, #170 5/0, full `bun test` 894 pass / 1 skip / 0 fail, validator valid.
- `pin-runowned-tests` (exit 1) ran while the constants edit had been refused by the edit tool, so it still held the old
  values; `pin-runowned-tests-2` is the run after the edit.
