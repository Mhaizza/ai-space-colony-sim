// D-199-IMPLEMENT-R2 §1-3/4: lockstep run of the new rule (A) against the same code with the hold off (B).
// Every tick: compares the whole state except the two logs, plus the records each side appended to them.
// At the first difference: checks the ADR-30 hold conditions from the shared previous state itself.
// Use (from <wt>/prototype): bun ../_evidence-199-impl/rc-diverge.script.ts <g|j|p3b|s170>
import { mock } from "bun:test";
import { createHash } from "node:crypto";
import * as decide from "../prototype/src/decision/decide.js";
import { NEED_TUNING, RELATIONSHIP_TUNING } from "../prototype/src/config/tuning.js";
import { applyInteraction, type RelationshipStore } from "../prototype/src/colonist/relationships.js";
import { serialize } from "../prototype/src/core/serialization.js";

const real = { ...decide };
let holdOn = true;
let holdCalls = 0; // calls in the A run where the hold changed the answer
mock.module("../prototype/src/decision/decide.js", () => ({
  ...real,
  suspensionResolves: (...args: Parameters<typeof real.suspensionResolves>) => {
    const [, , suspended, candidates, skills, snapshot] = args;
    const d2 = !real.outranksActionably(candidates, suspended.tier, skills, snapshot);
    if (!holdOn) return d2;
    const answer = real.suspensionResolves(...args);
    if (answer !== d2) holdCalls++;
    return answer;
  },
}));

const { tick } = await import("../prototype/src/simulation/tick.js");
const { createInitialState } = await import("../prototype/src/simulation/run.js");
const { createColonyState } = await import("../prototype/src/testing/colonyFixture.js");

type State = ReturnType<typeof createInitialState>;
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const say = (o: object) => console.log(JSON.stringify(o));

function confrontedPair(seed: number, pre: number, c1Baseline?: number): State {
  const initial = createInitialState(seed, "c1", "Maya", [], [], [{ id: "c2", name: "Zeke", skills: [], baseTraits: [] }]);
  const before: RelationshipStore = {
    pairs: { c1: { c2: { pair: ["c1", "c2"], minTowardMaxAffinity: pre, maxTowardMinAffinity: pre, history: [], lastInteractionTick: 0 } } },
  };
  const relationships = applyInteraction(before, {
    colonistAId: "c1", colonistBId: "c2", tick: 0, changeSource: "directConflict", initiatorId: null, responderId: null, aTowardBDelta: -12, bTowardADelta: -12,
  }).store;
  const colonists = c1Baseline === undefined
    ? initial.colonists
    : initial.colonists.map((rt) => (rt.colonist.identity.id !== "c1" ? rt : { ...rt, relationshipAffinityBaselines: { c2: c1Baseline } }));
  return { ...initial, relationships, colonists };
}

const roster = [{ id: "c2", name: "Zeke", skills: [], baseTraits: [] }, { id: "c3", name: "Ana", skills: [], baseTraits: [] }];
const CASES = {
  g: { initial: () => confrontedPair(5, -88), ticks: 4000, other: "c2" },
  j: { initial: () => confrontedPair(11, -40, -52), ticks: 3000, other: "c2" },
  p3b: { initial: () => createColonyState(1, 8), ticks: 14400, other: null },
  s170: { initial: () => createInitialState(26, "c1", "Maya", [], [], roster), ticks: 6720, other: "c3" },
} as const;

const name = process.argv[2] as keyof typeof CASES;
const cfg = CASES[name];
const core = (s: State) => {
  const { eventLog: _e, decisionLog: _d, ...rest } = s;
  return JSON.stringify(rest);
};
const step = (s: State, on: boolean) => {
  holdOn = on;
  return tick(s, 1);
};

let a: State = cfg.initial();
let b: State = cfg.initial();
if (serialize(a) !== serialize(b)) throw new Error("initial states differ");
let prev = a;
let divergedAt = 0;
let at: { a: ReturnType<typeof tick>; b: ReturnType<typeof tick> } | null = null;
for (let t = 1; t <= cfg.ticks; t++) {
  const ra = step(a, true);
  const rb = step(b, false);
  const same =
    core(ra.state) === core(rb.state) &&
    JSON.stringify(ra.state.eventLog.slice(a.eventLog.length)) === JSON.stringify(rb.state.eventLog.slice(b.eventLog.length)) &&
    JSON.stringify(ra.state.decisionLog.slice(a.decisionLog.length)) === JSON.stringify(rb.state.decisionLog.slice(b.decisionLog.length)) &&
    JSON.stringify(ra.events) === JSON.stringify(rb.events);
  if (!same) {
    divergedAt = t;
    prev = a;
    const sa = serialize(a);
    const sb = serialize(b);
    say({ case: name, firstDifferentTick: t, previousStateByteEqual: sa === sb, previousStateSha256: sha(sa), previousStateBytes: Buffer.byteLength(sa), holdChangedAnswerCallsInA: holdCalls });
    at = { a: ra, b: rb };
    a = ra.state;
    b = rb.state;
    break;
  }
  if (holdCalls !== 0) throw new Error(`hold changed an answer at tick ${t} without a state difference`);
  a = ra.state;
  b = rb.state;
}
if (at === null) {
  say({ case: name, firstDifferentTick: null });
  process.exit(0);
}

