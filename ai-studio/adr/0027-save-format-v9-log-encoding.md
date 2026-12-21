# ADR-27 - Save Format v9: Log Encoding (decisions stored once, compact stress contributions)

**Status:** Accepted (ChatGPT review round 4 Approved at `7d884e4`; Human acceptance 2026-12-21, issue #186, PR #190)
**Date:** 2026-12-20 (revision 4: ChatGPT review round 3 on PR #190 at `eaa76bb`, one P2; see Revision History)
**Phase:** Phase 3 - Stage 3 save-size gate
**Deciders:** Project owner, Technical Architect
**Tracks:** GitHub issue #186 (measured during #180 / PR #185), design PR #190
**Amends:** **ADR-25 (Accepted) - D3 and D4 only**, for the persisted form of `stressEvaluated` contributions and the version number. ADR-25 D1, D2, D2a, D5 and its Required Invariants 15, 18, 19 continue to govern unchanged; Invariant 16 continues to govern in memory and is re-expressed for the persisted form by D2 below.
**Governed by:** ADR-20 D8 (reject-only loading, no migration framework), ADR-22 (Accepted - save/load round-trips bit-identically, load repairs nothing, replay compares generically), ADR-24 D3/D4 (precedent: one ADR enumerates every persisted site a version bump changes), ADR-25 (Accepted - the seven-member `StressChannelId` and the v8 sites this ADR re-encodes), `design/engineering-specification.md` v0.4.0 §7 / EQ-6, `ai-studio/workflows/kanban-update-protocol.md` (Save format and Serialization triggers)

**This ADR does not contain:** any change to `SimulationState`, `ColonistRuntime`, `records/logs.ts`, `TickEvent`, `DecisionOutcome`, `StressChannelId`, the tick phases, the PRNG, replay or the inspector. It decides only how two already-accepted in-memory surfaces are written to and read from the save document. Every in-memory value after a load is identical to the value before the save.

**Numbering:** 0026 is left for the cool-off ADR that `design/confrontation-runaway-fix.md` (#176, PR #178) already names "ADR-26" in several places. If that design drops the cool-off before this ADR is accepted, this ADR takes 0026 instead and the references here are renumbered.

## Context

Measured on `main` 917b0e0 (#186; scripts in the project files `save-size/spike/`), 7 in-game days:

| | 3 colonists | 8 colonists |
|---|---|---|
| Save (v8) | 16.2-16.3 MB | 101.7-103.7 MB |
| `stressEvaluated` events | 11.2 MB | 33.8-33.9 MB, of which 19.3 MB are zero-delta channel entries |
| `decision` events in `eventLog` | 0.9-1.0 MB | 24.5-25.5 MB |
| `decisionLog` | 0.9-1.0 MB | 24.2-25.2 MB |

Two facts drive this ADR:

1. **Every decision is persisted twice.** `appendTickRecords` (`records/logs.ts`) writes each `decision` TickEvent to `eventLog` and a `DecisionRecord` with the same `seq`, `tick` and the same `outcome` object to `decisionLog`. In memory that costs nothing (one object, two references); in the save it is written twice. Checked: 11,318/11,318 and 11,416/11,416 records byte-identical.
2. **`stressEvaluated` always carries all seven channels in the fixed `StressChannelId` order**, as `{"id": …, "rawDelta": …}` objects (checked: 0 of 97,516 events differ). Most of the bytes are channel names and zeros.

At 8 colonists the save grows ~25 MB per day after day 4, and `serialize()` throws `RangeError: Invalid string length` from day ~24 (V8's string limit is 536,870,888 characters). A smaller encoding moves that ceiling (estimated day ~40); it does not remove it.

## Decision

### D1 - `decisionLog` is not persisted; load rebuilds it from `eventLog`

- `serialize()` writes no `decisionLog` key.
- **Serialize precondition (consistency):** before it returns anything, `serialize()` checks that `state.decisionLog` is exactly the list D1 would rebuild: the same number of records as `eventLog` has `decision` events, and for each position `i`, the same `seq`, the same `tick`, and an `outcome` that is the same object or equal to it as a JSON value. Any difference (a record missing or extra on either side, a changed `seq` or `tick`, a changed outcome) is a programming error: `serialize()` throws and returns no string. It never picks one log over the other. `appendTickRecords` always produces consistent logs, but `serialize()` accepts any `SimulationState`, so this is checked, not assumed.
- `deserialize()` builds `decisionLog` as one `{ seq, tick, outcome }` per `eventLog` record whose `event.kind === "decision"`, in `eventLog` order, using that record's own `seq`, `tick` and `event.outcome`. This is exactly what `appendTickRecords` produces at run time, so the rebuilt log equals the live one.
- The rebuilt log then passes the existing `decisionLog` validation (strictly increasing `seq`, non-decreasing `tick`, full `DecisionOutcome` validation) before `validateSimulationState`.
- `SimulationState.decisionLog`, `reconstructTrace`, `compareTraces`, `verifyReplay` and the inspector's recent-decisions view are unchanged.

Every persisted site ADR-24 D3 listed under `decisionLog[].outcome` (for example `Goal.relatedSocialTaskId`) is from v9 persisted, and validated, only through `eventLog[].event.outcome` of `decision` events. The rules themselves do not change.

### D2 - `stressEvaluated` contributions are persisted as seven numbers

- Persisted form: `{ "kind": "stressEvaluated", "d": [n0, …, n6] }`, where `d[i]` is the `rawDelta` of the channel at position `i` of the closed `StressChannelId` order fixed by ADR-25 D2 (`psychNeedDeprivation`, `biologicalStrain`, `overwork`, `restAdequacy`, `needsSatisfied`, `positiveSocialProximity`, `hostileProximityConflict`).
- Load expands `d` back to seven `{ id, rawDelta }` contributions in that order.
- **Serialize precondition (shape and values):** an in-memory `stressEvaluated` event whose contributions are not exactly those seven ids in that order, or any of whose `rawDelta` values is not a finite number (`NaN`, `Infinity`, `-Infinity`, or a non-number), is a programming error; `serialize()` throws and returns no string. Without the value check, JSON would write `NaN`/`Infinity` as `null` and the v9 loader would reject the file `serialize()` had just produced. It never reorders, drops, fills in or rounds.
- All serialize preconditions (D1 and D2) are checked before the string is returned; a failing `serialize()` has no partial output.
- Any future change to `StressChannelId` changes the meaning of `d` and therefore requires a save version bump (it already would under ADR-24 D3 / ADR-25 D3).
- `-0` is unaffected: JSON already writes it as `0` in v8.

### D3 - Save format v9

`SAVE_FORMAT_VERSION` increments from 8 to 9. No migration framework (ADR-20 D8, ADR-22, ADR-24 D3, ADR-25 D3, unchanged).

| # | Site | v8 | v9 |
|---|---|---|---|
| 1 | Top-level `decisionLog` | persisted array | absent (rebuilt, D1) |
| 2 | `eventLog[].event` for `stressEvaluated` | `contributions: {id, rawDelta}[7]` | `d: number[7]` (D2) |

Compatibility:

1. **v9 build loading a v8 save: rejected** at the version gate, before any field is read, even though a v8 document could be converted losslessly. Accepting it would be the first exception to reject-only loading; this ADR does not make it. No v8 saves are committed to the repository.
2. **v8 build loading a v9 save: rejected** symmetrically.
3. Within v9: validate, never repair (D4).

### D4 - Load rejects, never repairs: added rules

ADR-22, ADR-24 and ADR-25 rules continue to apply. Added:

- a v9 document that contains a `decisionLog` key - rejected (the log is never read from the document, so a present one could only disagree silently);
- a `stressEvaluated` event that has a `contributions` key, has no `d`, or whose `d` is not an array of exactly seven finite numbers - rejected;
- ADR-25 D4's rule "a contribution whose channel id is outside the closed seven-member list - rejected" has no persisted id to check in v9; the length-seven rule above replaces it for the persisted form.

### D5 - What this ADR does not change

- In-memory shapes and every module listed above.
- Byte-stable round trip (#163 / PR #169): for every state satisfying the existing load rules and D1/D2, let `s` be the string returned by `serialize(state)`; then `serialize(deserialize(s)) === s`. It does not cover hand-written or re-formatted JSON (different whitespace or key order), which may load but is not promised to come back byte-identical.
- **What D1/D2 guarantee, and what they do not.** D1 and D2 make `serialize()` refuse the two inconsistencies this ADR's encoding would otherwise hide or create. They are not whole-state validation: a state that already breaks an existing load rule (for example an `eventLog` whose first record has `seq: 1`, which `readEventLog` rejects because `seq` must start at 0) can still be serialized and is still rejected on load, exactly as in v8. The load-back promise is: a state that satisfies every existing load rule (ADR-20/22/24/25 and `validateSimulationState`) and D1/D2 serializes to a v9 document that loads back to an equal state. Adding whole-state validation to `serialize()` is out of scope.
- Same-build replay (engineering-specification §7): unchanged, because the loaded state is identical.
- The append-only log contract and `seq` contiguity in `records/logs.ts`.

### D6 - Handoff when v9 ships

The PR that implements v9 tells the user, in its description and in the #186 closeout, that v8 saves stop loading: back up any v8 saves that matter, and keep a v8 build (the last commit before v9) to open them.

## Required Invariants

Additional to ADR-22's (as amended by ADR-24 and ADR-25), which all continue to hold.

20. A v9 save holds each decision outcome exactly once, inside its `eventLog` `decision` record; the loaded `decisionLog` is derived, never read. `serialize()` refuses a state whose `decisionLog` is not exactly that derivation, so a save can never silently drop one log's version of history.
21. For every loaded state, `decisionLog` equals the list of `{ seq, tick, outcome }` taken from `eventLog`'s `decision` records in order.
22. A persisted `stressEvaluated` event carries exactly seven finite numbers, positionally bound to ADR-25 D2's `StressChannelId` order; in memory it carries seven `{ id, rawDelta }` contributions in that order. `serialize()` refuses any state that would break this, so no string it returns is rejected for its `stressEvaluated` encoding; other load rules still apply as in v8 (D5).
23. The v9 encoding is lossless for any state that satisfies the existing load rules and D1/D2: decoding its v9 save yields the same in-memory state as the v8 encoding of the same state would.

## Options Considered

### Option A - Compress the save (gzip) at the file boundary instead

40x smaller on disk (101.7 → 2.6 MB), no version bump. **Rejected for now:** the repository has no file writer (`serialize()` returns a string, `main.ts` writes nothing), and `serialize()` still builds the full string first, so it does not move the string-length ceiling. Can be added on top of v9 when the game writes save files.

### Option B - Keep `decisionLog` and drop the `decision` events from `eventLog` instead

Same saving. **Rejected:** `eventLog` `seq` must stay contiguous from 0 (load rule), so `decision` records would leave holes that need a second rebuild rule; `decisionLog` is the derived view, so it is the one to drop.

### Option C - Drop only zero-delta stress entries, keep `{ id, rawDelta }`

Saves 19 MB instead of ~26 MB. **Rejected:** variable-length entries need a "missing means zero" rule, which is a fill-in on load; a fixed seven-number array has no missing values.

### Option D - Also compact `composedWeights` (empty contribution arrays, ×1 multipliers) and drop `goal.motivation`

Perhaps ~10 MB more (estimate, not measured). **Deferred:** more codec surface for less gain, and `motivation` would need recomputing on load. Revisit if v9 is not enough.

### Option E - Cap or roll the event log

Unbounded saving. **Rejected here:** breaks the append-only contract and `seq` contiguity; a design change, not an encoding change.

### Option F - Accept v8 saves through a one-off converter

Lossless and cheap to write. **Rejected:** first exception to reject-only loading (same reasoning as ADR-24 D3 / ADR-25 D3), and no v8 saves need to survive (format permanence is out of prototype scope, engineering-specification §10).

## Consequences

### Positive

- Saves about half the size: 8 colonists × 7 days 101.7 → 51.9 MB (seed 1), 103.7 → 52.9 MB (seed 2); 3 colonists 16.2 → 6.8 MB.
- A save can no longer hold a `decisionLog` that disagrees with `eventLog`.
- No behavior, replay or inspector change; the spike showed v9 → v8 decoding is byte-identical on all checked saves.

### Negative

- v8 saves no longer load.
- `serialize()` gains preconditions (D1, D2) that throw on inconsistent logs or a non-canonical / non-finite `stressEvaluated` event, and does one extra pass over the logs to check them (cheap when outcomes are the same object, as `appendTickRecords` makes them).
- v8 saves that matter must be backed up and opened with a v8 build (D6).
- The string-length ceiling is moved, not removed (8 colonists: day ~24 → day ~40, estimate).

### Neutral / Deferred

- Compression (Option A), `composedWeights` compaction (Option D), streamed serialization.
- The day-5 food-stock exhaustion at 8 colonists that produces ~75% of the growth is a calibration question for its own issue.

## Validation Required Before Implementation

**Write side (serialize refuses, returns no string):**
- `decisionLog` inconsistent with `eventLog`, one test each: a decision record removed from `decisionLog`; an extra record in `decisionLog`; a `decision` event removed from `eventLog` while `decisionLog` keeps it; a record whose `seq` differs; a record whose `tick` differs; a record whose `outcome` differs.
- `stressEvaluated` contributions: out of order; a channel missing; an extra channel; a `rawDelta` of `NaN`; of `Infinity`; of `-Infinity`.

**Persisted form, checked on the file itself (not only by round trip):**
- Serialize a state whose one `stressEvaluated` event has seven different values (e.g. `0.1 … 0.7` in `StressChannelId` order) and assert the parsed document's `d` is exactly `[0.1, …, 0.7]`. Load a hand-written v9 document with seven different values in `d` and assert each value lands on the matching channel id. A round trip alone cannot catch a writer and reader that swap the same two channels.
- The parsed v9 document has no `decisionLog` key.

**Load side (deserialize rejects, constructs no state):** a v9 document with a `decisionLog` key; a `stressEvaluated` event with `contributions`; with `d` missing; with `d` of length 6 and 8; with a non-number or `null` entry in `d`.

**Round trip and replay:** `serialize(deserialize(save)) === save` for v9 saves at 3 and 8 colonists and for a save taken mid-run and continued (existing parity tests); `deserialize(save).decisionLog` deep-equals the live run's.

**Version gate:** a v8 save is rejected with the version-mismatch message before any field error.

**Existing tests - only format-bound fixtures change:**
- `prototype/src/core/serialization.test.ts`, "round-trips confrontationOccurred and hostileProximityConflict contributions": its in-memory `stressEvaluated` fixture has one channel; it becomes the full seven-channel set (the D2 precondition would otherwise throw), with the same assertion.
- `prototype/src/core/serialization.test.ts`, "rejects unknown stress channel id on stressEvaluated": it injects a v8-shaped `contributions` entry; under v9 that is rejected by D4's "`contributions` present" rule, so the test is rewritten as the v9 shape rejections above.
- Version-number assertions follow `SAVE_FORMAT_VERSION`.
- Nothing else changes: replay, parity, continuation, tick, decision, inspector and records tests keep their fixtures and expectations, because in-memory state is unchanged. A change to any of them is a sign the implementation went beyond this ADR.

**Size check** recorded in the implementation PR: 8 colonists × 7 days, seeds 1-2, ≤ 55 MB.

## Decision Log

| Decision | Rationale | Alternatives rejected |
|---|---|---|
| Drop `decisionLog` from the save, rebuild on load | It is a byte-identical copy of data `eventLog` already holds; rebuilding matches `appendTickRecords` exactly | Dropping the `decision` events instead (Option B) |
| Stress contributions as a fixed seven-number array | `StressChannelId` is closed and always fully emitted in order; no missing values, no fill-in on load | Dropping zero entries (Option C) |
| One ADR for both sites and the bump | ADR-24/25 precedent: one reviewable justification per version bump | Two bumps |
| Reject v8 | Keeps reject-only loading unbroken | A converter (Option F) |
| `serialize()` refuses inconsistent logs and non-finite stress values | The v9 encoding never hides a log disagreement or turns a stress value into one the v9 loader rejects, and never silently keeps one log's history over the other (review round 1, P1 ×2); other load rules still apply as in v8 (D5) | Trusting `appendTickRecords` to keep the logs consistent; letting JSON turn `NaN`/`Infinity` into `null` |
| Load-back and byte-stability promises scoped to states that pass the existing load rules and D1/D2 (byte-stability: the string `serialize()` returns for such a state) | D1/D2 are targeted checks, not whole-state validation; promising more than they enforce would be false (review rounds 2 and 3, P2) | Adding whole-state validation to `serialize()` in this ADR |
| Persisted-form tests read `d` directly with seven distinct values | A symmetric channel swap passes any round trip (review round 1, P2) | Round-trip tests only |
| Amends ADR-25 D3/D4 only | Those are the decisions that define the persisted `stressEvaluated` form and the current version; everything else is untouched | Superseding ADR-25 (retires decisions that still govern) |
| Numbered 0027 | 0026 is already named by the #176 design for its cool-off ADR | Taking 0026 and renaming references in PR #178 |

---

## Kanban Update

**Card:** [Phase 3] ADR-27 - Save Format v9: Log Encoding
**Status:** Done - ChatGPT review round 4 Approved at `7d884e4`; Human acceptance recorded 2026-12-21 (PR #190); Status flipped to Accepted; ADR-25 header amended. No `prototype/src` change is made by this document; #186 implementation may start against it.
**Changed Files:**
  NEW ai-studio/adr/0027-save-format-v9-log-encoding.md
  MODIFIED ai-studio/adr/0025-conflict-runtime-state-and-save-format-v8.md (header: Amended by ADR-27 (D3, D4))
**Follow-up Tasks:** On acceptance, implement #186 against this ADR, including D6's handoff note (back up v8 saves; keep a v8 build); also update `design/engineering-specification.md` §7 "Versions to date" with v9; add "Amended by ADR-27 (D3, D4)" to ADR-25's header.

## Revision History

- **Revision 1 (2026-12-20, `5084721`):** first draft for #186.
- **Revision 2 (2026-12-20):** ChatGPT review round 1 (Revisions Required). P1: D1 adds the serialize-side consistency check between `decisionLog` and `eventLog` (count, order, `seq`, `tick`, outcome) with write-side tests. P1: D2 adds the finite-number check on every `rawDelta` before the string is returned, with write-side tests. P2: Validation names the two existing format-bound tests that change and how, states that replay and behavior tests do not change, and adds direct `d` checks with seven distinct values. Added D6 (handoff note for v8 saves) from the review's closing note.
- **Revision 3 (2026-12-20):** ChatGPT review round 2 (round-1 items closed; one new P2). D5, Invariants 22 and 23 now scope their promises: load-back holds for states that pass the existing load rules and D1/D2 (D1/D2 are not whole-state validation, e.g. an `eventLog` starting at `seq: 1` is still caught at load, as in v8), and byte-identical round trip holds for strings `serialize()` produced, not re-formatted JSON.
- **Revision 4 (2026-12-21):** ChatGPT review round 3 (one P2). D5's byte-stable round trip now holds for the string `serialize()` returns for a state satisfying the existing load rules and D1/D2, not for every string `serialize()` returns; the Decision Log rows on D1/D2 and on the scoped promises use the same scope.
- **Accepted (2026-12-21):** ChatGPT review round 4 Approved at `7d884e4`; Human acceptance in the #186 task thread. Status → Accepted; ADR-25 header amended. No content change.
