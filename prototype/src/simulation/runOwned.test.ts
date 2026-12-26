// #196 B-run + H1 (design/event-log-copy-performance.md §4 B, §4.1, §5.1 F3, §6 tests 1, 3, 4,
// 7, 8, 9) and the owner ruling of 26 Dec 2026 16:53 ICT (option A: the up-front copy is always
// made, but timed only when a log is non-empty).
//
// Small colonies and short runs only; the 6-config matrix, F1 and the baseline comparison are in
// _evidence-196-impl/ (they are measurements, not unit tests).

// @ts-expect-error — no @types/node in this zero-runtime-dependency prototype (Stage 1 plan);
// Node/Vitest resolve this builtin at runtime regardless of the missing type declarations.
import { createHash } from "node:crypto";
// @ts-expect-error — no @types/node in this zero-runtime-dependency prototype (Stage 1 plan);
// Node/Vitest resolve this builtin at runtime regardless of the missing type declarations.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BASE_TICKS_PER_STEP, TICKS_PER_DAY } from "../config/constants.js";
import { deserialize, serialize } from "../core/serialization.js";
import { recentEvents } from "../inspection/inspector.js";
import { appendTickRecords, appendTickRecordsOwned, createRunOwnedLogs } from "../records/logs.js";
import { verifyReplay } from "../replay/replay.js";
import { createColonyState } from "../testing/colonyFixture.js";
import { runColonyHealth } from "../testing/colonyHealth.js";
import {
  run,
  type BoundaryProjection,
  type RunCopyStats,
  type RunObserver,
  type RunStartProjection,
  type StepProjection,
} from "./run.js";
import { countStepCopies } from "./runStepCopies.js";
import { tick, type SimulationState } from "./tick.js";

const LONG = 120_000;

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
const stateHash = (state: SimulationState): string => sha(serialize(state));

/** A clock that counts its calls. */
function countingClock(step = 5): { now: () => number; calls: () => number } {
  let t = 0;
  let calls = 0;
  return {
    now: () => {
      calls++;
      return (t += step);
    },
    calls: () => calls,
  };
}

/** Records what run() hands the observer. */
function recorder(extra: Partial<RunObserver> = {}): {
  observer: RunObserver;
  start: RunStartProjection[];
  steps: StepProjection[];
  boundaries: BoundaryProjection[];
  stats: RunCopyStats[];
} {
  const start: RunStartProjection[] = [];
  const steps: StepProjection[] = [];
  const boundaries: BoundaryProjection[] = [];
  const stats: RunCopyStats[] = [];
  return {
    observer: {
      boundaryTicks: TICKS_PER_DAY,
      onRunStart: (p) => start.push(p),
      onStep: (p) => steps.push(p),
      onBoundary: (p) => boundaries.push(p),
      onRunEnd: (s) => stats.push(s),
      ...extra,
    },
    start,
    steps,
    boundaries,
    stats,
  };
}

/** m2: a Proxy over a log that counts element reads and every write. */
function countingLog<T extends object>(target: T[]): { log: T[]; reads: () => number; writes: () => number } {
  let reads = 0;
  let writes = 0;
  const isIndex = (key: string | symbol): boolean => typeof key === "string" && /^(0|[1-9]\d*)$/.test(key);
  const log = new Proxy(target, {
    get(t, key, receiver) {
      if (isIndex(key)) reads++;
      return Reflect.get(t, key, receiver);
    },
    set(t, key, value, receiver) {
      writes++;
      return Reflect.set(t, key, value, receiver);
    },
    defineProperty(t, key, desc) {
      writes++;
      return Reflect.defineProperty(t, key, desc);
    },
    deleteProperty(t, key) {
      writes++;
      return Reflect.deleteProperty(t, key);
    },
  });
  return { log, reads: () => reads, writes: () => writes };
}

