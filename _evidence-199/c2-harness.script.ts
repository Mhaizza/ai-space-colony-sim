// D-199-R2 — Gate C2 baseline harness (design/confrontation-runaway-fix.md §8, lines 255-277).
// Read-only use of prototype/src: steps the real tick() one tick at a time from the #177 fixture
// (createColonyState), exactly as runColonyHealth does, and derives per-tick pair metrics that
// runColonyHealth does not return. Writes nothing; prints one JSON line to stdout.
// Run from wt-design-199/prototype:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-199/c2-harness.script.ts c2 <colonists> <days> <seed>
import { createHash } from "node:crypto";
import { BASE_TICKS_PER_STEP, TICKS_PER_DAY } from "../prototype/src/config/constants.ts";
import { CONFLICT_TUNING, RELATIONSHIP_TUNING } from "../prototype/src/config/tuning.ts";
import { coolOffAnchor } from "../prototype/src/colonist/relationships.ts";
import { serialize } from "../prototype/src/core/serialization.ts";
import { tick, type SimulationState } from "../prototype/src/simulation/tick.ts";
import { createColonyState } from "../prototype/src/testing/colonyFixture.ts";

const argv = process.argv;
const at = argv.findIndex((a) => a === "c2");
if (at < 0) throw new Error("usage: c2 <colonists> <days> <seed>");
const [colonists, days, seed] = argv.slice(at + 1, at + 4).map(Number);

const HOSTILE = -40; // deriveRelationshipState: affinity < -40 is hostile/fractured
const W = CONFLICT_TUNING.confrontationRefractoryTicks;
const Q = RELATIONSHIP_TUNING.coolOffDelayTicks;
const r = RELATIONSHIP_TUNING.coolOffPerTick;
const M4_WINDOW = Q + 60 / r; // Q + (−40 − (−100)) / r
const EPS = 1e-9;

interface PairTrack {
  aff: [number, number]; // end of previous tick (0 before the record exists)
  lastAboveTick: [number | null, number | null];
  negTicks: number[]; // friction declines + Confrontations on this pair
  declineTicks: number[];
  confTicks: number[];
  lastConf: number | null;
  recoveredSinceConf: boolean;
  declinesSinceConf: number;
}
const pairs = new Map<string, PairTrack>();
const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const track = (k: string): PairTrack => {
  let p = pairs.get(k);
  if (!p) {
    p = { aff: [0, 0], lastAboveTick: [0, 0], negTicks: [], declineTicks: [], confTicks: [], lastConf: null, recoveredSinceConf: false, declinesSinceConf: 0 };
    pairs.set(k, p);
  }
  return p;
};

