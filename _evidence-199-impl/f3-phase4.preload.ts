// D-199-IMPLEMENT-R3 — F3 measured where design §6 defines it: at Phase 4, after completion/blockage, on the real arguments.
// Use (from <wt>/prototype): bun --preload ../_evidence-199-impl/f3-phase4.preload.ts ../_evidence-199-impl/measure-v2.script.ts c2 <n> 14 <seed> <label>
// No source file is changed or copied. Every wrapper calls the real function with the same arguments and returns its value.
// Records stay in memory; one JSON line is printed at process exit.
//
//   tick()                 tick.ts:614   sets the tick number and colonist order (tick.ts:649), checks the counts
//   generateCandidates()   tick.ts:826   Phase 4 call = structural snapshot (no nearby colonists), one per colonist in order;
//                                        Phase 5 (tick.ts:976) has a snapshot with nearby colonists and is ignored
//   outranksActionably()   tick.ts:831   real trigger 2
//   suspensionResolves()   tick.ts:853   H and O, on the arguments tick.ts passed
// Length of an interval = number of Phase-4 ticks on which its condition held (end - start; open: finalTick - start + 1).
import { mock } from "bun:test";
import { createHash } from "node:crypto";
import * as goalsModule from "../prototype/src/decision/goals.js";
import * as decideModule from "../prototype/src/decision/decide.js";
import * as serializationModule from "../prototype/src/core/serialization.ts";
import { NEED_TUNING } from "../prototype/src/config/tuning.ts";
import { decayNeeds } from "../prototype/src/colonist/needs.ts";

const realGoals = { ...goalsModule };
const realDecide = { ...decideModule };
const realSerialization = { ...serializationModule };

type Goal = NonNullable<Parameters<typeof realDecide.suspensionResolves>[0]>;
type Candidates = ReturnType<typeof realGoals.generateCandidates>;
type Outranker = { key: string; tier: number; sameNeed: boolean; ticks: number };
type Segment = {
  kind: "real" | "preStart" | "paused"; start: number; end: number; length: number; reason: string;
  suspendedKey: string; suspendedTier: number; outrankers: Outranker[];
};
type Hold = {
  colonist: string; key: string; needId: string; adoptedAt: number; levelAtAdoption: number; bound: number;
  firstHeld: number; endTick: number | null; endReason: string; segments: Segment[];
};

const holds: Hold[] = [];
const current = new Map<string, Hold>(); // colonist -> hold that has not ended
const adoption = new Map<string, { level: number; bound: number }>();
const calls = { tick: 0, generatePhase4: 0, generateOther: 0, outranksTrue: 0, outranksFalse: 0, resolvesTrue: 0, resolvesFalse: 0 };
const saves: { bytes: number; sha256: string }[] = [];
let failure: string | null = null;
let insideResolves = false;

type Seen =
  | { kind: "interrupted" }
  | { kind: "resolves"; goal: Goal | null; suspended: Goal; H: boolean; O: boolean; outrankers: Omit<Outranker, "ticks">[] };
type TickContext = { t: number; ids: string[]; snapshot: unknown; lists: Candidates[]; seen: Map<string, Seen>; hpc: number };
let ctx: TickContext | null = null;

function fail(message: string): never {
  failure ??= message;
  throw new Error(`f3-phase4: ${message}`);
}

// The colonist whose Phase 4 candidate list this is. It must be the list generated last (tick.ts:826 then 831/853).
function owner(candidates: unknown, where: string): string {
  if (ctx === null) fail(`${where} outside tick()`);
  const i = ctx.lists.indexOf(candidates as Candidates);
  if (i < 0 || i !== ctx.lists.length - 1) fail(`${where} @${ctx.t}: candidate list not found or not the latest (${i})`);
  return ctx.ids[i];
}

mock.module("../prototype/src/decision/goals.js", () => ({
  ...realGoals,
  generateCandidates: (...args: Parameters<typeof realGoals.generateCandidates>) => {
    const out = realGoals.generateCandidates(...args);
    const snapshot = args[0];
    if (ctx !== null && snapshot.nearbyColonists.length === 0) {
      if (ctx.snapshot === null) ctx.snapshot = snapshot;
      else if (ctx.snapshot !== snapshot) fail(`two structural snapshots @${ctx.t}`);
      ctx.lists.push(out);
      calls.generatePhase4++;
    } else calls.generateOther++;
    return out;
  },
}));