/** Every object reachable from `root` (own enumerable values, arrays, Maps, Sets). */
function reachable(root: unknown): Set<object> {
  const seen = new Set<object>();
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const value = stack.pop();
    if (value === null || typeof value !== "object") continue;
    if (seen.has(value)) continue;
    seen.add(value);
    if (value instanceof Map) for (const [k, v] of value) stack.push(k, v);
    else if (value instanceof Set) for (const v of value) stack.push(v);
    else for (const key of Object.keys(value)) stack.push((value as Record<string, unknown>)[key]);
  }
  return seen;
}

/** Steps `state` one tick at a time until `pick` accepts the state about to be stepped. */
function findState(start: SimulationState, maxTicks: number, pick: (s: SimulationState) => boolean): SimulationState {
  let state = start;
  for (let i = 0; i < maxTicks; i++) {
    if (pick(state)) return state;
    state = tick(state, 1).state;
  }
  throw new Error("fixture state not found");
}

describe("#196 B-run: up-front copy and owned append (F3)", () => {
  it("copies each log once at its original length, recopies nothing per step, and writes only new records", () => {
    const initial = run(createColonyState(1, 3), 200).finalState;
    const r = recorder();
    const result = run(initial, 300, r.observer);
    const s = r.stats[0]!;
    expect(r.start[0]!.initCopiedEvent).toBe(initial.eventLog.length);
    expect(r.start[0]!.initCopiedDecision).toBe(initial.decisionLog.length);
    expect(s.initCopiedEvent).toBe(initial.eventLog.length);
    expect(s.initCopiedDecision).toBe(initial.decisionLog.length);
    expect(s.initOwnedArrays).toBe(2);
    expect(s.steps).toBe(300);
    expect(s.stepCopiedEvent).toBe(0);
    expect(s.stepCopiedDecision).toBe(0);
    expect(s.maxStepCopiedEvent).toBe(0);
    expect(s.maxStepCopiedDecision).toBe(0);
    expect(s.ownedArrayChanges).toBe(0);
    expect(s.appendMismatchSteps).toBe(0);
    expect(s.appendedEvent).toBe(result.finalState.eventLog.length - initial.eventLog.length);
    expect(s.appendedDecision).toBe(result.finalState.decisionLog.length - initial.decisionLog.length);
    expect(s.appendedEvent).toBe(s.stepEvents);
    expect(s.appendedDecision).toBe(s.stepDecisionEvents);
    expect(s.ownedAppendedEvent).toBe(s.appendedEvent);
    expect(s.ownedAppendedDecision).toBe(s.appendedDecision);
    expect(s.boundarySerializeCalls).toBe(0);
  });

  it("gives the same records and save bytes as stepping the public tick() (K-SAVE, K-BEH)", () => {
    const initial = createColonyState(2, 3);
    let viaTick = initial;
    const tickEvents = [];
    for (let i = 0; i < 400; i++) {
      const r = tick(viaTick, 1);
      viaTick = r.state;
      tickEvents.push(...r.events);
    }
    const viaRun = run(initial, 400);
    expect(serialize(viaRun.finalState)).toBe(serialize(viaTick));
    expect(viaRun.events).toEqual(tickEvents);
  });

  it("appendTickRecordsOwned writes the same records as appendTickRecords", () => {
    const base = run(createColonyState(1, 3), 120).finalState;
    const { events } = run(base, 1);
    const copied = appendTickRecords(base.eventLog, base.decisionLog, base.clock.tick + 1, events);
    const owned = createRunOwnedLogs(base.eventLog, base.decisionLog);
    appendTickRecordsOwned(owned, base.clock.tick + 1, events);
    expect(owned.eventLog).toEqual(copied.eventLog);
    expect(owned.decisionLog).toEqual(copied.decisionLog);
    expect(owned.appendedEvent).toBe(events.length);
    expect(owned.appendedDecision).toBe(events.filter((e) => e.kind === "decision").length);
  });

  it("the public tick() still copies on append and never mutates its input (K-IMM)", () => {
    const base = run(createColonyState(1, 3), 50).finalState;
    const before = stateHash(base);
    const lengths = [base.eventLog.length, base.decisionLog.length];
    const next = tick(base, 1).state;
    expect(next.eventLog).not.toBe(base.eventLog);
    expect([base.eventLog.length, base.decisionLog.length]).toEqual(lengths);
    expect(stateHash(base)).toBe(before);
  });
});