// Which parts differ on that tick.
const keys = Object.keys(at.a.state) as (keyof State)[];
say({
  stateKeysDifferent: keys.filter((k) => JSON.stringify(at!.a.state[k]) !== JSON.stringify(at!.b.state[k])),
  eventsOnlyA: at.a.events.map((e) => JSON.stringify(e)).filter((e) => !at!.b.events.map((x) => JSON.stringify(x)).includes(e)),
  eventsOnlyB: at.b.events.map((e) => JSON.stringify(e)).filter((e) => !at!.a.events.map((x) => JSON.stringify(x)).includes(e)),
  worldA: at.a.state.world.foodStock, worldB: at.b.state.world.foodStock,
});

prev.colonists.forEach((p, i) => {
  const x = at!.a.state.colonists[i]!;
  const y = at!.b.state.colonists[i]!;
  if (JSON.stringify(x) === JSON.stringify(y)) return;
  const goal = p.colonist.currentGoal;
  const need = goal?.relatedNeed as keyof typeof NEED_TUNING | undefined;
  const conditions = {
    previousGoalIsCriticalNeed: goal?.source === "criticalNeed",
    previousGoalActive: goal?.status === "active",
    previousExecutionInProgress: p.execution?.status === "inProgress",
    executionGoalKeyMatches: p.execution !== null && p.execution.goalKey === goal?.key,
    hasSuspendedGoal: p.colonist.suspendedGoal !== null,
    aKeepsSameGoal: x.colonist.currentGoal?.key === goal?.key && x.colonist.currentGoal?.adoptedAtTick === goal?.adoptedAtTick,
    bResumedSuspendedGoal: y.colonist.suspendedGoal === null && y.colonist.currentGoal?.key === p.colonist.suspendedGoal?.key,
    needNotYetSatisfied: need !== undefined && x.colonist.needs[need].level < NEED_TUNING[need].satisfactionPoint,
  };
  say({
    colonist: p.colonist.identity.id,
    previousGoal: goal?.key ?? null,
    suspendedGoal: p.colonist.suspendedGoal?.key ?? null,
    need,
    needLevelPrevious: need === undefined ? null : p.colonist.needs[need].level,
    needLevelA: need === undefined ? null : x.colonist.needs[need].level,
    needLevelB: need === undefined ? null : y.colonist.needs[need].level,
    criticalThreshold: need === undefined ? null : NEED_TUNING[need].criticalThreshold,
    satisfactionPoint: need === undefined ? null : NEED_TUNING[need].satisfactionPoint,
    conditions,
    allHoldConditionsMet: Object.values(conditions).every(Boolean),
    fieldsDifferent: Object.keys(x).filter((k) => JSON.stringify((x as never)[k]) !== JSON.stringify((y as never)[k])),
    colonistFieldsDifferent: Object.keys(x.colonist).filter((k) => JSON.stringify((x.colonist as never)[k]) !== JSON.stringify((y.colonist as never)[k])),
  });
});

// §1-4: how the difference reaches the failing assertion. Continue both to the case's horizon.
if (cfg.other !== null) {
  const other = cfg.other;
  for (const [label, on, from] of [["A-hold", true, a], ["B-d2", false, b]] as const) {
    let s: State = from;
    let last = prev.relationships.pairs.c1?.[other]?.lastInteractionTick ?? null;
    let recoveredAt: number | null = null;
    const interactions: [number, number, number][] = []; // [tick, c1 toward other, affinity change]
    let aff = prev.relationships.pairs.c1?.[other]?.minTowardMaxAffinity ?? 0;
    for (;;) {
      const pair = s.relationships.pairs.c1?.[other];
      if (pair) {
        if (pair.lastInteractionTick !== last) interactions.push([s.clock.tick, pair.minTowardMaxAffinity, pair.minTowardMaxAffinity - aff]);
        last = pair.lastInteractionTick;
        aff = pair.minTowardMaxAffinity;
        const cap = RELATIONSHIP_TUNING.coolOffCapAffinity;
        if (recoveredAt === null && pair.minTowardMaxAffinity >= cap && pair.maxTowardMinAffinity >= cap) recoveredAt = s.clock.tick;
      }
      if (s.clock.tick >= cfg.ticks) break;
      s = step(s, on).state;
    }
    const c1 = s.colonists.find((c) => c.colonist.identity.id === "c1")!;
    say({
      run: label,
      horizon: cfg.ticks,
      finalC1Affinity: aff,
      recoveredAtOrAfterDivergence: recoveredAt,
      interactionTicksFromDivergence: interactions.length,
      positiveInteractions: interactions.filter((r) => r[2] > 0).length,
      interactionsAfterRecovery: recoveredAt === null ? 0 : interactions.filter((r) => r[0] > recoveredAt!).length,
      relationalMemories: c1.colonist.memory.filter((m) => m.type === "relational").map((m) => (m.type === "relational" ? [m.context.otherId, m.context.direction, m.formedAtTick] : [])),
      interactions: interactions.slice(-12),
    });
  }
}
say({ divergedAt, done: true });
