// D-199-IMPLEMENT — combined measurement for one config. One script for the base and the new code: (v2: hold bound reads satisfactionPoint; v1 wrote null bounds)
// only the <label> argument differs. Read-only use of prototype/src; writes nothing; one JSON line.
//   - Gate C2 harness: same loop, constants and keys as _evidence-199/c2-harness-r3-post196.script.ts
//   - design §5.2 / Appendix A per-day table, blockCrit split by emitter
//   - design §5.3 per-colonist observer, hold intervals (F3), Q4 work time
// The hold condition is computed here from state; no function added by #199 is imported.
// Run from <wt>/prototype:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-199-impl/measure.script.ts c2 <colonists> <days> <seed> <label>
import { createHash } from "node:crypto";
import { BASE_TICKS_PER_STEP, TICKS_PER_DAY, type NeedId } from "../prototype/src/config/constants.ts";
import { CONFLICT_TUNING, NEED_TUNING, RELATIONSHIP_TUNING } from "../prototype/src/config/tuning.ts";
import { decayNeeds, isSatisfied } from "../prototype/src/colonist/needs.ts";
import { coolOffAnchor } from "../prototype/src/colonist/relationships.ts";
import { serialize } from "../prototype/src/core/serialization.ts";
import { tick, type ColonistRuntime, type SimulationState } from "../prototype/src/simulation/tick.ts";
import { isTaskComplete, resolveTask } from "../prototype/src/task/tasks.ts";
import { createColonyState } from "../prototype/src/testing/colonyFixture.ts";
import { periodAt } from "../prototype/src/world/policy.ts";
import { buildSnapshot } from "../prototype/src/world/snapshot.ts";
import { createClassifier, type ClassifierPair } from "../_evidence-199/c2-classifier.ts";

const argv = process.argv;
const at = argv.findIndex((a) => a === "c2");
if (at < 0) throw new Error("usage: c2 <colonists> <days> <seed> <label>");
const [colonists, days, seed] = argv.slice(at + 1, at + 4).map(Number);
const label = argv[at + 4];
if (!label) throw new Error("usage: c2 <colonists> <days> <seed> <label>");

const HOSTILE = -40;
const W = CONFLICT_TUNING.confrontationRefractoryTicks;
const Q = RELATIONSHIP_TUNING.coolOffDelayTicks;
const r = RELATIONSHIP_TUNING.coolOffPerTick;
const M4_WINDOW = Q + 60 / r;
const EPS = 1e-9;
const cls = createClassifier({ W, M4_WINDOW, HOSTILE, EPS });

const perDay = Array.from({ length: days }, (_, i) => ({
  day: i + 1, confrontations: 0, offersCreated: 0, offersAccepted: 0, offersDeclinedFriction: 0, offersDeclinedNoFriction: 0,
  offersExpired: 0, offersExpiredInitiatorSuspendedSameOffer: 0, offersCancelled: 0, hostileEntries: 0, hostileEntriesNoNegEvent: 0,
}));
const table = Array.from({ length: days }, (_, i) => ({
  day: i + 1, decisions: 0, hpcWork: 0, hpcOther: 0, resumedWork: 0, resumedOther: 0, critHunger: 0, critRest: 0,
  commitCritHunger: 0, commitCritRest: 0, commitWork: 0, complEat: 0, complRest: 0, completions: 0, blockages: 0, overflows: 0,
  blockCrit: 0, blockCritDecision: 0, blockCritResume: 0, blockCritRunning: 0,
}));

// ---- per-colonist observer ----
type CritSlot = { key: string; needId: NeedId; adoptedAt: number; levelAtAdoption: number; bound: number; held: boolean };
const lastAdoption = new Map<string, { tick: number; key: string }>();
const backToBack: Record<string, number> = {};
const critSlot = new Map<string, CritSlot>();
const leftWhileActive: Record<string, number> = {};
const interruptedByTrigger2: Record<string, number> = {};
let adoptions = 0;
type Interval = { colonist: string; key: string; adoptedAt: number; end: number; length: number; bound: number; levelAtAdoption: number; reason: string };
const holds: Interval[] = [];
const openHold = new Map<string, CritSlot>();
const bump = (rec: Record<string, number>, k: string): void => { rec[k] = (rec[k] ?? 0) + 1; };