describe("#196 owner ruling A (26 Dec 16:53): init timing", () => {
  it("both logs empty: no clock call for init, initMs 0, two new arrays, no alias", () => {
    const initial = createColonyState(1, 3);
    expect(initial.eventLog.length).toBe(0);
    expect(initial.decisionLog.length).toBe(0);
    const clock = countingClock();
    const r = recorder({ now: clock.now });
    const result = run(initial, 1, r.observer);
    expect(clock.calls()).toBe(0);
    const start = r.start[0]!;
    expect(start.initTimed).toBe(false);
    expect(start.initMs).toBe(0);
    expect(start.initOwnedArrays).toBe(2);
    expect(start.initCopiedEvent).toBe(0);
    expect(start.initCopiedDecision).toBe(0);
    expect(result.finalState.eventLog).not.toBe(initial.eventLog);
    expect(result.finalState.decisionLog).not.toBe(initial.decisionLog);
    expect(initial.eventLog.length).toBe(0);
    expect(initial.decisionLog.length).toBe(0);
  });

  it("both logs empty without a clock: initMs stays null (null semantics kept)", () => {
    const r = recorder();
    run(createColonyState(1, 3), 1, r.observer);
    expect(r.start[0]!.initMs).toBeNull();
    expect(r.start[0]!.initTimed).toBe(false);
    expect(r.start[0]!.initOwnedArrays).toBe(2);
  });

  const nonEmptyCases: ReadonlyArray<readonly [string, (s: SimulationState) => SimulationState]> = [
    ["eventLog non-empty, decisionLog empty", (s) => ({ ...s, decisionLog: [] })],
    ["decisionLog non-empty, eventLog empty", (s) => ({ ...s, eventLog: [] })],
    ["both non-empty", (s) => s],
  ];
  for (const [name, shape] of nonEmptyCases) {
    it(`${name}: timed with the same clock (2 calls), counter = original length`, () => {
      const initial = shape(run(createColonyState(1, 3), 60).finalState);
      const clock = countingClock(7);
      const r = recorder({ now: clock.now });
      const result = run(initial, 1, r.observer);
      expect(clock.calls()).toBe(2);
      const start = r.start[0]!;
      expect(start.initTimed).toBe(true);
      expect(start.initMs).toBe(7);
      expect(start.initCopiedEvent).toBe(initial.eventLog.length);
      expect(start.initCopiedDecision).toBe(initial.decisionLog.length);
      expect(start.initOwnedArrays).toBe(2);
      expect(result.finalState.eventLog).not.toBe(initial.eventLog);
      expect(result.finalState.decisionLog).not.toBe(initial.decisionLog);
    });
  }

  it("harness: initMs is its own field and day-1 wallMs is not reduced by it", () => {
    // Day 1 of a fresh colony: no init clock call, so day 1 = now() before run() .. now() at day end.
    const freshClock = countingClock(5);
    const fresh = runColonyHealth(createColonyState(1, 3), { days: 1, now: freshClock.now });
    expect(fresh.initMs).toBe(0);
    expect(fresh.days[0]!.wallMs).toBe(5);
    // From a saved day-1 state (non-empty logs): run() makes 2 more clock calls inside day 2's
    // window (the harness's first day here). initMs = 5, and wallMs keeps it (15 = 5 + 5 + 5).
    const loaded = deserialize(serialize(run(createColonyState(1, 3), TICKS_PER_DAY).finalState));
    const clock = countingClock(5);
    const resumed = runColonyHealth(loaded, { days: 1, now: clock.now });
    expect(resumed.initMs).toBe(5);
    expect(resumed.days[0]!.wallMs).toBe(15);
    expect(resumed.copyStats!.initCopiedEvent).toBe(loaded.eventLog.length);
    expect(resumed.copyStats!.initCopiedDecision).toBe(loaded.decisionLog.length);
  }, LONG);
});

