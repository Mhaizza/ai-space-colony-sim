// D-199-IMPLEMENT-R2 §4: #170 scene search, route (a) of design/blocked-candidate-interruption.md §6.3:
// a positive interaction-formed relational memory that flips a later choice toward the remembered colonist.
// Every check repeats what main.test.ts asserts for the scene. Default roster and tuning, 14 days, nothing authored.
// Per seed: every positive formation in order, and for each the first later decision that qualifies.
// Use (from <wt>/prototype): bun ../_evidence-199-impl/pin-170.script.ts <seed|from-to> [stop-at-first]
import { MEMORY_TUNING, RELATIONSHIP_TUNING } from "../prototype/src/config/tuning.js";
import { TICKS_PER_DAY } from "../prototype/src/config/constants.js";
import { continueRun } from "../prototype/src/main.js";
import { createInitialState, run } from "../prototype/src/simulation/run.js";
import { deserialize, serialize } from "../prototype/src/core/serialization.js";
import { pairView, perspective } from "../prototype/src/colonist/relationships.js";
import { tick, type SimulationState } from "../prototype/src/simulation/tick.js";
import type { MemoryEntry } from "../prototype/src/colonist/memory.js";
import { verifyReplay } from "../prototype/src/replay/replay.js";

const roster = [
  { id: "c2", name: "Zeke", skills: [] as string[], baseTraits: [] as const },
  { id: "c3", name: "Ana", skills: [] as string[], baseTraits: [] as const },
];
const IDS = ["c1", "c2", "c3"];
const END = 14 * TICKS_PER_DAY;
const say = (o: object) => console.log(JSON.stringify(o));
const runtime = (s: SimulationState, id: string) => s.colonists.find((c) => c.colonist.identity.id === id)!;
const pool = (s: SimulationState, id: string) => runtime(s, id).colonist.memory;
const without = (s: SimulationState, owner: string, memoryId: number): SimulationState => ({
  ...s,
  colonists: s.colonists.map((c) =>
    c.colonist.identity.id !== owner ? c : { ...c, colonist: { ...c.colonist, memory: c.colonist.memory.filter((m) => m.id !== memoryId) } },
  ),
});

interface Formation { tick: number; owner: string; other: string; direction: string }

/** Requirement 1 as the test states it: tick by tick from the start to the formation tick. */
function requirement1(initial: SimulationState, f: Formation, earlier: Formation[]): { failed: string | null; atFormation: SimulationState; target?: MemoryEntry } {
  const isTarget = (m: MemoryEntry) => m.type === "relational" && m.context.otherId === f.other && m.formedAtTick === f.tick;
  let state = initial;
  let total = 0;
  let failed: string | null = null;
  const fail = (why: string) => { failed ??= why; };
  if (earlier.some((e) => e.owner === f.owner && e.other === f.other && e.tick < f.tick)) fail("r1.earlier-relational-memory-about-other");
  for (let t = 1; t <= f.tick; t++) {
    const before = perspective(state.relationships, f.owner, f.other).affinity;
    const lastBefore = pairView(state.relationships, f.owner, f.other).lastInteractionTick;
    state = tick(state, 1).state;
    const after = perspective(state.relationships, f.owner, f.other).affinity;
    if (after === before) continue;
    total += after - before;
    if (before < RELATIONSHIP_TUNING.coolOffCapAffinity) fail(`r1.cool-off-share@${t}`);
    if (pairView(state.relationships, f.owner, f.other).lastInteractionTick !== t) fail(`r1.movement-without-interaction@${t}`);
    if (lastBefore !== null && t - lastBefore >= RELATIONSHIP_TUNING.atrophyGraceTicks) fail(`r1.atrophy-gap@${t}`);
  }
  const targets = pool(state, f.owner).filter(isTarget);
  if (targets.length !== 1) fail("r1.memory-not-exactly-one");
  if (pairView(state.relationships, f.owner, f.other).lastInteractionTick !== f.tick) fail("r1.no-interaction-on-formation-tick");
  if (total < MEMORY_TUNING.relationshipChangeSignificance) fail(`r1.total<15(${total})`);
  const affinity = perspective(state.relationships, f.owner, f.other).affinity;
  if (Math.abs(affinity - total) >= 5e-10) fail("r1.affinity!=total");
  if (runtime(state, f.owner).relationshipAffinityBaselines[f.other] !== affinity) fail("r1.baseline!=affinity");
  return { failed, atFormation: state, ...(targets[0] ? { target: targets[0] } : {}) };
}

