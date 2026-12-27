// D-199-R3 N1 — Gate C2 pair classifier, split out of c2-harness.script.ts (D-199-R2) without
// changing its logic. Pure: no prototype imports, no I/O, no clock. The caller passes the tuning
// constants, each tick's events (same shapes as prototype/src/simulation/tick.ts:207-225) and the
// end-of-tick pair records with their cool-off anchor (coolOffAnchor, relationships.ts:421-427).
//
// Classes (design/critical-need-resume.md §5.4):
//   M2   — repeat Confrontation on the same pair with (t - previous) < W (refractory, conflictDetection.ts:127-136)
//   M3   — a direction crosses into hostile (< -40) with no negative event in (lastAboveTick, t]
//   M4   — a direction still hostile at t - anchor >= Q + 60/r with no negative event in (anchor, t];
//          violation when affinity < -40 - EPS
//   M4b-1 — repeat Confrontation where the pair never had both directions >= -40 at any end-of-tick
//          scan since the previous Confrontation
//   M4b-2 — repeat Confrontation after the pair had both directions >= -40 at some end-of-tick scan
//          since the previous Confrontation (including the scan at the end of that Confrontation's tick)
// Negative events: a declined offer whose reason is not "responderNotInRoster", and a Confrontation.

export interface ClassifierConstants {
  readonly W: number; // CONFLICT_TUNING.confrontationRefractoryTicks
  readonly M4_WINDOW: number; // coolOffDelayTicks + 60 / coolOffPerTick
  readonly HOSTILE: number; // -40
  readonly EPS: number; // 1e-9
}

export type ClassifierEvent =
  | { readonly kind: "socialOfferCreated"; readonly offerId: number; readonly initiatorId: string; readonly responderId: string }
  | { readonly kind: "socialOfferResolved"; readonly offerId: number; readonly status: "accepted" | "declined" | "expired" | "cancelled"; readonly reason: string | null }
  | { readonly kind: "confrontationOccurred"; readonly colonistAId: string; readonly colonistBId: string }
  | { readonly kind: string };

export interface ClassifierPair {
  readonly pair: readonly [string, string];
  readonly minTowardMaxAffinity: number;
  readonly maxTowardMinAffinity: number;
  readonly anchor: number | null;
}

export interface TickCounts {
  confrontations: number; offersCreated: number; offersAccepted: number; offersDeclinedFriction: number;
  offersDeclinedNoFriction: number; offersExpired: number; offersCancelled: number;
  hostileEntries: number; hostileEntriesNoNegEvent: number;
  expiredOffers: { initiatorId: string; responderId: string }[];
}

interface PairTrack {
  aff: [number, number];
  lastAboveTick: [number | null, number | null];
  negTicks: number[];
  lastConf: number | null;
  recoveredSinceConf: boolean;
  declinesSinceConf: number;
}