// ---- Q4 work time, by shift day (tick t belongs to shift floor(t / TICKS_PER_DAY)) ----
const shifts = Array.from({ length: days }, (_, i) =>
  Array.from({ length: colonists }, () => ({ day: i + 1, possible: 0, work: 0, critEat: 0, critRest: 0, otherEat: 0, otherRest: 0 })));

const holdsFromState = (rt: ColonistRuntime): boolean => {
  const g = rt.colonist.currentGoal;
  return rt.colonist.suspendedGoal !== null && g !== null && g.source === "criticalNeed" && g.status === "active" &&
    rt.execution !== null && rt.execution.status === "inProgress" && rt.execution.goalKey === g.key;
};

function observe(before: SimulationState, after: SimulationState): void {
  const t = after.clock.tick;
  const snapshot = buildSnapshot(after.clock, before.policy, before.world, []);
  const isWorkTick = periodAt(after.policy, t % TICKS_PER_DAY) === "work";
  const shift = Math.floor(t / TICKS_PER_DAY);
  for (let c = 0; c < after.colonists.length; c++) {
    const a = after.colonists[c];
    const id = a.colonist.identity.id;
    const b = before.colonists.find((x) => x.colonist.identity.id === id)!;
    const traits = b.colonist.identity.baseTraits;
    const decayed = decayNeeds(b.colonist.needs, BASE_TICKS_PER_STEP, traits);
    const bg = b.colonist.currentGoal;
    const ag = a.colonist.currentGoal;
    const sameCurrent = bg !== null && ag !== null && bg.key === ag.key && bg.adoptedAtTick === ag.adoptedAtTick;

    // How did a critical-need goal that was active in the current slot leave it?
    let left: string | null = null;
    if (bg !== null && bg.source === "criticalNeed" && bg.status === "active" && !sameCurrent) {
      const exec = b.execution;
      const running = exec !== null && exec.status === "inProgress";
      if (running && isTaskComplete(exec.taskId, (n) => isSatisfied(n, decayed[n].level), snapshot)) left = "completion";
      else if (running && resolveTask(bg, b.colonist.identity.skills, snapshot).kind === "blocked") left = "blockage";
      else if (a.colonist.suspendedGoal !== null && a.colonist.suspendedGoal.key === bg.key && a.colonist.suspendedGoal.adoptedAtTick === bg.adoptedAtTick) {
        left = "trigger2";
        bump(interruptedByTrigger2, bg.key);
      } else {
        left = "leftWhileActive";
        bump(leftWhileActive, bg.key);
      }
    } else if (bg !== null && sameCurrent && bg.source === "criticalNeed" && bg.status === "active" && ag!.status === "blocked") {
      left = "blockage";
    }

    // Close a hold interval.
    const open = openHold.get(id);
    if (open !== undefined) {
      const still = holdsFromState(a) && ag!.key === open.key && ag!.adoptedAtTick === open.adoptedAt;
      if (!still) {
        const reason = left ?? (sameCurrent && a.colonist.suspendedGoal === null ? "suspensionGone" : "other");
        holds.push({ colonist: id, key: open.key, adoptedAt: open.adoptedAt, end: t, length: t - open.adoptedAt, bound: open.bound, levelAtAdoption: open.levelAtAdoption, reason });
        openHold.delete(id);
      }
    }

    // New commitment this tick.
    if (ag !== null && ag.adoptedAtTick === t) {
      adoptions++;
      const prev = lastAdoption.get(id);
      if (prev !== undefined && prev.tick === t - 1) bump(backToBack, `${prev.key} -> ${ag.key}`);
      lastAdoption.set(id, { tick: t, key: ag.key });
      if (ag.source === "criticalNeed") {
        const needId = ag.key.split(":")[1] as NeedId;
        const level = decayed[needId].level;
        const half = { ...b.colonist.needs, [needId]: { ...b.colonist.needs[needId], level: 0.5 } };
        const decayRate = 0.5 - decayNeeds(half, 1, traits)[needId].level;
        const bound = Math.ceil((NEED_TUNING[needId].satisfactionPoint - level) / (NEED_TUNING[needId].restorePerTick - decayRate));
        if (!Number.isFinite(bound) || bound <= 0) throw new Error(`bad hold bound for ${needId} @${t}: ${bound}`);
        critSlot.set(id, { key: ag.key, needId, adoptedAt: t, levelAtAdoption: level, bound, held: false });
      }
    }

    // Open a hold interval.
    if (holdsFromState(a) && !openHold.has(id)) {
      const slot = critSlot.get(id);
      if (slot !== undefined && slot.key === ag!.key && slot.adoptedAt === ag!.adoptedAtTick) openHold.set(id, slot);
      else throw new Error(`hold without a recorded adoption for ${id} @${t}`);
    }

    if (isWorkTick && shift < days) {
      const s = shifts[shift][c];
      s.possible++;
      const exec = a.execution;
      if (exec !== null && exec.status === "inProgress") {
        const critical = ag !== null && ag.source === "criticalNeed";
        if (exec.taskId === "workAtWorkstation") s.work++;
        else if (exec.taskId === "eatAtFoodStation") critical ? s.critEat++ : s.otherEat++;
        else if (exec.taskId === "restAtBunk") critical ? s.critRest++ : s.otherRest++;
      }
    }
  }
}

