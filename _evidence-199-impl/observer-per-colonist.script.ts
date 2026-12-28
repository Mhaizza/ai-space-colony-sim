// D-199-IMPLEMENT-R2 — design §5.3 observer, reported PER COLONIST. Same detection logic as measure-v2.script.ts
// observe(), which printed colony-wide sums only. Read-only use of prototype/src; writes nothing; one JSON line.
// Base values come from the same commit with the ADR-30 hold off (rc-holdoff.preload.ts).
// Run from <wt>/prototype:
//   bun [--preload ../_evidence-199-impl/rc-holdoff.preload.ts] ../_evidence-199-impl/observer-per-colonist.script.ts obs <colonists> <days> <seed> <label>
import { createHash } from "node:crypto";
import { BASE_TICKS_PER_STEP, TICKS_PER_DAY, type NeedId } from "../prototype/src/config/constants.ts";
import { NEED_TUNING } from "../prototype/src/config/tuning.ts";
import { decayNeeds, isSatisfied } from "../prototype/src/colonist/needs.ts";
import { serialize } from "../prototype/src/core/serialization.ts";
import { tick, type ColonistRuntime, type SimulationState } from "../prototype/src/simulation/tick.ts";
import { isTaskComplete, resolveTask } from "../prototype/src/task/tasks.ts";
import { createColonyState } from "../prototype/src/testing/colonyFixture.ts";
import { buildSnapshot } from "../prototype/src/world/snapshot.ts";

const argv = process.argv;
const at = argv.findIndex((a) => a === "obs");
if (at < 0) throw new Error("usage: obs <colonists> <days> <seed> <label>");
const [colonists, days, seed] = argv.slice(at + 1, at + 4).map(Number);
const label = argv[at + 4];
if (!label) throw new Error("usage: obs <colonists> <days> <seed> <label>");

type CritSlot = { key: string; needId: NeedId; adoptedAt: number; levelAtAdoption: number; bound: number };
type Interval = { colonist: string; key: string; adoptedAt: number; end: number; length: number; bound: number; levelAtAdoption: number; reason: string };
const bump = (rec: Record<string, number>, k: string): void => { rec[k] = (rec[k] ?? 0) + 1; };
const fresh = () => ({
  adoptions: 0,
  backToBack: {} as Record<string, number>, // §5.3 count (1): adoption on the tick after the same colonist's adoption
  criticalLeftSlotWhileActive: {} as Record<string, number>, // §5.3 count (2)
  criticalInterruptedByTrigger2: {} as Record<string, number>,
  supplementaryNotGate_switchTickAfterAdoption: {} as Record<string, number>, // adoption OR resume on that tick
  supplementaryNotGate_slotEmptiedTickAfterAdoption: {} as Record<string, number>,
});
const per = new Map<string, ReturnType<typeof fresh>>();
const lastAdoption = new Map<string, { tick: number; key: string }>();
const critSlot = new Map<string, CritSlot>();
const openHold = new Map<string, CritSlot>();
const holds: Interval[] = [];

const holdsFromState = (rt: ColonistRuntime): boolean => {
  const g = rt.colonist.currentGoal;
  return rt.colonist.suspendedGoal !== null && g !== null && g.source === "criticalNeed" && g.status === "active" &&
    rt.execution !== null && rt.execution.status === "inProgress" && rt.execution.goalKey === g.key;
};

