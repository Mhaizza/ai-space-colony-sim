# Plan — Relational Memory Influence on Later Decisions (#170)

**Version:** 0.2.0 (Human chose Option A — person-match; see Changelog)
**Phase:** Phase 3 — Stage 2 completion (parent epic #119, criterion 7)
**Status:** Option A chosen by Human (2026-12-19, #170 thread). Awaiting ChatGPT design review, then Human approval of the design. Implementation (§8) starts only after both. No `prototype/src` change is made by this document.
**Author:** Claude (Planner)
**Tracks:** GitHub issue #170 (parent #119)
**Authority (treated as authoritative):** ADR-16 Colonist Memory Architecture (`design/architecture-decision-set.md`, Accepted; pre-repository, no file under `ai-studio/adr/`); ADR-12 Relationship System (same document, Accepted); ADR-18 D6/D9 (`ai-studio/adr/0018-social-action-space.md`, Accepted 2026-07-09); ADR-20 D2/D7/D8 (`ai-studio/adr/0020-relationship-record-storage.md`, Accepted); `design/decision-loop.md` §6, §8, §9; `design/memory-system.md` Type 1; `design/stage-2-validation-plan.md` v0.3.1 §3 step 4 (the relational gap pin); `docs/ai-workflow/operating-model.md` (Decision Rules)

**This document is NOT implementation.** It names the candidate influence surfaces, compares them, and recommends one. After a surface is chosen and approved, the implementation scope in §8 applies.

**Traceability rule:** every claim about current code below was checked by reading the file named, on `main` at `e24592a`.

---

## 1. Context — the gap

Relational memories already form in real runs (`prototype/src/simulation/tick.ts` relational formation phase, cumulative per-partner affinity baselines; `tick.test.ts` "relational memory formation via real ticks"). They never reach a decision:

- `prototype/src/decision/weights.ts` `memoryContributions` returns `[]` unless `candidate.relatedNeed` is set, and then filters to `entry.type === "deprivation"` only.
- Two tests pin this gap on purpose (`prototype/src/decision/decide.test.ts`): the unit pin "hand-authored relational memories are not read by the weight family at all" and the real-tick pin "a relational memory formed by real ticks does not flip which candidate a later decision selects" (PR #162 / #168).

So #119 criterion 7 ("Relational memories form from interaction consequences and affect later decisions") cannot be ticked on real evidence.

## 2. The authority conflict #170 names — and what the ADRs actually say

| Source | Status | What it says relational memory tilts |
|---|---|---|
| ADR-16, "Memory and behavior" | Accepted | General rule: "Memory is an input to behavioral probability weights." Example: a remembered positive crisis collaboration gives an "elevated affinity drift rate toward that colonist (modifies ADR-12 affinity score inputs)". |
| `design/memory-system.md` Type 1 | Approved design | "affinity drift rates toward the remembered colonist (ADR-16's example …)" |
| `design/decision-loop.md` §8 | Approved design | **Person-match**: "the remembered colonist is involved in or near the candidate (Relational memories → affinity-adjacent weights)" |
| ADR-18 D9 | **Accepted ADR, later than both design docs** | "Formed Relational memories then influence future social behavior through the frozen person-match channel (decision-loop §8): the remembered supporter is sought, the remembered aggressor avoided — in proportion to fading influence weight, bound-never-veto, as always." |

Reading: the conflict is between two design docs, not between two ADRs. ADR-18 D9 is an Accepted ADR that already picked person-match for social behavior, and it cites decision-loop §8 by name. ADR-16's drift line is one of three illustrative examples under a general "behavioral probability weights" rule; it allows a drift-rate surface but does not require it to be the only one. `memory-system.md` Type 1 is the one text that would need wording changes under a person-match choice.

## 3. What exists to build on (checked in code)

- **Candidates already carry the person.** `GoalCandidate.relatedColonistId` is set on every social voluntary candidate (`conversation`, `sharedDowntime`, `comfort`) in `decision/goals.ts` `generateVoluntaryCandidates`. Non-social candidates have none.
- **Memories already carry the person and the sign.** `RelationalContext = { otherId, direction: "positive" | "negative" }` (`colonist/memory.ts`), with impact = |affinity delta| / 100, fixed at formation.
- **Bounded tilt already exists.** `applyMemoryContributions` sums contributions, multiplies by `memoryWeightTiltScale` (0.5) and clamps to `[familyTiltFloor 0.57, familyTiltCap 1.75]`.
- **Persisted shape already allows a sign.** The decision log persists `memoryContributions: { memoryId, influence }[]`; `core/serialization.ts` validates `influence` with `expectNumber` (any finite number, negative allowed). Save format is v8.
- **Real runs form mostly negative relational memories today.** With provisional tuning, Comfort and Confrontation deltas do not reach ADR-16 significance (`tick.test.ts` "cannot reach ADR-16 relational-memory significance on its provisional tuning"); atrophy (`extendedAvoidance`, ADR-12 negative drift) does. Whether repeated Conversation/Shared Downtime (`conversationAffinityDeltaPerTick` 0.05) crosses the 15-point cumulative threshold in an ordinary multi-colonist run has not been measured (Finding F2).

## 4. Options

### Option A — Person-match in the memory weight family (decision-loop §8 + ADR-18 D9)

`memoryContributions` also matches relational entries whose `context.otherId === candidate.relatedColonistId`. Contribution = `+influence` for `positive`, `−influence` for `negative` (same `influence()` = recency × impact; no new decay). Summed with any deprivation contributions and clamped by the existing memory-family bounds. No new tuning constant (reuse `memoryWeightTiltScale`).

| Dimension | Assessment |
|---|---|
| Determinism / replay | Pure read inside an existing pure function; iteration in pool order; no PRNG use. Replay unaffected in kind. |
| Save format / ADR | No new field, no new union member, no validation change → no save version bump. Persisted `influence` becomes signed for relational entries — the existing validator already accepts it. No ADR needed: ADR-18 D9 already authorizes the surface. Reviewer should confirm the "signed influence" reading is not a replay-contract change (it is not a shape change). |
| Test impact | Two gap pins flip to positive tests (deliberately, named, not deleted). New unit tests in `weights.test.ts`. One real-run scenario. Risk of incidental changes in fixed-seed tests where a run forms a relational memory **and** later picks among social candidates naming that colonist — full suite must be run; any changed expectation is reported, not silently updated. |
| Spec alignment | Matches decision-loop §8 and ADR-18 D9 word for word ("supporter sought, aggressor avoided, bound-never-veto"). Needs a wording revision to `memory-system.md` Type 1 (person-match is the decision-weight surface; drift-rate stays a deferred question). |
| Reach | Only social voluntary candidates (tier 5). Tiers 1–4 untouched. |

### Option B — Affinity drift-rate surface (memory-system Type 1 / ADR-16 example)

A relational memory about colonist X scales the affinity deltas of later interactions with X (for example, interaction delta × (1 + influence × k)). Decisions change only indirectly, through the existing relationship weight family.

| Dimension | Assessment |
|---|---|
| Determinism / replay | Deterministic, but it changes affinity trajectories in every run that has interactions, so many fixed-seed relationship tests move. |
| Save format / ADR | No new persisted field if the scaling is computed at fact-construction time in `tick.ts`. But it adds a memory read into M10's write path input (ADR-20 D7: "emit facts for … M9 memory formation" — M9 is a consumer today, not an input), and ADR-18 D6 says relationship effects map onto ADR-12 sources "none added". Operating model: an ownership-boundary change → **ADR step required**. |
| Test impact | Broad re-baselining of relationship/affinity tests. #119 criterion 7 evidence becomes indirect (memory → drift → affinity → weight), harder to show in one bounded scenario. |
| Spec alignment | Matches memory-system Type 1 and ADR-16's example; contradicts nothing in decision-loop §8 but leaves ADR-18 D9's person-match unimplemented. |
| Extra risk | Atrophy-formed negative memories would speed further atrophy unless the scaling is limited to interactions — a self-reinforcing loop that needs its own rule. |

### Option C — Both, in this card (A then B)

Implement A, then B, with an ADR revision for B first.

| Dimension | Assessment |
|---|---|
| Everything | Union of A's and B's costs. Blocks #170 (and therefore #119) on an ADR gate that A alone does not need. Two influence paths on the same pair (memory family + amplified affinity in the relationship family) make the tilt harder to explain (decision-loop §6 decomposability). |

## 5. Recommendation

**Option A.** It closes #119 criterion 7 with direct evidence, follows the only Accepted ADR text that names a decision surface for relational memory (ADR-18 D9), needs no save-format bump and no ADR, and is the smallest production change (one filter in `weights.ts`). Option B is recorded as a deferred design question (DQ-R1, §7) for a later card that can take its own ADR step, not dropped.

**Human decision (2026-12-19):** Option A — person-match. B is kept as deferred DQ-R1; C is not taken.

## 6. Design details for Option A (chosen)

1. **Match rule.** A relational entry contributes to a candidate if and only if `candidate.relatedColonistId !== undefined` and `entry.context.otherId === candidate.relatedColonistId`. The existing deprivation rule is unchanged. The early `return []` on missing `relatedNeed` is replaced by two independent filters.
2. **Sign.** `positive` → `+influence(entry, tick)`; `negative` → `−influence(entry, tick)`. Multiple memories about the same person sum (they can cancel).
3. **Bound.** Shares the memory family's `[0.57, 1.75]` clamp and the 0.5 scale. Today a social candidate has no `relatedNeed`, so deprivation and relational contributions never land on the same candidate; sharing the clamp is still the stated rule for when they do.
4. **No new decay or tuning.** ADR-16's recency × impact via `influence()` is the only decay.
5. **Logging.** `memoryContributions` entries keep `{ memoryId, influence }`; `influence` is signed. No new field.
6. **Independence from the relationship family.** The relationship family (affinity) and the memory family (relational memory) both read the same pair. This is intended by decision-loop §6/§9 (separate, bounded families): affinity is the current state, the memory is the remembered event that fades. Each stays independently bounded.
7. **Explanation.** `decide.ts` motivation already prints the memory multiplier; materiality (DQ-M3) is unchanged.
8. **Doc revisions with the implementation PR:** `memory-system.md` Type 1 ("What they tilt": person-match decision weights per ADR-18 D9; drift-rate surface deferred as DQ-R1); `decision-loop.md` §8 one-line note that person-match is now implemented for social voluntary candidates; `stage-2-validation-plan.md` note that the §3 step 4 gap pin was deliberately flipped by #170.

## 7. Findings and open questions

- **F1 — Atrophy-driven avoidance.** In current tuning most real relational memories are negative and come from atrophy. Under A, a colonist who drifted apart from X is tilted (boundedly, fading) away from social candidates with X. ADR-12 names atrophy "extended avoidance … negative drift", so this is within authority, but it can reinforce isolation. Not a blocker; the fade and the 0.57 floor bound it. Flag for calibration.
- **F2 — "Form from interaction consequences".** #119 criterion 7's first half wants memories formed by interactions. Comfort and Confrontation do not reach significance on provisional tuning; Conversation/Shared Downtime might over a long run but this is unmeasured. Recommendation: the implementation step measures it on one fixed-seed multi-colonist run and reports; if it does not happen, #119 criterion 7 is ticked for "affect later decisions" with the formation half stated as atrophy-driven plus a separate calibration card. No retuning in #170 (out of scope per the issue).
- **DQ-R1 — Drift-rate surface (Option B).** Deferred to its own card with an ADR step.

## 8. Implementation scope after approval (Option A)

- `prototype/src/decision/weights.ts` — `memoryContributions` match rule and sign (§6.1–6.2); doc comment updated.
- `prototype/src/decision/weights.test.ts` — positive memory raises a matching social candidate; negative lowers it; non-matching colonist ignored; candidate without `relatedColonistId` ignored; clamp respected; deprivation behavior unchanged.
- `prototype/src/decision/decide.test.ts` — the unit pin becomes "relational memories tilt only the social candidate naming the remembered colonist"; the real-tick pin is replaced by a positive flip test using the same atrophy fixture and seed 10. Expected: idle and social are tied, draw 0.50199 lands social at baseline; the formed negative memory (impact ≈ 0.15, recency ≈ 0.97 → multiplier ≈ 0.93) drops social's share to ≈ 0.48, so idle wins. Comment records the flip as deliberate (#170).
- One fixed-seed real-run scenario (likely `tick.test.ts` or `main.test.ts`) where a relational memory formed earlier in the run changes a later decision-log selection, with replay match and save/load continuation byte-identical (`continued.save === uninterrupted.save`, possible again since #163).
- Doc revisions in §6.8.
- No changes to `core/serialization.ts`, `replay/replay.ts`, `colonist/memory.ts`, `colonist/relationships.ts`, or tuning.

## 9. Required validation commands

```powershell
npm --prefix prototype test
npm exec --prefix prototype -- tsc --noEmit -p prototype/tsconfig.json
node tools/ai-workflow/validate-workflow-pack.mjs .
git diff --check
```

## 10. Decision Log

| Decision | Rationale | Alternatives rejected |
|---|---|---|
| Person-match (Option A) — Human-chosen 2026-12-19 | Only Accepted ADR text naming a decision surface (ADR-18 D9); direct evidence for #119 criterion 7; no save/ADR gate | Drift-rate (B): needs ADR step, indirect evidence, broad re-baselining; Both (C): B's costs plus a blocked #170 |
| Signed `influence`, no new logged field | Existing shape and validator already accept it; avoids save-format bump | New `direction` field (save version 9, ADR step) |
| Share the memory-family clamp and scale | Smallest change; decision-loop §6 bounds families, not memory types | Separate relational tilt scale/cap (new tuning, no evidence it is needed yet) |
| Drift-rate recorded as DQ-R1, not dropped | ADR-16 allows it; it deserves its own ADR-gated card | Silently ignoring ADR-16's example |

---

## 11. Kanban Update

**Card:** #170 — [Phase 3] Relational memory → later decisions (design first)
**Status:** Review — Option A chosen by Human; ChatGPT design review required, then Human approval before implementation
**Role:** Planner
**Changed:** this document only (`design/relational-memory-influence.md`, new)
**ADR / save-format trigger:** None under the chosen Option A (B/C would have required an ADR step; not taken).
**Exact Next Step:** ChatGPT (Reviewer) reviews this document v0.2.0. On Approved plus Human approval, Claude as Implementer executes §8 on a branch; push/PR only on Human's ask.

---

## Changelog

- **0.2.0** — Recorded the Human's choice of Option A (person-match) in Status, §5, §6, §10 and §11. No design content changed from 0.1.0.
- **0.1.0** — First draft: three options with trade-offs, recommendation A.