describe("#196 run(x, 0) identity (§6 test 8)", () => {
  const cases: ReadonlyArray<readonly [string, () => SimulationState]> = [
    ["fresh", () => createColonyState(1, 3)],
    ["mid-run", () => run(createColonyState(1, 3), 90).finalState],
    ["just loaded", () => deserialize(serialize(run(createColonyState(1, 3), 90).finalState))],
  ];
  for (const [name, make] of cases) {
    it(`${name}: same object, no events, no copy, no reads`, () => {
      const x = make();
      const ev = countingLog([...x.eventLog]);
      const de = countingLog([...x.decisionLog]);
      const proxied: SimulationState = { ...x, eventLog: ev.log, decisionLog: de.log };
      const clock = countingClock();
      const r = recorder({ now: clock.now });
      const result = run(proxied, 0, r.observer);
      expect(result.finalState).toBe(proxied);
      expect(result.events.length).toBe(0);
      expect(r.start[0]!.initCopiedEvent).toBe(0);
      expect(r.start[0]!.initCopiedDecision).toBe(0);
      expect(r.start[0]!.initOwnedArrays).toBe(0);
      expect(r.start[0]!.initMs).toBeNull();
      expect(r.stats[0]!.steps).toBe(0);
      expect(ev.reads() + de.reads()).toBe(0);
      expect(ev.writes() + de.writes()).toBe(0);
      expect(clock.calls()).toBe(0);
      expect(run(x, 0).finalState).toBe(x);
    });
  }
});

describe("#196 first step with no events / no decision (§6 test 7, m2)", () => {
  const fixtures: ReadonlyArray<readonly [string, () => SimulationState]> = [
    [
      "day-1 state whose next step has 0 events",
      () => findState(run(createColonyState(1, 3), 2).finalState, TICKS_PER_DAY, (s) => run(s, 1).events.length === 0),
    ],
    [
      "tick-1440 state, 3 colonists, seed 1 (next step: events, 0 decisions)",
      () => run(createColonyState(1, 3), TICKS_PER_DAY).finalState,
    ],
  ];
  for (const [name, make] of fixtures) {
    for (const ticks of [1, 2]) {
      it(`${name}, run(x, ${ticks}): input logs read L₀ times, never written`, () => {
        const x = make();
        const hash = stateHash(x);
        const lengths = [x.eventLog.length, x.decisionLog.length];
        const ev = countingLog([...x.eventLog]);
        const de = countingLog([...x.decisionLog]);
        const proxied: SimulationState = { ...x, eventLog: ev.log, decisionLog: de.log };
        const r = recorder();
        const viaProxy = run(proxied, ticks, r.observer);
        expect(ev.writes()).toBe(0);
        expect(de.writes()).toBe(0);
        expect(ev.reads()).toBe(lengths[0]);
        expect(de.reads()).toBe(lengths[1]);
        expect(r.start[0]!.initCopiedEvent).toBe(lengths[0]);
        expect(r.start[0]!.initCopiedDecision).toBe(lengths[1]);
        expect([x.eventLog.length, x.decisionLog.length]).toEqual(lengths);
        expect(stateHash(x)).toBe(hash);
        expect(serialize(viaProxy.finalState)).toBe(serialize(run(x, ticks).finalState));
      }, LONG);
    }
  }

  for (const [name, make] of fixtures) {
    it(`${name}: the step keeps both owned arrays (ownedArrayChanges 0, nothing recopied)`, () => {
      const x = make();
      const r = recorder();
      const result = run(x, 1, r.observer);
      const s = r.stats[0]!;
      expect(s.steps).toBe(1);
      expect(s.ownedArrayChanges).toBe(0);
      expect(s.stepCopiedEvent + s.stepCopiedDecision).toBe(0);
      expect(s.appendedEvent).toBe(result.events.length);
      expect(s.appendedDecision).toBe(result.events.filter((e) => e.kind === "decision").length);
      expect(s.appendMismatchSteps).toBe(0);
    }, LONG);
  }

  it("the tick-1440 fixture really has events and no decision on its next step", () => {
    const events = run(run(createColonyState(1, 3), TICKS_PER_DAY).finalState, 1).events;
    expect(events.length).toBeGreaterThan(0);
    expect(events.filter((e) => e.kind === "decision").length).toBe(0);
  }, LONG);
});