let state: SimulationState = createColonyState(seed, colonists);
const t0 = Date.now();
let crashed: string | null = null;
let foodOutTick: number | null = null;
try {
  for (let i = 0; i < days * TICKS_PER_DAY; i++) {
    const before = state;
    const res = tick(state, BASE_TICKS_PER_STEP);
    state = res.state;
    const t = state.clock.tick;
    const di = Math.min(days - 1, Math.floor((t - 1) / TICKS_PER_DAY));
    const d = perDay[di];
    if (foodOutTick === null && state.world.foodStock === 0) foodOutTick = t;
    const recs: ClassifierPair[] = [];
    for (const inner of Object.values(state.relationships.pairs)) for (const rec of Object.values(inner)) {
      recs.push({ pair: rec.pair, minTowardMaxAffinity: rec.minTowardMaxAffinity, maxTowardMinAffinity: rec.maxTowardMinAffinity, anchor: coolOffAnchor(rec) });
    }
    const n = cls.step(t, res.events, recs);
    d.confrontations += n.confrontations; d.offersCreated += n.offersCreated; d.offersAccepted += n.offersAccepted;
    d.offersDeclinedFriction += n.offersDeclinedFriction; d.offersDeclinedNoFriction += n.offersDeclinedNoFriction;
    d.offersExpired += n.offersExpired; d.offersCancelled += n.offersCancelled;
    d.hostileEntries += n.hostileEntries; d.hostileEntriesNoNegEvent += n.hostileEntriesNoNegEvent;
    for (const o of n.expiredOffers) {
      const rt = before.colonists.find((c) => c.colonist.identity.id === o.initiatorId)!;
      const sg = rt.colonist.suspendedGoal;
      if (sg !== null && sg.relatedColonistId === o.responderId) d.offersExpiredInitiatorSuspendedSameOffer++;
    }

    const p = table[di];
    res.events.forEach((e, k) => {
      if (e.kind === "decision") {
        p.decisions++;
        if (e.outcome.kind === "commit") {
          const key = e.outcome.goal.key;
          if (key === "criticalNeed:hunger") p.commitCritHunger++; else if (key === "criticalNeed:rest") p.commitCritRest++; else if (key === "shiftAssignment:work") p.commitWork++;
        }
      } else if (e.kind === "higherPriorityCondition") { if (e.interruptedGoalKey === "shiftAssignment:work") p.hpcWork++; else p.hpcOther++; }
      else if (e.kind === "suspensionResolved") { if (e.goalKey === "shiftAssignment:work") p.resumedWork++; else p.resumedOther++; }
      else if (e.kind === "needThresholdCrossing" && e.severity === "critical") { if (e.needId === "hunger") p.critHunger++; else if (e.needId === "rest") p.critRest++; }
      else if (e.kind === "completion") { p.completions++; if (e.goalKey.startsWith("criticalNeed:hunger") || e.taskId === "eatAtFoodStation") p.complEat++; if (e.taskId === "restAtBunk") p.complRest++; }
      else if (e.kind === "suspensionOverflow") p.overflows++;
      else if (e.kind === "blockage") {
        p.blockages++;
        if (e.goalKey.startsWith("criticalNeed:")) {
          p.blockCrit++;
          // Three emitters (Appendix A): a running goal (Phase 4: followed by its executionAborted),
          // resume (preceded by executionAborted), a re-decision's blockedCandidates (preceded by decision).
          const next = res.events[k + 1];
          let j = k - 1;
          while (j >= 0 && res.events[j].kind === "blockage") j--;
          const prev = j >= 0 ? res.events[j].kind : null;
          if (next?.kind === "executionAborted" && next.goalKey === e.goalKey) p.blockCritRunning++;
          else if (prev === "decision") p.blockCritDecision++;
          else if (prev === "executionAborted" || prev === "taskResolution") p.blockCritResume++;
          else throw new Error(`unclassified blockage @${t}: preceded by ${String(prev)}`);
        }
      }
    });
    observe(before, state);
  }
} catch (err) {
  crashed = `${(err as Error).message} @tick ${state.clock.tick}`;
}

