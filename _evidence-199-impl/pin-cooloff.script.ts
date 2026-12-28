// D-199-IMPLEMENT-R2 §2: seed search 1–50 for coolOff.tick.test.ts (g)+(i) and (j positive), and the separate M4c count.
// Each check below repeats one assertion of the test file, with the same fixture, start values and horizon.
// Use (from <wt>/prototype): bun ../_evidence-199-impl/pin-cooloff.script.ts <g|j> [fromSeed toSeed]
import { MEMORY_TUNING, RELATIONSHIP_TUNING } from "../prototype/src/config/tuning.js";
import { applyInteraction, type RelationshipStore } from "../prototype/src/colonist/relationships.js";
import { deserialize, serialize } from "../prototype/src/core/serialization.js";
import { createInitialState } from "../prototype/src/simulation/run.js";
import { tick, type SimulationState } from "../prototype/src/simulation/tick.js";

const CAP = RELATIONSHIP_TUNING.coolOffCapAffinity;
const SIGNIFICANCE = MEMORY_TUNING.relationshipChangeSignificance;
const Q = RELATIONSHIP_TUNING.coolOffDelayTicks;

function confrontedPair(seed: number, pre: number, c1Baseline?: number): SimulationState {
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

interface Sample {
  tick: number; c1ToC2: number; c2ToC1: number; lastInteractionTick: number | null;
  c1Baseline: number | undefined; c2Baseline: number | undefined; formed: ("c1" | "c2")[]; otherMemories: number;
}

function sample(state: SimulationState, formed: ("c1" | "c2")[], otherMemories: number): Sample {
  const pair = state.relationships.pairs.c1!.c2!;
  const rt = (id: string) => state.colonists.find((c) => c.colonist.identity.id === id)!;
  return {
    tick: state.clock.tick, c1ToC2: pair.minTowardMaxAffinity, c2ToC1: pair.maxTowardMinAffinity, lastInteractionTick: pair.lastInteractionTick,
    c1Baseline: rt("c1").relationshipAffinityBaselines.c2, c2Baseline: rt("c2").relationshipAffinityBaselines.c1, formed, otherMemories,
  };
}

function runSamples(state: SimulationState, ticks: number): { samples: Sample[]; final: SimulationState } {
  const samples: Sample[] = [sample(state, [], 0)];
  for (let i = 0; i < ticks; i++) {
    const result = tick(state, 1);
    state = result.state;
    const formed = result.events.flatMap((e) =>
      e.kind === "memoryFormed" && e.memoryType === "relational" ? [e.otherId === "c2" ? ("c1" as const) : ("c2" as const)] : [],
    );
    const other = result.events.filter((e) => e.kind === "memoryFormed" && e.memoryType !== "relational").length;
    samples.push(sample(state, formed, other));
  }
  return { samples, final: state };
}

function isCoolOffOnly(prev: Sample, cur: Sample): boolean {
  if (cur.lastInteractionTick !== prev.lastInteractionTick) return false;
  const moved = cur.c1ToC2 !== prev.c1ToC2 || cur.c2ToC1 !== prev.c2ToC1;
  return moved && (prev.c1ToC2 < CAP || prev.c2ToC1 < CAP) && cur.c1ToC2 >= prev.c1ToC2 && cur.c2ToC1 >= prev.c2ToC1;
}

function coolShare(prevAffinity: number, tickNumber: number, anchor: number): number {
  if (prevAffinity >= CAP || tickNumber - anchor < Q) return 0;
  return Math.min(CAP, prevAffinity + RELATIONSHIP_TUNING.coolOffPerTick) - prevAffinity;
}

function interactionMovement(samples: Sample[], from: number, to: number, view: "c1" | "c2", anchor = 0): number {
  let total = 0;
  for (let i = from + 1; i <= to; i++) {
    const prev = samples[i - 1]!;
    const cur = samples[i]!;
    if (cur.lastInteractionTick === prev.lastInteractionTick) continue;
    const before = view === "c1" ? prev.c1ToC2 : prev.c2ToC1;
    const after = view === "c1" ? cur.c1ToC2 : cur.c2ToC1;
    total += after - before - coolShare(before, cur.tick, anchor);
  }
  return total;
}

function checkG(seed: number) {
  const T0 = 4000;
  const fixture = confrontedPair(seed, -88);
  const { samples, final } = runSamples(fixture, T0);
  const failed: string[] = [];
  const need = (ok: boolean, name: string) => { if (!ok) failed.push(name); };

  // (g) 1 and M4c
  need(samples[0]!.c1ToC2 === -100, "g1.start=-100");
  let coolOffOnlyTicks = 0;
  let worstDrift = 0;
  let relationalOnCoolOff = 0;
  let otherOnCoolOff = 0;
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1]!;
    const cur = samples[i]!;
    if (!isCoolOffOnly(prev, cur)) continue;
    coolOffOnlyTicks++;
    relationalOnCoolOff += cur.formed.length;
    otherOnCoolOff += cur.otherMemories;
    if (prev.c1Baseline !== undefined) worstDrift = Math.max(worstDrift, Math.abs(cur.c1ToC2 - cur.c1Baseline! - (prev.c1ToC2 - prev.c1Baseline)));
    if (prev.c2Baseline !== undefined) worstDrift = Math.max(worstDrift, Math.abs(cur.c2ToC1 - cur.c2Baseline! - (prev.c2ToC1 - prev.c2Baseline)));
  }
  need(relationalOnCoolOff === 0, "g1.no-memory-on-cool-off-tick");
  need(coolOffOnlyTicks > 2900, "g1.coolOffOnly>2900");
  need(worstDrift < 1e-10, "g1.drift<1e-10");
  const recoveredAt = samples.findIndex((s) => s.c1ToC2 >= CAP && s.c2ToC1 >= CAP);
  need(recoveredAt >= 0, "g1.some-sample-both>=cap");
  const finalAffinity = final.relationships.pairs.c1!.c2!.minTowardMaxAffinity;
  need(finalAffinity > CAP, "g1.final>cap");
  need(samples.slice(0, recoveredAt).flatMap((s) => s.formed).length === 0, "g1.no-memory-before-recovery");

  // (g) 2
  if (recoveredAt > Q + 3000) {
    const start = samples[Q]!;
    const end = samples[recoveredAt]!;
    need(start.c1ToC2 - start.c1Baseline! === 0, "g2.c1-gap0-at-Q");
    need(start.c2ToC1 - start.c2Baseline! === 0, "g2.c2-gap0-at-Q");
    const c1Declines = interactionMovement(samples, Q, recoveredAt, "c1");
    const c2Declines = interactionMovement(samples, Q, recoveredAt, "c2");
    need(c1Declines < 0, "g2.c1Declines<0");
    need(Math.abs(end.c1ToC2 - end.c1Baseline! - c1Declines) < 1e-10, "g2.c1-gap=declines");
    need(Math.abs(end.c2ToC1 - end.c2Baseline! - c2Declines) < 1e-10, "g2.c2-gap=declines");
  } else need(false, "g2.recoveredAt>Q+3000");

  // (g) 3
  need(samples[0]!.c1Baseline === undefined && samples[0]!.c2Baseline === undefined, "g3.no-baseline-at-0");
  const first = samples.find((s) => s.c1Baseline !== undefined);
  need(first !== undefined && first.tick === Q && first.c1Baseline === first.c1ToC2 && first.c2Baseline === first.c2ToC1, "g3.first-sighting-at-Q");

  // (i)
  let state = fixture;
  for (let i = 0; i < 1500; i++) state = tick(state, 1).state;
  const mid = state.relationships.pairs.c1!.c2!.minTowardMaxAffinity;
  need(mid > -100 && mid < CAP, "i.partly-cooled-at-1500");
  const saved = serialize(state);
  let resumed = deserialize(saved);
  need(serialize(resumed) === saved, "i.round-trip");
  for (let i = 1500; i < T0; i++) resumed = tick(resumed, 1).state;
  need(serialize(resumed) === serialize(final), "i.byte-identical-final");

  console.log(JSON.stringify({
    case: "g", seed, pass: failed.length === 0, failed, coolOffOnlyTicks, maxDrift: worstDrift, recoveredAt, finalC1ToC2: finalAffinity,
    m4c: { ticksChecked: coolOffOnlyTicks, relationalMemoriesOnCoolOffTicks: relationalOnCoolOff, otherMemoryEventsOnCoolOffTicks: otherOnCoolOff, maxDrift: worstDrift },
    relationalMemoriesAnyTick: samples.flatMap((s) => (s.formed.length ? [[s.tick, ...s.formed]] : [])),
  }));
}