mock.module("../prototype/src/decision/decide.js", () => ({
  ...realDecide,
  outranksActionably: (...args: Parameters<typeof realDecide.outranksActionably>) => {
    const out = realDecide.outranksActionably(...args);
    // Bun redirects decide.ts's own call inside suspensionResolves (decide.ts:151) here too: that is not trigger 2.
    if (insideResolves) return out;
    const id = owner(args[0], "outranksActionably");
    if (out) {
      calls.outranksTrue++;
      if (ctx!.seen.has(id)) fail(`two Phase 4 decisions for ${id} @${ctx!.t}`);
      ctx!.seen.set(id, { kind: "interrupted" });
    } else calls.outranksFalse++;
    return out;
  },
  suspensionResolves: (...args: Parameters<typeof realDecide.suspensionResolves>) => {
    insideResolves = true;
    let out: boolean;
    try {
      out = realDecide.suspensionResolves(...args);
    } finally {
      insideResolves = false;
    }
    const [goal, execution, suspended, candidates, skills, snapshot] = args;
    const id = owner(candidates, "suspensionResolves");
    out ? calls.resolvesTrue++ : calls.resolvesFalse++;
    const H = goal !== null && goal.source === "criticalNeed" && goal.status === "active" &&
      execution !== null && execution.status === "inProgress" && execution.goalKey === goal.key;
    const O = realDecide.outranksActionably(candidates, suspended.tier, skills, snapshot);
    if (out !== (!H && !O)) fail(`suspensionResolves returned ${out} but H=${H} O=${O} for ${id} @${ctx!.t}`);
    const outrankers = O
      ? candidates.filter((c) => realDecide.outranksActionably([c], suspended.tier, skills, snapshot))
          .map((c) => ({ key: c.key, tier: c.tier, sameNeed: goal !== null && c.source === "criticalNeed" && c.relatedNeed === goal.relatedNeed }))
      : [];
    if (O && outrankers.length === 0) fail(`O true without an outranking candidate for ${id} @${ctx!.t}`);
    if (ctx!.seen.has(id)) fail(`two Phase 4 decisions for ${id} @${ctx!.t}`);
    ctx!.seen.set(id, { kind: "resolves", goal, suspended, H, O, outrankers });
    return out;
  },
}));

mock.module("../prototype/src/core/serialization.ts", () => ({
  ...realSerialization,
  serialize: (...args: Parameters<typeof realSerialization.serialize>) => {
    const out = realSerialization.serialize(...args);
    saves.push({ bytes: Buffer.byteLength(out, "utf8"), sha256: createHash("sha256").update(out).digest("hex") });
    return out;
  },
}));

const tickModule = await import("../prototype/src/simulation/tick.ts");
const realTick = { ...tickModule };
type State = Parameters<typeof realTick.tick>[0];

function openSegment(h: Hold, kind: Segment["kind"], t: number, s: Extract<Seen, { kind: "resolves" }>): Segment {
  const seg: Segment = { kind, start: t, end: -1, length: 0, reason: "open", suspendedKey: s.suspended.key, suspendedTier: s.suspended.tier, outrankers: [] };
  h.segments.push(seg);
  return seg;
}
const openOf = (h: Hold): Segment | undefined => {
  const last = h.segments[h.segments.length - 1];
  return last !== undefined && last.end < 0 ? last : undefined;
};
function closeSegment(seg: Segment, t: number, reason: string): void {
  seg.end = t; seg.length = t - seg.start; seg.reason = reason;
}
function endHold(id: string, h: Hold, t: number, reason: string): void {
  const seg = openOf(h);
  if (seg !== undefined) closeSegment(seg, t, reason);
  h.endTick = t; h.endReason = reason;
  current.delete(id);
}