/** Requirements 2, 3 and the no −0 replay test at one decision tick. Returns the list of failed checks. */
function atDecision(f: Formation, atFormation: SimulationState, target: MemoryEntry, before: SimulationState) {
  const failed: string[] = [];
  const decisionTick = before.clock.tick + 1;
  const withMemory = run(before, 1).finalState;
  const withoutMemory = run(without(before, f.owner, target.id), 1).finalState;
  const start = before.decisionLog.length;
  const a = withMemory.decisionLog.slice(start);
  const b = withoutMemory.decisionLog.slice(start);
  const diverging = a.map((r, i) => [r, b[i]!] as const).filter(([ra, rb]) => JSON.stringify(ra) !== JSON.stringify(rb));
  if (JSON.stringify(a.map((r) => r.tick)) !== JSON.stringify(b.map((r) => r.tick))) failed.push("r2.row-ticks-differ");
  if (diverging.length !== 1) return { flip: false, failed: [`r2.diverging-rows=${diverging.length}`] };
  const [ra, rb] = diverging[0]!;
  if (ra.tick !== decisionTick || ra.outcome.kind !== "commit" || rb.outcome.kind !== "commit") return { flip: false, failed: ["r2.not-commits-on-tick"] };
  const keyA = ra.outcome.goal.key;
  const keyB = rb.outcome.goal.key;
  const toward = `:${f.other}`;
  if (keyA === keyB || !keyA.endsWith(toward) || keyB.endsWith(toward)) return { flip: false, failed: [`r2.no-flip-toward-other(${keyA} / ${keyB})`] };
  const wbs = rb.outcome.composedWeights;
  if (JSON.stringify(ra.outcome.composedWeights.map((w) => w.key)) !== JSON.stringify(wbs.map((w) => w.key))) failed.push("r2.candidates-differ");
  if (JSON.stringify(ra.outcome.draws.map((d) => d.value)) !== JSON.stringify(rb.outcome.draws.map((d) => d.value))) failed.push("r2.draws-differ");
  ra.outcome.composedWeights.forEach((wa, i) => {
    const wb = wbs[i]!;
    const hit = wa.memoryContributions.find((c) => c.memoryId === target.id);
    if (wb.memoryContributions.some((c) => c.memoryId === target.id)) failed.push("r2.removed-memory-still-used");
    if (wa.key.endsWith(toward)) {
      if (!(hit !== undefined && hit.influence > 0 && wa.composed > wb.composed)) failed.push(`r2.no-positive-influence(${wa.key})`);
    } else if (hit !== undefined || wa.composed !== wb.composed) failed.push(`r2.other-candidate-changed(${wa.key})`);
  });

  // No −0: the faded negative memory is about a colonist that is not the remembered one.
  const third = f.owner !== "c2" && f.other !== "c2" ? "c2" : IDS.find((id) => id !== f.owner && id !== f.other)!;
  const owned = pool(before, f.owner);
  const faded: MemoryEntry = {
    id: owned.reduce((max, m) => Math.max(max, m.id), -1) + 1,
    type: "relational",
    context: { otherId: third, direction: "negative" },
    formedAtTick: decisionTick - 2000,
    impact: 0.2,
  };
  const keep = owned.filter((m) => m.id !== target.id);
  const injected: SimulationState = {
    ...before,
    colonists: before.colonists.map((c) =>
      c.colonist.identity.id !== f.owner ? c : { ...c, colonist: { ...c.colonist, memory: [...keep.slice(keep.length >= owned.length ? 1 : 0), target, faded].slice(-owned.length) } },
    ),
  };
  if (decisionTick - 2000 < 0) failed.push("minus0.decision-before-tick-2000");
  else {
    const final = run(injected, 1).finalState;
    const zero = final.decisionLog
      .slice(before.decisionLog.length)
      .flatMap((r) => (r.outcome.kind === "commit" ? r.outcome.composedWeights : []))
      .filter((w) => w.key.endsWith(`:${third}`))
      .flatMap((w) => w.memoryContributions)
      .filter((c) => c.memoryId === faded.id && c.influence === 0);
    if (zero.length === 0) failed.push("minus0.faded-memory-does-not-match");
    if (!zero.every((c) => Object.is(c.influence, 0))) failed.push("minus0.negative-zero");
    if (verifyReplay(injected, deserialize(serialize(final))).kind !== "match") failed.push("minus0.replay-diverges");
  }

  // Requirement 3.
  const span = decisionTick - f.tick;
  const continued = continueRun(serialize(atFormation), span);
  if (continued.save !== serialize(run(atFormation, span).finalState)) failed.push("r3.save-load-differs");
  if (continued.replay.kind !== "match") failed.push("r3.replay-diverges");
  if (continued.save !== serialize(withMemory)) failed.push("r3.not-the-same-choice");
  const reloaded = deserialize(continued.save).decisionLog.find((r) => r.seq === ra.seq);
  if (JSON.stringify(reloaded) !== JSON.stringify(ra)) failed.push("r3.reloaded-row-differs");
  return { flip: true, failed, keyWith: keyA, keyWithout: keyB, third };
}