describe("#196 m1 ownedArrayChanges counts identity, also for empty arrays (F3 §5.1, D-196-IMPL-R2 P2-2)", () => {
  it("regression: a zero-length replacement is a change that copies 0 records", () => {
    // The 1edfac9 rule (change only when a copy count > 0) missed these three cases.
    for (const [sameEvent, sameDecision] of [
      [false, true],
      [true, false],
      [false, false],
    ] as const) {
      const c = countStepCopies(sameEvent, sameDecision, 0, 0);
      expect(c.arrayChanged).toBe(true);
      expect(c.copiedEvent).toBe(0);
      expect(c.copiedDecision).toBe(0);
    }
    // One empty log replaced while the other, non-empty one is kept: still a change, still 0 copied.
    expect(countStepCopies(false, true, 0, 42)).toEqual({ copiedEvent: 0, copiedDecision: 0, arrayChanged: true });
    expect(countStepCopies(true, false, 17, 0)).toEqual({ copiedEvent: 0, copiedDecision: 0, arrayChanged: true });
  });

  it("negative control: the same arrays are no change and no copy, at any length", () => {
    for (const [le, ld] of [
      [0, 0],
      [0, 9],
      [9, 0],
      [53490, 580],
    ] as const) {
      expect(countStepCopies(true, true, le, ld)).toEqual({ copiedEvent: 0, copiedDecision: 0, arrayChanged: false });
    }
  });

  it("a replaced non-empty array counts its prior length as copied (copy counts keep the length rule)", () => {
    expect(countStepCopies(false, true, 120, 7)).toEqual({ copiedEvent: 120, copiedDecision: 0, arrayChanged: true });
    expect(countStepCopies(true, false, 120, 7)).toEqual({ copiedEvent: 0, copiedDecision: 7, arrayChanged: true });
    expect(countStepCopies(false, false, 120, 7)).toEqual({ copiedEvent: 120, copiedDecision: 7, arrayChanged: true });
  });

  it("run() counts ownedArrayChanges from countStepCopies' identity flag, not from the copy counts", () => {
    const source: string = readFileSync(new URL("./run.ts", import.meta.url), "utf8");
    expect(source).toContain("const sameEvent = state.eventLog === inEvent;");
    expect(source).toContain("const sameDecision = state.decisionLog === inDecision;");
    expect(source).toContain("countStepCopies(sameEvent, sameDecision, lengthEvent, lengthDecision)");
    expect(source).toContain("if (arrayChanged) ownedArrayChanges++;");
    expect(source).not.toContain("copiedEvent > 0 || copiedDecision > 0");
  });

  it("run(): an owned log that is still EMPTY after a step is the same array object (0 changes)", () => {
    // A fresh colony: both logs are empty before step 1. Whatever step 1 appends, the arrays must be the run-owned ones.
    const initial = createColonyState(1, 3);
    let firstStepDecisions = -1;
    const r = recorder({
      onStep: (p) => {
        if (firstStepDecisions < 0) firstStepDecisions = p.events.filter((e) => e.kind === "decision").length;
      },
    });
    const result = run(initial, 1, r.observer);
    const s = r.stats[0]!;
    expect(s.initOwnedArrays).toBe(2);
    expect(s.ownedArrayChanges).toBe(0);
    expect(s.stepCopiedEvent + s.stepCopiedDecision).toBe(0);
    expect(result.finalState.decisionLog.length).toBe(firstStepDecisions);
    expect(result.finalState.eventLog).not.toBe(initial.eventLog);
    expect(result.finalState.decisionLog).not.toBe(initial.decisionLog);
  });
});