const offers = new Map<number, { initiatorId: string; responderId: string }>();
const perDay = Array.from({ length: days }, (_, i) => ({
  day: i + 1, confrontations: 0, offersCreated: 0, offersAccepted: 0, offersDeclinedFriction: 0, offersDeclinedNoFriction: 0,
  offersExpired: 0, offersExpiredInitiatorSuspendedSameOffer: 0, offersCancelled: 0, hostileEntries: 0, hostileEntriesNoNegEvent: 0,
}));
const conf = { total: 0, first: 0, m2Within: 0, m4b1: 0, m4b2: 0, m4b1Detail: [] as { pair: string; tick: number; prevConf: number; declinesSincePrev: number }[], m4b2Detail: [] as { pair: string; tick: number; prevConf: number }[] };
const m3Detail: { pair: string; dir: number; tick: number; lastAboveTick: number | null }[] = [];
const m4 = { pairDirTicksExamined: 0, violations: 0, detail: [] as { pair: string; dir: number; tick: number; anchor: number; affinity: number }[] };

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
    const d = perDay[Math.min(days - 1, Math.floor((t - 1) / TICKS_PER_DAY))];
    if (foodOutTick === null && state.world.foodStock === 0) foodOutTick = t;
    for (const e of res.events) {
      if (e.kind === "socialOfferCreated") { offers.set(e.offerId, { initiatorId: e.initiatorId, responderId: e.responderId }); d.offersCreated++; }
      else if (e.kind === "socialOfferResolved") {
        const o = offers.get(e.offerId)!;
        if (e.status === "accepted") d.offersAccepted++;
        else if (e.status === "cancelled") d.offersCancelled++;
        else if (e.status === "expired") {
          d.offersExpired++;
          // Was the initiator's goal for this offer parked in the suspended slot when the tick began?
          const rt = before.colonists.find((c) => c.colonist.identity.id === o.initiatorId)!;
          const sg = rt.colonist.suspendedGoal;
          if (sg !== null && sg.relatedColonistId === o.responderId) d.offersExpiredInitiatorSuspendedSameOffer++;
        } else if (e.status === "declined") {
          if (e.reason === "responderNotInRoster") d.offersDeclinedNoFriction++;
          else {
            d.offersDeclinedFriction++;
            const p = track(key(o.initiatorId, o.responderId));
            p.negTicks.push(t); p.declineTicks.push(t); p.declinesSinceConf++;
          }
        }
      } else if (e.kind === "confrontationOccurred") {
        d.confrontations++; conf.total++;
        const k = key(e.colonistAId, e.colonistBId);
        const p = track(k);
        if (p.lastConf === null) conf.first++;
        else {
          if (t - p.lastConf < W) conf.m2Within++;
          if (p.recoveredSinceConf) { conf.m4b2++; conf.m4b2Detail.push({ pair: k, tick: t, prevConf: p.lastConf }); }
          else { conf.m4b1++; conf.m4b1Detail.push({ pair: k, tick: t, prevConf: p.lastConf, declinesSincePrev: p.declinesSinceConf }); }
        }
        p.negTicks.push(t); p.confTicks.push(t); p.lastConf = t; p.recoveredSinceConf = false; p.declinesSinceConf = 0;
      }
    }
    // End-of-tick pair scan.
    for (const inner of Object.values(state.relationships.pairs)) {
      for (const rec of Object.values(inner)) {
        const k = key(rec.pair[0], rec.pair[1]);
        const p = track(k);
        const now: [number, number] = [rec.minTowardMaxAffinity, rec.maxTowardMinAffinity];
        for (const dir of [0, 1] as const) {
          if (now[dir] < HOSTILE && p.aff[dir] >= HOSTILE) {
            d.hostileEntries++;
            const since = p.lastAboveTick[dir];
            const hadNeg = p.negTicks.some((x) => since !== null && x > since && x <= t);
            if (!hadNeg) { d.hostileEntriesNoNegEvent++; m3Detail.push({ pair: k, dir, tick: t, lastAboveTick: since }); }
          }
          if (now[dir] >= HOSTILE) p.lastAboveTick[dir] = t;
          if (now[dir] < HOSTILE) {
            const anchor = coolOffAnchor(rec);
            if (anchor !== null && t - anchor >= M4_WINDOW && !p.negTicks.some((x) => x > anchor && x <= t)) {
              m4.pairDirTicksExamined++;
              if (now[dir] < HOSTILE - EPS) { m4.violations++; if (m4.detail.length < 20) m4.detail.push({ pair: k, dir, tick: t, anchor, affinity: now[dir] }); }
            }
          }
        }
        if (now[0] >= HOSTILE && now[1] >= HOSTILE) p.recoveredSinceConf = true;
        p.aff = now;
      }
    }
  }
} catch (err) {
  crashed = `${(err as Error).message} @tick ${state.clock.tick}`;
}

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
console.log(JSON.stringify({
  base: "74965bf", colonists, seed, days, finalTick: state.clock.tick, crashed, foodOutTick,
  saveSha256: createHash("sha256").update(save).digest("hex"), wallMs: Date.now() - t0,
  constants: { W, Q, r, M4_WINDOW, hostileBelow: HOSTILE },
  C2: {
    M1_days3to14: M1, M1a_maxDay: M1a, M5_pairsAtMinus100: M5, M6_confrontations: conf.total,
    M2_harness_sameP_within_W: conf.m2Within,
    M3_hostileEntries: sum((x) => x.hostileEntries), M3_entriesWithoutNegEvent: sum((x) => x.hostileEntriesNoNegEvent), M3_detail: m3Detail,
    M4_harness_pairDirTicksPastWindowNoNegEvent: m4.pairDirTicksExamined, M4_harness_violations: m4.violations, M4_detail: m4.detail,
    M4b_firstOnPair: conf.first, M4b1: conf.m4b1, M4b1_detail: conf.m4b1Detail, M4b2: conf.m4b2, M4b2_detail: conf.m4b2Detail,
    M9_ran14DaysWithoutThrow: crashed === null && state.clock.tick === days * TICKS_PER_DAY,
    hostileDirectionsEnd: hostileDirsEnd,
  },
  offers: {
    created: sum((x) => x.offersCreated), accepted: sum((x) => x.offersAccepted), declinedFriction: sum((x) => x.offersDeclinedFriction),
    declinedNoFriction: sum((x) => x.offersDeclinedNoFriction), expired: sum((x) => x.offersExpired),
    expiredInitiatorSuspendedSameOffer: sum((x) => x.offersExpiredInitiatorSuspendedSameOffer), cancelled: sum((x) => x.offersCancelled),
  },
  perDay,
}));