function checkJ(seed: number) {
  const { samples } = runSamples(confrontedPair(seed, -40, -52), 3000);
  const failed: string[] = [];
  const need = (ok: boolean, name: string) => { if (!ok) failed.push(name); };
  const formed = samples.find((s) => s.formed.includes("c1"));
  const capIndex = samples.findIndex((s) => s.c1ToC2 === CAP);
  need(formed !== undefined, "j.memory-formed-within-3000");
  need(capIndex >= 0, "j.reaches-cap-exactly");
  if (capIndex >= 0) {
    const declines = interactionMovement(samples, 0, capIndex, "c1");
    const atCap = samples[capIndex]!;
    need(declines < 0, "j.declines<0");
    need(Math.abs(atCap.c1ToC2 - atCap.c1Baseline! - (samples[0]!.c1ToC2 - -52) - declines) < 1e-10, "j.gap=declines");
  }
  if (formed !== undefined) {
    need(samples.slice(0, formed.tick).every((s) => Math.abs(s.c1ToC2 - s.c1Baseline!) < SIGNIFICANCE), "j.gap<15-before-formation");
    const prev = samples[formed.tick - 1]!;
    need(prev.c1ToC2 >= CAP, "j.prev>=cap");
    need(formed.c1ToC2 - prev.c1Baseline! >= SIGNIFICANCE, "j.movement>=15-on-formation");
    need(samples[formed.tick]!.lastInteractionTick === formed.tick, "j.interaction-on-formation-tick");
  }
  console.log(JSON.stringify({ case: "j", seed, pass: failed.length === 0, failed, formedTick: formed?.tick ?? null, capIndex, finalC1ToC2: samples[samples.length - 1]!.c1ToC2 }));
}

const mode = process.argv[2];
const from = Number(process.argv[3] ?? 1);
const to = Number(process.argv[4] ?? 50);
if (mode !== "g" && mode !== "j") throw new Error("mode must be g or j");
for (let seed = from; seed <= to; seed++) (mode === "g" ? checkG : checkJ)(seed);