describe("#196 K-IMM and K-REP (§6 tests 1, 4)", () => {
  it("a kept mid-run state never sees later records (via run() and via tick())", () => {
    const initial = createColonyState(3, 3);
    const initialHash = stateHash(initial);
    const kept = run(initial, 150).finalState;
    const keptTick = tick(kept, 1).state;
    const snap = (s: SimulationState) => ({
      lengths: [s.eventLog.length, s.decisionLog.length],
      hash: stateHash(s),
      recent: sha(JSON.stringify(recentEvents(s, 20))),
    });
    const a = snap(kept);
    const b = snap(keptTick);
    run(kept, 200);
    run(keptTick, 200);
    tick(kept, 1);
    expect(snap(kept)).toEqual(a);
    expect(snap(keptTick)).toEqual(b);
    expect(stateHash(initial)).toBe(initialHash);
  });

  it("verifyReplay fully matches and mutates neither side", () => {
    const initial = createColonyState(1, 3);
    const expected = run(initial, 300).finalState;
    const hi = stateHash(initial);
    const he = stateHash(expected);
    const result = verifyReplay(initial, expected);
    expect(result.kind).toBe("match");
    expect(stateHash(initial)).toBe(hi);
    expect(stateHash(expected)).toBe(he);
    const mid = deserialize(serialize(run(initial, 100).finalState));
    expect(verifyReplay(mid, expected).kind).toBe("match");
  });
});