export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function createClassifier(c: ClassifierConstants, m4DetailCap = 20) {
  const pairs = new Map<string, PairTrack>();
  const offers = new Map<number, { initiatorId: string; responderId: string }>();
  const track = (k: string): PairTrack => {
    let p = pairs.get(k);
    if (!p) {
      p = { aff: [0, 0], lastAboveTick: [0, 0], negTicks: [], lastConf: null, recoveredSinceConf: false, declinesSinceConf: 0 };
      pairs.set(k, p);
    }
    return p;
  };
  const conf = { total: 0, first: 0, m2Within: 0, m4b1: 0, m4b2: 0,
    m2Detail: [] as { pair: string; tick: number; prevConf: number }[],
    m4b1Detail: [] as { pair: string; tick: number; prevConf: number; declinesSincePrev: number }[],
    m4b2Detail: [] as { pair: string; tick: number; prevConf: number }[] };
  const m3Detail: { pair: string; dir: number; tick: number; lastAboveTick: number | null }[] = [];
  const m4 = { pairDirTicksExamined: 0, violations: 0, detail: [] as { pair: string; dir: number; tick: number; anchor: number; affinity: number }[] };
  let hostileEntries = 0;

  function step(t: number, events: readonly ClassifierEvent[], recs: readonly ClassifierPair[]): TickCounts {
    const out: TickCounts = { confrontations: 0, offersCreated: 0, offersAccepted: 0, offersDeclinedFriction: 0,
      offersDeclinedNoFriction: 0, offersExpired: 0, offersCancelled: 0, hostileEntries: 0, hostileEntriesNoNegEvent: 0, expiredOffers: [] };
    for (const e of events) {
      if (e.kind === "socialOfferCreated") {
        const x = e as Extract<ClassifierEvent, { kind: "socialOfferCreated" }>;
        offers.set(x.offerId, { initiatorId: x.initiatorId, responderId: x.responderId });
        out.offersCreated++;
      } else if (e.kind === "socialOfferResolved") {
        const x = e as Extract<ClassifierEvent, { kind: "socialOfferResolved" }>;
        const o = offers.get(x.offerId)!;
        if (x.status === "accepted") out.offersAccepted++;
        else if (x.status === "cancelled") out.offersCancelled++;
        else if (x.status === "expired") { out.offersExpired++; out.expiredOffers.push(o); }
        else if (x.status === "declined") {
          if (x.reason === "responderNotInRoster") out.offersDeclinedNoFriction++;
          else {
            out.offersDeclinedFriction++;
            const p = track(pairKey(o.initiatorId, o.responderId));
            p.negTicks.push(t); p.declinesSinceConf++;
          }
        }
      } else if (e.kind === "confrontationOccurred") {
        const x = e as Extract<ClassifierEvent, { kind: "confrontationOccurred" }>;
        out.confrontations++; conf.total++;
        const k = pairKey(x.colonistAId, x.colonistBId);
        const p = track(k);
        if (p.lastConf === null) conf.first++;
        else {
          if (t - p.lastConf < c.W) { conf.m2Within++; conf.m2Detail.push({ pair: k, tick: t, prevConf: p.lastConf }); }
          if (p.recoveredSinceConf) { conf.m4b2++; conf.m4b2Detail.push({ pair: k, tick: t, prevConf: p.lastConf }); }
          else { conf.m4b1++; conf.m4b1Detail.push({ pair: k, tick: t, prevConf: p.lastConf, declinesSincePrev: p.declinesSinceConf }); }
        }
        p.negTicks.push(t); p.lastConf = t; p.recoveredSinceConf = false; p.declinesSinceConf = 0;
      }
    }
    for (const rec of recs) {
      const k = pairKey(rec.pair[0], rec.pair[1]);
      const p = track(k);
      const now: [number, number] = [rec.minTowardMaxAffinity, rec.maxTowardMinAffinity];
      for (const dir of [0, 1] as const) {
        if (now[dir] < c.HOSTILE && p.aff[dir] >= c.HOSTILE) {
          out.hostileEntries++; hostileEntries++;
          const since = p.lastAboveTick[dir];
          const hadNeg = p.negTicks.some((x) => since !== null && x > since && x <= t);
          if (!hadNeg) { out.hostileEntriesNoNegEvent++; m3Detail.push({ pair: k, dir, tick: t, lastAboveTick: since }); }
        }
        if (now[dir] >= c.HOSTILE) p.lastAboveTick[dir] = t;
        if (now[dir] < c.HOSTILE) {
          const anchor = rec.anchor;
          if (anchor !== null && t - anchor >= c.M4_WINDOW && !p.negTicks.some((x) => x > anchor && x <= t)) {
            m4.pairDirTicksExamined++;
            if (now[dir] < c.HOSTILE - c.EPS) { m4.violations++; if (m4.detail.length < m4DetailCap) m4.detail.push({ pair: k, dir, tick: t, anchor, affinity: now[dir] }); }
          }
        }
      }
      if (now[0] >= c.HOSTILE && now[1] >= c.HOSTILE) p.recoveredSinceConf = true;
      p.aff = now;
    }
    return out;
  }

  function result() {
    return {
      confrontations: conf.total, firstOnPair: conf.first,
      M2_sameP_within_W: conf.m2Within, M2_detail: conf.m2Detail,
      M3_hostileEntries: hostileEntries, M3_entriesWithoutNegEvent: m3Detail.length, M3_detail: m3Detail,
      M4_pairDirTicksPastWindowNoNegEvent: m4.pairDirTicksExamined, M4_violations: m4.violations, M4_detail: m4.detail,
      M4b1: conf.m4b1, M4b1_detail: conf.m4b1Detail, M4b2: conf.m4b2, M4b2_detail: conf.m4b2Detail,
    };
  }

  return { step, result };
}