const R = cls.result();
const days3to14 = perDay.filter((x) => x.day >= 3 && x.day <= 14);
const M1 = days3to14.reduce((s, x) => s + x.confrontations, 0) / (days3to14.length * colonists);
const M1a = Math.max(...perDay.map((x) => x.confrontations / colonists));
let M5 = 0;
let hostileDirsEnd = 0;
for (const inner of Object.values(state.relationships.pairs)) for (const rec of Object.values(inner)) {
  if (rec.minTowardMaxAffinity === -100 || rec.maxTowardMinAffinity === -100) M5++;
  for (const a of [rec.minTowardMaxAffinity, rec.maxTowardMinAffinity]) if (a < HOSTILE) hostileDirsEnd++;
}
const save = serialize(state);
const sum = (f: (x: (typeof perDay)[number]) => number) => perDay.reduce((s, x) => s + f(x), 0);

const byNeed = (key: string) => {
  const list = holds.filter((h) => h.key === key);
  const open = [...openHold.values()].filter((o) => o.key === key).map((o) => ({ adoptedAt: o.adoptedAt, length: state.clock.tick - o.adoptedAt, bound: o.bound }));
  const reasons: Record<string, number> = {};
  for (const h of list) bump(reasons, h.reason);
  return {
    closed: list.length, reasons,
    maxLength: list.length === 0 ? null : Math.max(...list.map((h) => h.length)),
    longest: list.length === 0 ? null : list.reduce((m, h) => (h.length > m.length ? h : m)),
    maxBound: list.length === 0 ? null : Math.max(...list.map((h) => h.bound)),
    overBound: list.filter((h) => h.length > h.bound).length,
    worstLengthMinusBound: list.length === 0 ? null : Math.max(...list.map((h) => h.length - h.bound)),
    openAtEnd: open,
  };
};