describe("#196 H1 observer (§4.1, §6 test 9)", () => {
  it("projections are detached: events !== log records / run().events, but equal", () => {
    const initial = createColonyState(1, 3);
    const r = recorder();
    const result = run(initial, 200, r.observer);
    const projected = r.steps.flatMap((p) => p.events);
    expect(projected).toEqual(result.events);
    const bySeq = result.finalState.eventLog;
    const decisionsBySeq = new Map(result.finalState.decisionLog.map((d) => [d.seq, d]));
    projected.forEach((event, i) => {
      expect(event).not.toBe(result.events[i]);
      expect(event).not.toBe(bySeq[i]!.event);
      if (event.kind === "decision") {
        const record = decisionsBySeq.get(bySeq[i]!.seq)!;
        expect(event.outcome).not.toBe(record.outcome);
        expect(event.outcome).toEqual(record.outcome);
      }
    });
    const stateObjects = reachable(result.finalState);
    for (const p of [...r.start, ...r.steps, ...r.boundaries, ...r.stats]) {
      for (const o of reachable(p)) expect(stateObjects.has(o)).toBe(false);
    }
  }, LONG);

  it("a mutating observer changes nothing (save, events, initial)", () => {
    const initial = run(createColonyState(2, 3), 30).finalState;
    const hi = stateHash(initial);
    const plain = run(initial, TICKS_PER_DAY + 60);
    const wreck = (o: unknown): void => {
      if (o === null || typeof o !== "object") return;
      if (Array.isArray(o)) {
        for (const v of o) wreck(v);
        o.push({ junk: true });
        return;
      }
      for (const key of Object.keys(o)) {
        wreck((o as Record<string, unknown>)[key]);
        const rec = o as Record<string, unknown>;
        if (typeof rec[key] === "number") rec[key] = -1;
        else delete rec[key];
      }
    };
    const observed = run(initial, TICKS_PER_DAY + 60, {
      boundaryTicks: TICKS_PER_DAY,
      measureSaveBytes: true,
      onRunStart: wreck,
      onStep: wreck,
      onBoundary: wreck,
      onRunEnd: wreck,
    });
    expect(serialize(observed.finalState)).toBe(serialize(plain.finalState));
    expect(observed.events).toEqual(plain.events);
    expect(stateHash(initial)).toBe(hi);
  }, LONG);

  it("nested run() inside onStep and onBoundary: same saves, own counters", () => {
    const a0 = createColonyState(1, 3);
    const b0 = createColonyState(2, 3);
    const aloneA = serialize(run(a0, TICKS_PER_DAY + 20).finalState);
    const aloneB = serialize(run(b0, 30).finalState);
    let nestedSaves: string[] = [];
    const nestedStats: RunCopyStats[] = [];
    let outerStats: RunCopyStats | null = null;
    const nest = (): void => {
      nestedSaves.push(serialize(run(b0, 30, { onRunEnd: (s) => nestedStats.push(s) }).finalState));
    };
    let step = 0;
    const outer = run(a0, TICKS_PER_DAY + 20, {
      boundaryTicks: TICKS_PER_DAY,
      onStep: () => {
        if (++step % 400 === 0) nest();
      },
      onBoundary: nest,
      onRunEnd: (s) => {
        outerStats = s;
      },
    });
    expect(serialize(outer.finalState)).toBe(aloneA);
    expect(nestedSaves.length).toBeGreaterThan(1);
    expect(new Set(nestedSaves)).toEqual(new Set([aloneB]));
    expect(outerStats!.steps).toBe(TICKS_PER_DAY + 20);
    for (const s of nestedStats) expect(s.steps).toBe(30);
    nestedSaves = [];
  }, LONG);

  it("a throwing observer stops run(), rethrows, and leaves initial unchanged", () => {
    const initial = run(createColonyState(1, 3), 40).finalState;
    const hi = stateHash(initial);
    const lengths = [initial.eventLog.length, initial.decisionLog.length];
    let steps = 0;
    expect(() =>
      run(initial, 100, {
        onStep: () => {
          if (++steps === 17) throw new Error("observer boom");
        },
      }),
    ).toThrow("observer boom");
    expect(steps).toBe(17);
    expect([initial.eventLog.length, initial.decisionLog.length]).toEqual(lengths);
    expect(stateHash(initial)).toBe(hi);
  });

  it("saveBytes: off = no serialize; on = one serialize per boundary, matching serialize(state)", () => {
    const initial = createColonyState(1, 3);
    const off = recorder();
    run(initial, 2 * TICKS_PER_DAY, off.observer);
    expect(off.stats[0]!.boundarySerializeCalls).toBe(0);
    expect(off.boundaries.map((b) => b.saveBytes)).toEqual([null, null]);
    const on = recorder({ measureSaveBytes: true });
    const result = run(initial, 2 * TICKS_PER_DAY, on.observer);
    expect(on.stats[0]!.boundarySerializeCalls).toBe(2);
    expect(on.boundaries.length).toBe(2);
    const day1 = run(initial, TICKS_PER_DAY).finalState;
    const bytes = (s: SimulationState) => new TextEncoder().encode(serialize(s)).length;
    expect(on.boundaries[0]!.saveBytes).toBe(bytes(day1));
    expect(on.boundaries[1]!.saveBytes).toBe(bytes(result.finalState));
  }, LONG);

  it("a non-integer boundary is rejected", () => {
    expect(() => run(createColonyState(1, 3), 10, { boundaryTicks: 0 })).toThrow(/boundaryTicks/);
    expect(() => run(createColonyState(1, 3), 10, { boundaryTicks: 1.5 })).toThrow(/boundaryTicks/);
  });
});

describe("#196 save/load resume (§6 test 3), 3 colonists", () => {
  it("resume at day 1 and 2 of 3: same save; init copies the loaded logs, no alias", () => {
    const days = 3;
    const straight = serialize(run(createColonyState(1, 3), days * TICKS_PER_DAY).finalState);
    for (const at of [1, 2]) {
      const save = serialize(run(createColonyState(1, 3), at * TICKS_PER_DAY).finalState);
      const loaded = deserialize(save);
      const clock = countingClock(3);
      const r = recorder({ now: clock.now });
      const result = run(loaded, (days - at) * TICKS_PER_DAY, r.observer);
      expect(serialize(result.finalState)).toBe(straight);
      expect(r.start[0]!.initTimed).toBe(true);
      expect(r.start[0]!.initMs).toBe(3);
      expect(r.start[0]!.initCopiedEvent).toBe(loaded.eventLog.length);
      expect(r.start[0]!.initCopiedDecision).toBe(loaded.decisionLog.length);
      expect(result.finalState.eventLog).not.toBe(loaded.eventLog);
      expect(result.finalState.decisionLog).not.toBe(loaded.decisionLog);
      expect([loaded.eventLog.length, loaded.decisionLog.length]).toEqual([
        r.start[0]!.initialEventLogLength,
        r.start[0]!.initialDecisionLogLength,
      ]);
      expect(serialize(loaded)).toBe(save);
    }
  }, LONG);
});