function phase4(c: TickContext, before: State): void {
  const t = c.t;
  for (let i = 0; i < c.ids.length; i++) {
    const id = c.ids[i];
    const seen = c.seen.get(id);
    let h = current.get(id);
    if (seen === undefined) {
      if (h !== undefined) endHold(id, h, t, "other"); // no suspended goal and no interruption this tick
      continue;
    }
    if (seen.kind === "interrupted") {
      if (h !== undefined) {
        const g = before.colonists[i].colonist.currentGoal;
        endHold(id, h, t, g !== null && g.key === h.key && g.adoptedAtTick === h.adoptedAt ? "trigger2" : "other");
      }
      continue;
    }
    const { goal, H, O } = seen;
    const same = h !== undefined && goal !== null && goal.key === h.key && goal.adoptedAtTick === h.adoptedAt;
    if (h !== undefined && !(same && H)) {
      endHold(id, h, t, same && goal!.status === "completed" ? "completion" : same && goal!.status === "blocked" ? "blockage" : "other");
      h = undefined;
    }
    if (!H) continue;
    if (h === undefined) {
      const a = adoption.get(`${id}|${goal!.key}|${goal!.adoptedAtTick}`);
      if (a === undefined) fail(`hold without a recorded adoption for ${id} @${t}`);
      h = { colonist: id, key: goal!.key, needId: goal!.relatedNeed!, adoptedAt: goal!.adoptedAtTick, levelAtAdoption: a.level, bound: a.bound, firstHeld: t, endTick: null, endReason: "open", segments: [] };
      holds.push(h);
      current.set(id, h);
    }
    let seg = openOf(h);
    const kind: Segment["kind"] = !O ? "real" : h.segments.some((s) => s.kind === "real") ? "paused" : "preStart";
    if (seg !== undefined && seg.kind === "real" && kind === "real" && seg.suspendedKey !== seen.suspended.key) {
      closeSegment(seg, t, "other");
      seg = undefined;
    }
    if (seg !== undefined && seg.kind !== kind) {
      closeSegment(seg, t, seg.kind === "real" ? "paused" : "countingStarts");
      seg = undefined;
    }
    seg ??= openSegment(h, kind, t, seen);
    for (const o of seen.outrankers) {
      const have = seg.outrankers.find((x) => x.key === o.key && x.tier === o.tier);
      if (have === undefined) seg.outrankers.push({ ...o, ticks: 1 });
      else have.ticks++;
    }
  }
}

mock.module("../prototype/src/simulation/tick.ts", () => ({
  ...realTick,
  tick: (...args: Parameters<typeof realTick.tick>) => {
    const [before, delta] = args;
    const ids = before.colonists.map((r) => r.colonist.identity.id);
    const c: TickContext = { t: before.clock.tick + delta, ids, snapshot: null, lists: [], seen: new Map(), hpc: 0 };
    ctx = c;
    const result = realTick.tick(...args);
    ctx = null;
    calls.tick++;
    const after = result.state;
    if (after.clock.tick !== c.t) fail(`tick number mismatch ${after.clock.tick} != ${c.t}`);
    if (c.lists.length !== ids.length) fail(`${c.lists.length} Phase 4 candidate lists for ${ids.length} colonists @${c.t}`);
    const interrupted = [...c.seen.values()].filter((s) => s.kind === "interrupted").length;
    const hpc = result.events.filter((e) => e.kind === "higherPriorityCondition").length;
    if (hpc !== interrupted) fail(`interruptions seen ${interrupted}, events ${hpc} @${c.t}`);
    const resolved = [...c.seen.values()].filter((s) => s.kind === "resolves" && !s.H && !s.O).length;
    const events = result.events.filter((e) => e.kind === "suspensionResolved").length;
    if (resolved !== events) fail(`resolutions seen ${resolved}, events ${events} @${c.t}`);
    phase4(c, before);
    // Adoption is used only for the need level and the bound (same formula as measure-v2).
    for (const a of after.colonists) {
      const g = a.colonist.currentGoal;
      if (g === null || g.adoptedAtTick !== c.t || g.source !== "criticalNeed") continue;
      const id = a.colonist.identity.id;
      const b = before.colonists.find((x) => x.colonist.identity.id === id)!;
      const traits = b.colonist.identity.baseTraits;
      const needId = g.key.split(":")[1] as keyof typeof NEED_TUNING;
      const level = decayNeeds(b.colonist.needs, delta, traits)[needId].level;
      const half = { ...b.colonist.needs, [needId]: { ...b.colonist.needs[needId], level: 0.5 } };
      const decayRate = 0.5 - decayNeeds(half, 1, traits)[needId].level;
      const bound = Math.ceil((NEED_TUNING[needId].satisfactionPoint - level) / (NEED_TUNING[needId].restorePerTick - decayRate));
      if (!Number.isFinite(bound) || bound <= 0) fail(`bad bound for ${needId} @${c.t}`);
      adoption.set(`${id}|${g.key}|${c.t}`, { level, bound });
    }
    return result;
  },
}));

let lastTick = 0;
process.on("exit", () => {
  lastTick = calls.tick; // the runs start at tick 0 and step by 1
  for (const h of current.values()) {
    const seg = openOf(h);
    if (seg !== undefined) { seg.end = lastTick + 1; seg.length = seg.end - seg.start; seg.reason = "open"; }
  }
  const unused = Object.entries(calls).filter(([k, v]) => k !== "generateOther" && v === 0).map(([k]) => k);
  console.log(JSON.stringify({ harness: "d199-f3-phase4", failure, wrappersNeverCalled: unused, finalTick: lastTick, calls, saves, holds }));
});
