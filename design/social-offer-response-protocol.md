# Design — Social Offer/Response Protocol (Stage 2 Slice 5)

**Version:** 0.2.0 (revised per ChatGPT design review 2026-07-17: rejected v0.1.0 — ADR gate reversed from "no new ADR required" to an explicit ADR requirement (§11), and the pending-offer lifecycle reworked so cross-tick pending offers are actually reachable under the fixed seven-phase order (D3/D6))
**Phase:** Phase 3 — Stage 2 Slice 5
**Status:** ChatGPT re-review Approved and Human-approved 2026-07-17 (Issue #120); merged to `main` via PR #124 (`efd2468`). ADR-21 Accepted 2026-07-17. Implemented and merged via PR #127 (`98b2db4`); #120 closed.
**Author:** Claude (design task)
**Tracks:** GitHub issue #120 (parent #119)
**Authority (treated as authoritative):** ADR-18 D5 (Participation rules — offers, not commands); ADR-18 D4 (initiation conditions); ADR-18 D6 (relationship effects — Declined offers → forced-proximity friction); ADR-18 D7 (need crediting — participation credits, not opportunity); ADR-20 (Relationship Record Storage — storage/serialization precedent this design follows); `design/engineering-specification.md` v0.3.0 (Stage 2 runtime boundary, seven-phase order); `design/decision-loop.md` §2 (re-decision triggers, commitment stickiness)
**This document is NOT implementation:** no code is written here. It specifies the data shape, deterministic rules, phase placement, and validation Codex implements exactly.

**Traceability rule:** every decision below cites its authorizing source.

---

## 1. Context — the gap this closes

ADR-18 D5 requires that Conversation and Shared Downtime be **offers**: the initiator's action creates a condition the responder answers through their own weighted response, with decline as a legitimate, observable outcome. Today's implementation does not do this.

Reading the current code (`prototype/src/decision/goals.ts`, `prototype/src/task/tasks.ts`, `prototype/src/simulation/tick.ts`):

- Source 5 (voluntary, tier 5) generates a social candidate goal carrying `relatedColonistId` and `relatedSocialTaskId` directly from `rosterObservations` — every roster member currently reports a fixed placeholder ambient state of `"resting"` (interruptible), so every roster member is always initiation-eligible.
- Once that goal is committed and resolved to a task, `execution.ts`'s `beginExecution` starts immediately. There is no responder decision anywhere in the path — the "offer" always succeeds.
- `tick.ts` applies companionship Social-need restoration and relationship affinity drift (`companionshipAffinityDeltaPerTick`) unconditionally, once the task begins executing.

This is a straight-line ADR-18 D5 gap: **no offer is ever created, no response is ever computed, and decline cannot occur.** Issue #120 asks for the explicit protocol; this document specifies it, scoped to exactly Conversation and Shared Downtime — the only two Sought Companionship actions already wired end-to-end in this slice's expected files. Shared Meal stays an overlay task per ADR-18 D3 and is untouched (it is not a Sought interaction and has no offer/response step). Comfort, Assist, and Confrontation stay unreachable vocabulary per Issue #120's Out of Scope list.

---

## 2. D1 — Offer state shape

```ts
type SocialOfferAction = "conversation" | "sharedDowntime";
type SocialOfferStatus = "pending" | "accepted" | "declined" | "cancelled" | "expired";

interface SocialOffer {
  readonly id: number;                    // D2 — deterministic sequence, never a UUID
  readonly initiatorId: string;           // always the primary colonist in this slice (D3)
  readonly responderId: string;           // always a roster id in this slice (D3)
  readonly action: SocialOfferAction;
  readonly createdAtTick: number;
  readonly respondableAtTick: number;     // D3 — earliest resolution tick; stored, never re-derived from tuning on load
  readonly expiresAtTick: number;         // D6 — deterministic timeout
  readonly status: SocialOfferStatus;
  readonly resolvedAtTick: number | null; // set exactly when status leaves "pending"
  readonly reason: string | null;         // set exactly when status is "declined", "cancelled", or "expired" (D6/D7)
}

interface SocialOfferStore {
  readonly offers: readonly SocialOffer[]; // bounded (D8); pending offers are never evicted
  readonly nextOfferSequence: number;
}
```

`SocialOfferStore` is a new top-level `SimulationState` field, `socialOffers`, alongside `relationships` and `roster` — the same pattern ADR-20 established for M10. This is additive: no existing field is renamed or removed.

**Why an array-of-records store, not a per-colonist field:** the issue's proposed model already frames the offer as its own addressable entity (an `id`, a status machine) rather than colonist-owned state — matching ADR-20's Option-B reasoning (D1) that one interaction between two parties belongs to one shared record, not duplicated across both. A social offer is pairwise and event-shaped like a `PairHistoryEntry`, not identity-shaped like `ColonistIdentity`; it does not belong on `ColonistState` or on a roster entry.

## 3. D2 — Deterministic id and ordering scheme

- **No wall-clock time, no random UUIDs** (Issue #120's own Determinism Constraints; `design/engineering-specification.md` §8's determinism obligations).
- `id` is `nextOfferSequence` at creation time, then `nextOfferSequence` increments by exactly 1. This is a **persisted counter**, not derived by scanning existing offers (`Math.max(...existing) + 1`) — unlike `relationships.ts`'s `nextSequence` (which is scoped to one pair's bounded history and can safely re-derive from what's still retained), offer ids must stay unique across the store's full lifetime even after old resolved offers are evicted from the bounded window (D8). A derived-max scheme would reuse an id once its highest holder is evicted. A persisted counter, incremented once per creation, cannot collide.
- **Processing order within a tick is fixed**: offers are always iterated in ascending `id` order wherever more than one is touched in the same phase (creation order is already ascending `id` order, so this is simply "iterate the array in stored order" — no live re-sort). At this slice's scale (one primary colonist, so at most one active initiator per tick) this is rarely exercised, but it is specified now so it never becomes an undocumented assumption later.

## 4. D3 — Phase placement in the seven-phase tick

Per `design/engineering-specification.md` §5 (unchanged by this design — ADR-18 D5 already scoped this as "one interruption-class nuance to the re-decision architecture... a scoping of trigger 2, not a new trigger kind"):

- **Phase 5 (Decisions — M4 + M11):** when a `voluntary` candidate goal for `conversation` or `sharedDowntime` is committed (the existing `relatedColonistId`/`relatedSocialTaskId` path in `goals.ts`), task resolution (`tasks.ts`) resolves it to the task as it does today — but **execution does not begin here**. Instead, a `SocialOffer` is created: `initiatorId` = the committing colonist, `responderId` = `goal.relatedColonistId`, `action` = `goal.relatedSocialTaskId`, `status: "pending"`, `createdAtTick` = current tick, `expiresAtTick` = current tick + the deterministic timeout (D6).
- **Response delay — the mechanism that makes pending state real (review revision):** an offer is never resolved on the tick that created it. Its earliest resolution tick is `respondableAtTick = createdAtTick + SOCIAL_OFFER_TUNING.responseDelayTicks`, with `responseDelayTicks >= 1` enforced as a structural minimum (a value of 0 would collapse the offer back into the same-tick auto-resolution v0.1.0 wrongly described — the delay's floor is architecture, its magnitude is tuning, DQ-2). This is the deterministic mechanism by which a `"pending"` offer persists across ticks: not an accident of preemption timing (v0.1.0's unreachable framing, correctly rejected by review — Phase 6 always follows Phase 5 within the same tick, so "Phase 6 never reaches the offer this tick" cannot occur under the fixed order), but a specified property of the protocol itself. The delay also carries the ADR-18 D5 meaning that the responder's answer is a *response*, not an instantaneous side effect of the initiator's own decision — and it is what makes save/load of a genuinely pending offer, timeout, and cancellation all reachable, testable behavior.
- **Phase 6 (Execution & consequences — M12), every tick:** every `"pending"` offer is examined in ascending `id` order:
  1. **Expiry check (D6):** if `clock.tick >= expiresAtTick`, resolve to `"expired"`. Stop.
  2. **Cancellation check (D6):** if the initiator's offer-creating goal has been abandoned or replaced (D6's precise condition), resolve to `"cancelled"`. Stop.
  3. **Hold check (D6):** if the initiator's offer-creating goal is currently *suspended* (a higher-tier interruption preempted it — decision-loop §2 trigger 2, goal-system suspend model), the offer stays `"pending"` untouched this tick. It resumes normal processing when the goal resumes; if the suspension outlasts `expiresAtTick`, step 1 expires it. Stop for this tick.
  4. **Not yet respondable:** if `clock.tick < respondableAtTick`, the offer stays `"pending"` untouched this tick. Stop for this tick.
  5. **Eligibility (D4):** compute responder eligibility. If ineligible, resolve to `"declined"` with the eligibility reason — no PRNG draw is spent on an offer that was never really open.
  6. **Acceptance draw (D5):** accepted → `beginExecution` runs exactly as today's `conversation`/`sharedDowntime` path (unchanged execution/consequence application in `execution.ts`/`tick.ts`). Declined → apply D6's decline consequence; no execution begins.
- **The initiator while an offer is pending:** the committed social goal stays active with no execution begun (the same "committed, awaiting resolution" posture a blocked goal's owner holds); `ambientStateFor` therefore reads the initiator as `blocked` during the delay window, which is Tier-1-honest — the colonist has an adopted intent the world has not yet answered. If review prefers a different texture, that is a presentation nuance inside the existing seven-state vocabulary (locked #29), not a protocol change.

This placement keeps the "six-trigger list stands, this is a scoping of trigger 2" framing ADR-18 D5 already committed to — no new trigger kind, no new phase, no change to §5's normative order. Every step above runs inside the existing Phase 5/Phase 6 slots; cross-tick behavior comes from the offer's own `respondableAtTick`/`expiresAtTick` fields being compared against the clock each tick, not from any reordering of phases.

## 5. D4 — Responder eligibility (ADR-18 D4.3/D4.4, snapshot facts only)

An offer is eligible for a response draw only if, at resolution time:

1. **Responder still exists in the roster.** Defensive — the roster is fixed for Stage 2 (Issue #99), but load-time or future-slice removal must not leave a dangling offer (mirrors the existing roster-reference validation `tick.ts` already applies to `relatedColonistId`).
2. **Responder's Tier-1 observable state is interruptible** (ADR-18 D4.3: Conversation/Shared Downtime seek colonists in interruptible states). This reads `ObservableColonist.ambientState` from the same snapshot machinery `nearbyColonists`/`rosterObservations` already produce — **not** a new roster-specific rule. `rosterObservations` currently hardcodes `"resting"` for every roster member; that is an existing, separately-tracked Stage 2 simplification (not introduced or changed by this design) and this protocol reads through it rather than duplicating or working around it. If a later slice makes roster ambient state real, this eligibility check needs no change.
3. **Relationship gate is non-hostile in both directions**, mirroring the existing `sharedMealPartnerId` pattern exactly (`isNonHostile` on both `perspective(relationships, initiatorId, responderId)` and `perspective(relationships, responderId, initiatorId)`): a Hostile or Fractured pair, in either direction, is never offered at all — the offer is declined immediately with reason `"relationship gate"`, and D5's PRNG draw is never spent. This matches ADR-18 D4.4's initiator-side gate and extends it to a two-sided check for the same reason `sharedMealPartnerId` already does: relationship drift is directional, and an offer must not proceed on the initiator's stale, more-favorable view.

Failing any of (1)–(3) resolves the offer to `"declined"` with a `reason` string identifying which check failed — never to `"cancelled"` (cancellation is reserved for D6's availability changes, not standing ineligibility).

## 6. D5 — Deterministic acceptance draw (ADR-18 D5, "weighted, not rule-bound")

Roster responders are identity-only (Issue #99): they carry no stress, traits, needs, or goal state to compose a full weighted decision from. The only responder-side signal this slice has is the relationship perspective already read for D4's gate. Per Issue #120's Determinism Constraint ("Any probabilistic response must use the existing seeded PRNG service with attributable draws"), acceptance is:

1. Look up `responderState = deriveRelationshipState(perspective(relationships, responderId, initiatorId).affinity)`.
2. Look up an acceptance probability for `responderState` from a new provisional `SOCIAL_OFFER_TUNING.acceptanceProbability` table in `config/tuning.ts` (values deferred — DQ-1 below), keyed over the five states an eligible offer can reach (`tense`, `acquainted`, `neutral`, `positive`, `bonded` — `hostile`/`fractured` never reach this step per D4).
3. Draw one `next(prng)` value from S1, attributed in the decision/event record as `"socialOfferResponse"` (a named draw, matching the attribution discipline `design/engineering-specification.md` §8 requires of every S1 draw). Accept if the draw is below the looked-up probability; otherwise decline with `reason: "declined"`.

This is deterministic for a given seed and state (the draw is a pure function of the PRNG stream position, which is itself fully determined by prior ticks), monotonically weighted by relationship state (satisfying D5's "weighted, not rule-bound" spirit within the data this slice actually has), and spends no PRNG draw on offers D4 already ruled out — keeping the PRNG stream identical between two runs that reach the same eligibility outcome by different paths is not a concern here, because D4 is itself a pure function of already-recorded state, not of any draw.

**Declined offers never restore Social and never apply positive relationship drift** (acceptance criterion, ADR-18 D7 — "participation credits, not opportunity"). A decline instead applies the existing `forcedProximityMutualStress` change source via `applyInteraction` (ADR-18 D6's "Declined offers → forced-proximity friction family, negative, low, context-dependent" row) — the same write path `tick.ts` already calls for accepted companionship interactions, with a low negative delta in both directions rather than the existing positive `sharedDowntimeAffinityDeltaPerTick`/`conversationSocialRestorePerTick` figures. The magnitude is a new provisional `SOCIAL_OFFER_TUNING` constant (DQ-1), not a reuse of the acceptance-path constants.

## 7. D6 — Cancellation and timeout

- **Timeout:** `expiresAtTick = createdAtTick + SOCIAL_OFFER_TUNING.offerTimeoutTicks` (provisional constant, DQ-3), stored on the offer at creation and required to exceed `respondableAtTick` (an offer that would expire before it could ever be answered is malformed — D8 rejects it on load, and creation must never produce it; structurally this means `offerTimeoutTicks > responseDelayTicks`). At the start of Phase 6 resolution (D3 step 1), any `"pending"` offer with `state.clock.tick >= expiresAtTick` resolves to `"expired"` with `reason: "timeout"`, before all other checks. Expiry is a deterministic clock comparison, not a PRNG draw, and never touches Social crediting or relationship affinity (same non-effect as a decline, per D7 below) — it is not itself a change source in the ADR-12 table and applies no `applyInteraction` call. **Expiry's reachable path (review revision):** an offer expires when its initiator's goal is *suspended* (D3 step 3's hold) for long enough that the suspension outlasts `expiresAtTick` — e.g., a survival/critical-need interruption fires during the response-delay window and holds the goal suspended past the timeout. The hold rule deliberately neither cancels (the goal still exists and may resume) nor resolves (a suspended initiator is not present for the answer); timeout is precisely the bound on how long that limbo may last.
- **Initiator unavailable → cancel:** at D3 step 2, if the initiator's offer-creating goal has been **abandoned or replaced** — `currentGoal` is null, or neither `currentGoal.key` nor `suspendedGoal?.key` matches the goal key that created this offer — the offer resolves to `"cancelled"` with `reason: "initiator unavailable"`. This is distinct from suspension (D3 step 3): a suspended goal still exists and holds the offer pending; an abandoned/replaced goal no longer exists, so the offer it created must not resolve against it. Both conditions are pure reads of goal-stack state the tick already owns — no new trigger kind, no new state.
- **Responder unavailable → cancel:** if the responder id is no longer present in `state.roster` (defensive, per D4.1) or the responder is already the `responderId` of another currently-`"pending"` offer at resolution time (a double-booking guard — this slice's realistic traffic is at most one offer at a time since there is exactly one initiator, but the rule is specified so it is not silently assumed), the later-created offer (higher `id`) cancels with `reason: "responder unavailable"` and the earlier one proceeds through D4/D5 normally.
- Cancellation, like expiry, applies no relationship or Social-need effect — cancellation is not a decline (the responder never had the opportunity to answer) and not a change source in ADR-12's table.

## 8. D7 — Execution integration (unchanged downstream path)

Accepted offers hand off to exactly today's path: `beginExecution(task, goal, currentTick)` in `execution.ts`, then `tick.ts`'s existing companionship Social-restoration and positive-affinity-drift application, keyed on `execution.taskId` — **no change to that code's shape**, only to what gates reaching it. Declined, cancelled, and expired offers never call `beginExecution`; the goal they were attached to is abandoned (not blocked — an unaccepted offer is not "no task exists," it is "this specific attempt did not succeed," matching ADR-18 D5's "the attempt ends" framing for a decline), and `decide.ts`'s ordinary re-decision path picks the colonist's next candidate at the next natural trigger, with no special-cased retry loop introduced by this design.

## 9. D8 — Serialization and validation (ADR-20 D8 precedent)

- `socialOffers: SocialOfferStore` is added to `SimulationState`, `serialization.ts`'s save/load, and the save version is incremented (mirroring ADR-20 D8's "Stage 2 adds one top-level slice... The save version is incremented. No migration framework is required during the prototype.").
- **Bounded, deterministic retention:** pending offers are never evicted. Resolved offers (`accepted`/`declined`/`cancelled`/`expired`) beyond a bounded retention window (provisional `SOCIAL_OFFER_TUNING.resolvedOfferRetention`, DQ-4 — same FIFO-by-append-order eviction shape as `relationships.ts`'s `boundHistory`) are evicted oldest-first. `nextOfferSequence` is never rolled back by eviction (D2).
- **Load rejects** (same enumerated-rejection discipline as ADR-20 D8 — never silently repaired):
  - duplicate offer ids;
  - `initiatorId` or `responderId` referencing an unknown colonist (not the primary colonist id and not a roster id) — reuses the existing roster-reference validation `tick.ts` already applies to `relatedColonistId`;
  - `initiatorId === responderId` (self-offer is invalid, same discipline as `canonicalPairId`'s self-pair rejection);
  - `status: "pending"` with a non-null `resolvedAtTick`, or any non-`"pending"` status with a null `resolvedAtTick`;
  - any non-`"pending"` status other than `"pending"` with a null `reason`;
  - `respondableAtTick <= createdAtTick` (the response delay's structural `>= 1` floor, D3), or `expiresAtTick <= respondableAtTick` (an offer that expires before it is ever respondable is malformed, D6), or `resolvedAtTick` present and less than `createdAtTick`;
  - an offer id greater than or equal to the stored `nextOfferSequence` (the counter must always exceed every id it produced).

## 10. D9 — Replay and inspector integration

- **Replay:** add `"socialOffers"` to `replay.ts`'s `STATE_FIELDS` array. No other change to `replay.ts` is needed — `firstStateDivergence` already diffs any field in that list generically, field-by-field in the same fixed, alphabetically-sorted order every other field uses, and reports the first divergence with a dotted path exactly as it does today for `relationships`/`roster`. This satisfies the acceptance criterion "Replay compares offer/response state and reports the first divergence" with zero new replay logic.
- **Inspector:** add `readonly socialOffers: readonly SocialOffer[]` to `InspectionSummary`, populated as `detach(state.socialOffers.offers)` in `inspect()` — the same one-line `detach()` pattern already used for `roster`, `execution`, and every other field, satisfying "Inspector returns detached offer/response values" with no new detachment logic (`SocialOffer` is already plain JSON-safe data, so the existing `JSON.parse(JSON.stringify(...))` detach implementation covers it without modification).

## 11. Architecture Review Gate — ADR Required (review revision)

`ai-studio/workflows/kanban-update-protocol.md`'s Architecture Review Required table lists **Data model**, **Save format**, and **Serialization** as ADR triggers. This design proposes all three: a new top-level `SimulationState.socialOffers` slice, a save-version bump, and new load-rejection rules. ChatGPT design review (2026-07-17) correctly rejected v0.1.0's claim that these could proceed without an ADR — the protocol's trigger table does not carve out an "implementation under an accepted ADR" exemption, and this design does not get to invent one.

**Determination (revised): an ADR is required before implementation.** The path, per `kanban-update-protocol.md`'s Architecture Review Required process and `feature-workflow.md` step 9's architecture-trigger rule:

1. This design document is the *input* to that ADR, not a substitute for it. After ChatGPT re-review and Human design approval of this document, a **candidate ADR (next free number, expected ADR-21 — "Social Offer State Storage")** is written in `ai-studio/adr/` from D1–D2 and D8–D9's storage/serialization decisions specifically: the `SocialOfferStore` shape, the persisted-counter id scheme, the bounded retention rule, the save-version bump, and the load-rejection list. The behavioral rules (D3–D7) remain governed by ADR-18 D5 and this design document — they instantiate accepted architecture and are not themselves ADR triggers.
2. The candidate ADR goes through the architecture workflow's own review and requires explicit Human acceptance, exactly as ADR-20 did under issue #109.
3. **Codex implementation of anything touching `SimulationState`, `serialization.ts`, or `replay.ts`'s `STATE_FIELDS` is blocked until that ADR is accepted.** The Kanban card for #120's implementation phase moves to `Blocked` if implementation is attempted before acceptance, per `feature-workflow.md` step 9's "Architecture trigger discovered: stop immediately" rule — except here the trigger is recognized at design time, so the ADR is sequenced *before* implementation begins rather than interrupting it.

What this design still asserts (unchanged, and for the ADR to confirm or revise): no *accepted* decision (ADR-01, ADR-05, ADR-12, ADR-18, ADR-20, or a locked freeze decision) is reopened, reinterpreted, or contradicted by D1–D9. The new ADR records a new decision in an empty slot (social-offer storage), in the same relationship to ADR-18 D5 that ADR-20 held to ADR-12 — the conceptual architecture existed; the storage decision needed its own accepted record.

## 12. Out of scope (Issue #120, restated and held to)

- Independent full simulation state for roster colonists — a roster responder's eligibility and acceptance (D4/D5) draw only on identity, snapshot-observable ambient state, and the existing relationship store; no needs/stress/traits/goal state is added to roster entries by this design.
- Comfort, Assist, Confrontation, `In Conflict` state — the offer/response protocol here is reachable only from `conversation`/`sharedDowntime`'s existing `relatedSocialTaskId` union; extending it to another `SocialTaskId` is explicitly a future slice's decision, not an automatic consequence of this shape.
- Stage 3 scaling, product UI.

## 13. Options Considered

| Option | Summary | Rejected because |
|---|---|---|
| Offer state embedded on the initiator's `ColonistState` (a `pendingOffer` field) | Simpler top-level shape — no new store | An offer is a fact about two colonists, not one; embedding it on the initiator alone is the same "colonist-owned duplicate" problem ADR-20 D1 already rejected for relationships, and it has no natural home on a roster entry (identity-only) for the responder side |
| Resolve offers purely synchronously within the same Phase 5→6 span, no `"pending"` status, no timeout/cancellation | Fewer states, less code | Cannot satisfy the acceptance criteria for timeout and cancellation, and forecloses the protocol working once roster colonists gain real per-tick state (a later slice, explicitly not this one, but the shape should not have to be redesigned to reach it) |
| *(v0.1.0's rejected framing)* Same-tick resolution as the common case, with cross-tick pending arising only from Phase 5→6 preemption timing | No delay constant needed | ChatGPT review 2026-07-17: unreachable — Phase 6 always follows Phase 5 within the same tick under the fixed seven-phase order, so preemption "between" them cannot occur; pending state, timeout, and cancellation would all have been dead code. Replaced by D3's explicit `responseDelayTicks >= 1` mechanism |
| Narrow the design to avoid the ADR triggers entirely (no `SimulationState` field — e.g., offers as transient in-tick values never serialized) | Avoids the Data model / Save format / Serialization ADR gate | Directly violates Issue #120's acceptance criteria ("Save/load preserves pending and resolved offer state", "Replay compares offer/response state") — the criteria require persistent state, so the ADR gate is inherent to the task, not an artifact of this design's choices |
| Full ADR-18 D5 weighted composition (stress, traits, memory) for responder acceptance | Most faithful to D5's "weighted, not rule-bound" language | Requires roster colonists to carry stress/trait/memory state, which Issue #99's reconciled Stage 2 boundary and Issue #120's Out of Scope explicitly exclude from this slice; relationship-state-modulated PRNG draw is the largest faithful subset of D5 available without that state |
| UUID or `${tick}-${initiatorId}-${responderId}` string ids | Human-legible, no persisted counter | UUIDs violate the explicit determinism constraint; a composite string key collides if the same pair gets two offers in the same tick (not possible in this slice's traffic, but the id scheme should not rely on that being permanently true), and neither survives eviction of the record it was derived from the way a persisted counter does |

## 14. Deferred Questions

| # | Question | Owner |
|---|---|---|
| DQ-1 | `SOCIAL_OFFER_TUNING.acceptanceProbability` values per relationship state, and the decline friction magnitude | Prototype calibration (same discipline as ADR-18 DQ-18.1) |
| DQ-2 | `SOCIAL_OFFER_TUNING.responseDelayTicks` magnitude (structural floor of 1 is D3's architecture; the value above the floor is pacing) | Prototype calibration (same discipline as ADR-18 DQ-18.2 — offer/response pacing) |
| DQ-3 | `SOCIAL_OFFER_TUNING.offerTimeoutTicks` (must exceed `responseDelayTicks` — D6's structural constraint) | Prototype calibration (same discipline as ADR-18 DQ-18.2 — offer/response pacing) |
| DQ-4 | `SOCIAL_OFFER_TUNING.resolvedOfferRetention` (bounded history window) | Prototype calibration, mirroring `RELATIONSHIP_TUNING.historyBound`'s existing provisional value |

## 15. Decision Log

| Decision | Rationale | Alternatives rejected |
|---|---|---|
| New top-level `socialOffers: SocialOfferStore`, persisted `nextOfferSequence` counter | Matches ADR-20's storage precedent; a persisted counter survives eviction of the offers it numbered, unlike a derived max | Colonist-embedded offer field; UUID/composite-string ids |
| Offer created in Phase 5 (goal commit), resolved in Phase 6 (execution) no earlier than `respondableAtTick = createdAtTick + responseDelayTicks` with a structural floor of 1 tick | Preserves the unchanged seven-phase order (`design/engineering-specification.md` §5); makes pending state, timeout, cancellation, and save/load of pending offers reachable, deterministic behavior; matches ADR-18 D5's "scoping of trigger 2, not a new trigger kind" | Same-tick resolution with preemption-based cross-tick carry-over (v0.1.0 — rejected by review as unreachable under the fixed phase order); a dedicated new phase or trigger kind (reopens the frozen phase order without cause) |
| Suspended initiator goal *holds* the offer pending; abandoned/replaced goal *cancels* it; suspension outlasting `expiresAtTick` *expires* it | Distinguishes the three lifecycle exits by goal-stack facts the tick already owns (`currentGoal`/`suspendedGoal`), giving expiry a real reachable path instead of dead code | Treating suspension as cancellation (would kill offers across every survivable interruption, making timeout unreachable again); treating suspension as resolvable (a suspended initiator is not present for the answer) |
| Responder eligibility from snapshot `ambientState` + two-directional relationship gate, no new roster state | Stays inside Issue #99's identity-only roster boundary and Issue #120's Out of Scope | Full per-colonist state for roster responders (out of scope by both issues) |
| Acceptance via attributed S1 draw modulated by relationship state only | Largest faithful subset of ADR-18 D5's "weighted, not rule-bound" available without roster colonists carrying stress/traits/memory | Full weighted composition (needs unavailable roster state); rule-bound accept/reject (violates D5's "not rule-bound" language) |
| Declines apply `forcedProximityMutualStress` via the existing `applyInteraction` path; timeout/cancellation apply no relationship or Social effect | Matches ADR-18 D6's decline row exactly; timeout/cancellation are not a change source in ADR-12's table, so they must not silently become one | Treating timeout/cancellation as declines (would apply an unauthorized new implicit change-source use) |
| *(Review revision)* ADR required before implementation: candidate ADR (expected ADR-21) covering the storage/serialization decisions (D1–D2, D8–D9), sequenced after design approval and before any Codex implementation | ChatGPT review 2026-07-17: the kanban protocol's Architecture Review Required table lists Data model / Save format / Serialization as ADR triggers with no exemption for work under an accepted parent ADR; v0.1.0's "no new ADR" claim contradicted the project's own workflow | v0.1.0's no-ADR determination (contradicted the trigger table); narrowing the design to dodge the triggers (contradicts Issue #120's own save/load and replay acceptance criteria — see §13) |

---

## 16. Kanban Update

**Card:** [Phase 3] Stage 2 Slice 5 — Social Offer/Response Protocol
**Status:** Done — v0.2.0 ChatGPT re-review Approved and Human approval recorded on Issue #120 (2026-07-17); merged via PR #124 (`efd2468`); the §11 candidate ADR became ADR-21 (Accepted); implementation merged via PR #127 (`98b2db4`); #120 closed.
**Completed:** Produced `design/social-offer-response-protocol.md` v0.2.0 — offer state shape (D1), deterministic id/ordering scheme (D2), phase placement in the unchanged seven-phase tick with an explicit `responseDelayTicks >= 1` mechanism making pending offers genuinely cross-tick (D3), responder eligibility from snapshot facts only (D4), deterministic PRNG-attributed acceptance modulated by relationship state (D5), hold/cancel/expire lifecycle keyed to the initiator's goal-stack state (D6), unchanged downstream execution integration (D7), serialization/save-version/load-validation rules following ADR-20's precedent (D8), replay/inspector integration via existing generic mechanisms (D9), and an explicit Architecture Review Gate (§11) requiring a candidate ADR (expected ADR-21) covering the storage/serialization decisions before implementation.
**Changed Files:**
  CREATED  design/social-offer-response-protocol.md
**Validation:** Grounded against the current implementation directly — read `prototype/src/decision/goals.ts`, `task/tasks.ts`, `task/execution.ts`, `simulation/tick.ts`, `colonist/relationships.ts`, `core/serialization.ts` (conventions), `replay/replay.ts`, `inspection/inspector.ts` — every mechanism this design proposes (STATE_FIELDS addition, `detach()` reuse, `applyInteraction`/`isNonHostile` reuse, `nextSequence`-style vs. persisted-counter id reasoning, `currentGoal`/`suspendedGoal` reads for D6) is checked against what those modules already do, not assumed. Cross-checked against ADR-18 D4–D7, ADR-20 D1/D5/D7/D8, and `design/engineering-specification.md` v0.3.0's Stage 2 runtime boundary and seven-phase order for contradiction — none found. Both ChatGPT review findings (unreachable pending lifecycle; contradicted ADR trigger table) verified against the reviewed sources and resolved in D3/D6 and §11 respectively.
**Risks:** The acceptance-probability, response-delay, decline-friction, and timeout magnitudes (DQ-1–DQ-3) are provisional by design (prototype calibration territory, consistent with every other ADR-18/ADR-20 magnitude); if the reviewer wants the full ADR-18 D5 weighted composition now rather than the relationship-only subset, that requires either scope-expanding roster colonists' state (explicitly out of scope for this slice) or a documented exception — flagged here rather than decided unilaterally.
**Follow-up Tasks:** Write the §11 candidate ADR (expected ADR-21 — "Social Offer State Storage") after design approval, through the architecture workflow, before any implementation begins. No other follow-ups beyond what Issue #120 already tracks.

**Not committed** per instruction — this is a design artifact only; no code in `prototype/src` is created or modified by this task.