describe("#196 save/load resume, 8 colonists x 10 days, seed 1, at day 3 and day 7 (D-196-IMPL-R2 P3-b)", () => {
  // Pinned from the archived baseline (_evidence-196/baseline-74965bf.jsonl, 8x10 seed 1) and from the
  // implementation evidence (_evidence-196-impl/resume-impl.jsonl): the loaded log lengths at day 3 and 7.
  const BASE_SHA256 = "3410ff3ebe9539c3a9222d5dc0187e351e856d097ae55b868f482a7c984fd4c3";
  const BASE_BYTES = 23180860;
  const LOADED: Record<number, readonly [number, number]> = { 3: [53490, 580], 7: [133066, 1260] };
  const days = 10;
  const bytes = (text: string): number => new TextEncoder().encode(text).length;

  it("straight run = baseline; resume at day 3 and 7 = straight; exact init timing and copy counts; no alias", () => {
    const straight = serialize(run(createColonyState(1, 8), days * TICKS_PER_DAY).finalState);
    expect(sha(straight)).toBe(BASE_SHA256);
    expect(bytes(straight)).toBe(BASE_BYTES);
    for (const at of [3, 7]) {
      const save = serialize(run(createColonyState(1, 8), at * TICKS_PER_DAY).finalState);
      const loaded = deserialize(save);
      const loadedEvent = loaded.eventLog;
      const loadedDecision = loaded.decisionLog;
      const [le, ld] = LOADED[at]!;
      expect([loaded.eventLog.length, loaded.decisionLog.length]).toEqual([le, ld]);
      const clock = countingClock(11);
      const r = recorder({ now: clock.now });
      const result = run(loaded, (days - at) * TICKS_PER_DAY, r.observer);
      const resumed = serialize(result.finalState);
      // Same save as the straight run, byte for byte.
      expect(resumed).toBe(straight);
      expect(sha(resumed)).toBe(BASE_SHA256);
      expect(bytes(resumed)).toBe(BASE_BYTES);
      // Ruling A: non-empty logs, so the init copy is timed with exactly 2 calls of the same clock.
      expect(clock.calls()).toBe(2);
      const start = r.start[0]!;
      expect(start.initTimed).toBe(true);
      expect(start.initMs).toBe(11);
      expect(start.initOwnedArrays).toBe(2);
      expect(start.initCopiedEvent).toBe(le);
      expect(start.initCopiedDecision).toBe(ld);
      const s = r.stats[0]!;
      expect(s.steps).toBe(((days - at) * TICKS_PER_DAY) / BASE_TICKS_PER_STEP);
      expect(s.initCopiedEvent).toBe(le);
      expect(s.initCopiedDecision).toBe(ld);
      expect(s.stepCopiedEvent + s.stepCopiedDecision).toBe(0);
      expect(s.ownedArrayChanges).toBe(0);
      expect(s.appendMismatchSteps).toBe(0);
      expect(s.appendedEvent).toBe(result.finalState.eventLog.length - le);
      expect(s.appendedDecision).toBe(result.finalState.decisionLog.length - ld);
      // No alias, and the loaded state is unchanged.
      expect(result.finalState.eventLog).not.toBe(loadedEvent);
      expect(result.finalState.decisionLog).not.toBe(loadedDecision);
      expect(loaded.eventLog).toBe(loadedEvent);
      expect(loaded.decisionLog).toBe(loadedDecision);
      expect([loaded.eventLog.length, loaded.decisionLog.length]).toEqual([le, ld]);
      expect(serialize(loaded)).toBe(save);
    }
  }, 300_000);
});