function observe(before: SimulationState, after: SimulationState): void {
  const t = after.clock.tick;
  const snapshot = buildSnapshot(after.clock, before.policy, before.world, []);
  for (let c = 0; c < after.colonists.length; c++) {
    const a = after.colonists[c];
    const id = a.colonist.identity.id;
    const me = per.get(id)!;
    const b = before.colonists.find((x) => x.colonist.identity.id === id)!;
    const traits = b.colonist.identity.baseTraits;
    const decayed = decayNeeds(b.colonist.needs, BASE_TICKS_PER_STEP, traits);
    const bg = b.colonist.currentGoal;
    const ag = a.colonist.currentGoal;
    const sameCurrent = bg !== null && ag !== null && bg.key === ag.key && bg.adoptedAtTick === ag.adoptedAtTick;

    let left: string | null = null;
    if (bg !== null && bg.source === "criticalNeed" && bg.status === "active" && !sameCurrent) {
      const exec = b.execution;
      const running = exec !== null && exec.status === "inProgress";
      if (running && isTaskComplete(exec.taskId, (n) => isSatisfied(n, decayed[n].level), snapshot)) left = "completion";
      else if (running && resolveTask(bg, b.colonist.identity.skills, snapshot).kind === "blocked") left = "blockage";
      else if (a.colonist.suspendedGoal !== null && a.colonist.suspendedGoal.key === bg.key && a.colonist.suspendedGoal.adoptedAtTick === bg.adoptedAtTick) {
        left = "trigger2";
        bump(me.criticalInterruptedByTrigger2, bg.key);
      } else {
        left = "leftWhileActive";
        bump(me.criticalLeftSlotWhileActive, bg.key);
      }
    } else if (bg !== null && sameCurrent && bg.source === "criticalNeed" && bg.status === "active" && ag!.status === "blocked") {
      left = "blockage";
    }

    const open = openHold.get(id);
    if (open !== undefined) {
      const still = holdsFromState(a) && ag!.key === open.key && ag!.adoptedAtTick === open.adoptedAt;
      if (!still) {
        const reason = left ?? (sameCurrent && a.colonist.suspendedGoal === null ? "suspensionGone" : "other");
        holds.push({ colonist: id, key: open.key, adoptedAt: open.adoptedAt, end: t, length: t - open.adoptedAt, bound: open.bound, levelAtAdoption: open.levelAtAdoption, reason });
        openHold.delete(id);
      }
    }

    const prev = lastAdoption.get(id);
    if (prev !== undefined && prev.tick === t - 1 && !sameCurrent) {
      if (ag !== null) bump(me.supplementaryNotGate_switchTickAfterAdoption, `${prev.key} -> ${ag.key}`);
      else if (bg !== null) bump(me.supplementaryNotGate_slotEmptiedTickAfterAdoption, prev.key);
    }

    if (ag !== null && ag.adoptedAtTick === t) {
      me.adoptions++;
      if (prev !== undefined && prev.tick === t - 1) bump(me.backToBack, `${prev.key} -> ${ag.key}`);
      lastAdoption.set(id, { tick: t, key: ag.key });
      if (ag.source === "criticalNeed") {
        const needId = ag.key.split(":")[1] as NeedId;
        const level = decayed[needId].level;
        const half = { ...b.colonist.needs, [needId]: { ...b.colonist.needs[needId], level: 0.5 } };
        const decayRate = 0.5 - decayNeeds(half, 1, traits)[needId].level;
        const bound = Math.ceil((NEED_TUNING[needId].satisfactionPoint - level) / (NEED_TUNING[needId].restorePerTick - decayRate));
        if (!Number.isFinite(bound) || bound <= 0) throw new Error(`bad hold bound for ${needId} @${t}: ${bound}`);
        critSlot.set(id, { key: ag.key, needId, adoptedAt: t, levelAtAdoption: level, bound });
      }
    }

    if (holdsFromState(a) && !openHold.has(id)) {
      const slot = critSlot.get(id);
      if (slot !== undefined && slot.key === ag!.key && slot.adoptedAt === ag!.adoptedAtTick) openHold.set(id, slot);
      else throw new Error(`hold without a recorded adoption for ${id} @${t}`);
    }
  }
}

let state: SimulationState = createColonyState(seed, colonists);
for (const rt of state.colonists) per.set(rt.colonist.identity.id, fresh());
let commitDecisions = 0;
let crashed: string | null = null;
try {
  for (let i = 0; i < days * TICKS_PER_DAY; i++) {
    const before = state;
    const res = tick(state, BASE_TICKS_PER_STEP);
    state = res.state;
    for (const e of res.events) if (e.kind === "decision" && e.outcome.kind === "commit") commitDecisions++;
    observe(before, state);
  }
} catch (err) {
  crashed = `${(err as Error).message} @tick ${state.clock.tick}`;
}

const holdSummary = (id: string, key: string) => {
  const list = holds.filter((h) => h.colonist === id && h.key === key);
  const reasons: Record<string, number> = {};
  for (const h of list) bump(reasons, h.reason);
  const o = openHold.get(id);
  return {
    closed: list.length,
    reasons,
    maxLength: list.length === 0 ? null : Math.max(...list.map((h) => h.length)),
    longest: list.length === 0 ? null : list.reduce((m, h) => (h.length > m.length ? h : m)),
    maxBound: list.length === 0 ? null : Math.max(...list.map((h) => h.bound)),
    overBound: list.filter((h) => h.length > h.bound).length,
    worstLengthMinusBound: list.length === 0 ? null : Math.max(...list.map((h) => h.length - h.bound)),
    openAtEnd: o !== undefined && o.key === key ? [{ adoptedAt: o.adoptedAt, length: state.clock.tick - o.adoptedAt, bound: o.bound }] : [],
  };
};

console.log(JSON.stringify({
  label, harness: "d199-observer-per-colonist", colonists, seed, days, finalTick: state.clock.tick, crashed,
  saveSha256: createHash("sha256").update(serialize(state)).digest("hex"),
  commitDecisions,
  perColonist: [...per.entries()].map(([id, v]) => ({
    colonist: id, ...v, holds: { hunger: holdSummary(id, "criticalNeed:hunger"), rest: holdSummary(id, "criticalNeed:rest") },
  })),
}));