const work = { fed: [] as { work: number; possible: number; critEat: number; critRest: number; otherEat: number; otherRest: number }[], transition: [] as typeof shifts[number], foodOut: [] as typeof shifts[number] };
shifts.forEach((row, s) => {
  const start = Math.max(1, s * TICKS_PER_DAY);
  const end = s * TICKS_PER_DAY + 479;
  const phase = foodOutTick === null || end < foodOutTick ? "fed" : start >= foodOutTick ? "foodOut" : "transition";
  (work[phase] as typeof shifts[number]).push(...row);
});
const workSummary = (rows: { work: number; possible: number; critEat: number; critRest: number; otherEat: number; otherRest: number }[]) => {
  if (rows.length === 0) return null;
  const total = (f: (x: (typeof rows)[number]) => number) => rows.reduce((s, x) => s + f(x), 0);
  return {
    colonistShifts: rows.length,
    meanWorkTicks: total((x) => x.work) / rows.length,
    meanPossible: total((x) => x.possible) / rows.length,
    meanCritEat: total((x) => x.critEat) / rows.length,
    meanCritRest: total((x) => x.critRest) / rows.length,
    meanOtherEat: total((x) => x.otherEat) / rows.length,
    meanOtherRest: total((x) => x.otherRest) / rows.length,
    minWorkTicks: Math.min(...rows.map((x) => x.work)),
    maxWorkTicks: Math.max(...rows.map((x) => x.work)),
  };
};

console.log(JSON.stringify({
  label, harness: "d199impl", colonists, seed, days, finalTick: state.clock.tick, crashed, foodOutTick,
  saveSha256: createHash("sha256").update(save).digest("hex"), wallMs: Date.now() - t0,
  constants: { W, Q, r, M4_WINDOW, hostileBelow: HOSTILE },
  C2: {
    M1_days3to14: M1, M1a_maxDay: M1a, M5_pairsAtMinus100: M5, M6_confrontations: R.confrontations,
    M2_harness_sameP_within_W: R.M2_sameP_within_W, M2_detail: R.M2_detail,
    M3_hostileEntries: R.M3_hostileEntries, M3_entriesWithoutNegEvent: R.M3_entriesWithoutNegEvent, M3_detail: R.M3_detail,
    M4_harness_pairDirTicksPastWindowNoNegEvent: R.M4_pairDirTicksPastWindowNoNegEvent, M4_harness_violations: R.M4_violations, M4_detail: R.M4_detail,
    M4b_firstOnPair: R.firstOnPair, M4b1: R.M4b1, M4b1_detail: R.M4b1_detail, M4b2: R.M4b2, M4b2_detail: R.M4b2_detail,
    M9_ran14DaysWithoutThrow: crashed === null && state.clock.tick === days * TICKS_PER_DAY,
    hostileDirectionsEnd: hostileDirsEnd,
  },
  offers: {
    created: sum((x) => x.offersCreated), accepted: sum((x) => x.offersAccepted), declinedFriction: sum((x) => x.offersDeclinedFriction),
    declinedNoFriction: sum((x) => x.offersDeclinedNoFriction), expired: sum((x) => x.offersExpired),
    expiredInitiatorSuspendedSameOffer: sum((x) => x.offersExpiredInitiatorSuspendedSameOffer), cancelled: sum((x) => x.offersCancelled),
  },
  observer: { adoptions, backToBack, criticalLeftSlotWhileActive: leftWhileActive, criticalInterruptedByTrigger2: interruptedByTrigger2 },
  holds: { hunger: byNeed("criticalNeed:hunger"), rest: byNeed("criticalNeed:rest") },
  workTime: { fed: workSummary(work.fed), transition: workSummary(work.transition), foodOut: workSummary(work.foodOut), perShiftPerColonist: shifts.map((row) => row.map((x) => [x.work, x.possible, x.critEat, x.critRest, x.otherEat, x.otherRest])) },
  table,
  perDay,
}));