function searchSeed(seed: number, stopAtFirst: boolean): boolean {
  const initial = createInitialState(seed, "c1", "Maya", [], [], roster);
  const formations: Formation[] = [];
  let state = initial;
  for (let t = 1; t <= END; t++) {
    const result = tick(state, 1);
    const prev = state;
    state = result.state;
    if (!result.events.some((e) => e.kind === "memoryFormed" && e.memoryType === "relational")) continue;
    for (const c of state.colonists) {
      const known = new Set(pool(prev, c.colonist.identity.id).map((m) => m.id));
      for (const m of c.colonist.memory) {
        if (m.type === "relational" && m.formedAtTick === state.clock.tick && !known.has(m.id)) {
          formations.push({ tick: t, owner: c.colonist.identity.id, other: m.context.otherId, direction: m.context.direction });
        }
      }
    }
  }
  const rows: object[] = [];
  let qualified = false;
  for (const f of formations) {
    if (f.direction !== "positive") {
      rows.push({ ...f, result: "not-positive (route a)" });
      continue;
    }
    const r1 = requirement1(initial, f, formations);
    if (r1.failed !== null || r1.target === undefined) {
      rows.push({ ...f, result: r1.failed });
      continue;
    }
    const target = r1.target;
    let s = r1.atFormation;
    let decisionsUsingMemory = 0;
    const rejected: Record<string, number> = {};
    let found: object | null = null;
    while (s.clock.tick < END && pool(s, f.owner).some((m) => m.id === target.id)) {
      const next = tick(s, 1).state;
      const uses = next.decisionLog
        .slice(s.decisionLog.length)
        .some((r) => r.outcome.kind === "commit" && r.outcome.composedWeights.some((w) => w.memoryContributions.some((c) => c.memoryId === target.id && c.influence > 0)));
      if (uses) {
        decisionsUsingMemory++;
        const d = atDecision(f, r1.atFormation, target, s);
        if (d.flip && d.failed.length === 0) {
          found = { decisionTick: s.clock.tick + 1, keyWith: d.keyWith, keyWithout: d.keyWithout, fadedMemoryAbout: d.third };
          break;
        }
        for (const why of d.failed) {
          const key = why.replace(/\(.*\)$/, "");
          rejected[key] = (rejected[key] ?? 0) + 1;
        }
      }
      s = next;
    }
    rows.push({ ...f, result: found === null ? "r1 ok, no qualifying decision" : "QUALIFIES", decisionsUsingMemory, rejected, ...(found ?? {}) });
    if (found !== null) {
      qualified = true;
      if (stopAtFirst) break;
    }
  }
  say({ seed, days: 14, qualified, positiveFormations: formations.filter((f) => f.direction === "positive").length, allFormations: formations.length, formations: rows });
  return qualified;
}

const [fromText, toText] = (process.argv[2] ?? "1-50").split("-");
const from = Number(fromText);
const to = Number(toText ?? fromText);
const stopAtFirst = process.argv[3] === "stop-at-first";
for (let seed = from; seed <= to; seed++) {
  if (searchSeed(seed, stopAtFirst) && stopAtFirst) break;
}
