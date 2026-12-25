// D-199-R3 N1 — the D-199-R2 Gate C2 harness (c2-harness.script.ts) rewired to use the split-out
// pure classifier (c2-classifier.ts). Same simulation loop, same constants, same output keys as R2
// plus "harness":"r3" and M2_detail. Read-only use of prototype/src; writes nothing; one JSON line
// to stdout. Tuning and seeds are not changed.
// Run from wt-design-199/prototype:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-199/c2-harness-r3.script.ts c2 <colonists> <days> <seed>
import { createHash } from "node:crypto";
import { BASE_TICKS_PER_STEP, TICKS_PER_DAY } from "../prototype/src/config/constants.ts";
import { CONFLICT_TUNING, RELATIONSHIP_TUNING } from "../prototype/src/config/tuning.ts";
import { coolOffAnchor } from "../prototype/src/colonist/relationships.ts";
import { serialize } from "../prototype/src/core/serialization.ts";
import { tick, type SimulationState } from "../prototype/src/simulation/tick.ts";
import { createColonyState } from "../prototype/src/testing/colonyFixture.ts";
import { createClassifier, type ClassifierPair } from "./c2-classifier.ts";

const argv = process.argv;
const at = argv.findIndex((a) => a === "c2");
if (at < 0) throw new Error("usage: c2 <colonists> <days> <seed>");
const [colonists, days, seed] = argv.slice(at + 1, at + 4).map(Number);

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
console.log(JSON.stringify({
  base: "74965bf", harness: "r3", colonists, seed, days, finalTick: state.clock.tick, crashed, foodOutTick,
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
  perDay,
}));
