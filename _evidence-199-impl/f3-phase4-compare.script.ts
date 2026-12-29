// D-199-IMPLEMENT-R3 — gates and tables for the Phase-4 F3 runs. Reads evidence only; writes nothing; prints one JSON document.
// Run from <wt>/prototype: bun ../_evidence-199-impl/f3-phase4-compare.script.ts [c3-s1 ...]   (no argument = all 8 configs)
// Exit code 1 when any gate fails.
import { readFileSync } from "node:fs";

const ALL = ["c3-s1", "c3-s2", "c3-s3", "c3-s17", "c8-s1", "c8-s2", "c8-s3", "c8-s17"];
// The first c3-s1 run (no suffix) failed on a wrapper bug and is kept; -a2 is the valid one.
const RUN: Record<string, string> = { "c3-s1": "f3-phase4-c3-s1-a2" };
const args = process.argv.slice(2);
const configs = args.length === 0 ? ALL : args;
const dir = new URL(".", import.meta.url);
const lines = (name: string) => readFileSync(new URL(name, dir), "utf8").split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));

type Segment = { kind: "real" | "preStart" | "paused"; start: number; end: number; length: number; reason: string; suspendedKey: string; suspendedTier: number; outrankers: { key: string; tier: number; sameNeed: boolean; ticks: number }[] };
type Hold = { colonist: string; key: string; needId: "hunger" | "rest"; adoptedAt: number; levelAtAdoption: number; bound: number; firstHeld: number; endTick: number | null; endReason: string; segments: Segment[] };

const failures: string[] = [];
const count = (list: string[]) => list.reduce<Record<string, number>>((r, k) => ((r[k] = (r[k] ?? 0) + 1), r), {});
const max = (list: number[]) => (list.length === 0 ? null : Math.max(...list));
const metrics: unknown[] = [];
const table: unknown[] = [];
const goalSums: unknown[] = [];
const notCounted: unknown[] = []; // every preStart and paused segment
const intervals: unknown[] = []; // every wide interval and how it splits
const failing: unknown[] = [];

for (const cfg of configs) {
  const out = lines(`${RUN[cfg] ?? `f3-phase4-${cfg}`}.jsonl`);
  const run = out.find((o) => o.harness === "d199impl");
  const f3 = out.find((o) => o.harness === "d199-f3-phase4");
  const [base] = lines(`new-${cfg}.jsonl`);
  const gate = (ok: boolean, what: string) => { if (!ok) failures.push(`${cfg}: ${what}`); };
  if (run === undefined || f3 === undefined) { failures.push(`${cfg}: missing record`); continue; }

  const keys = [...new Set([...Object.keys(base), ...Object.keys(run)])].filter((k) => k !== "label" && k !== "wallMs");
  const diff = keys.filter((k) => JSON.stringify(base[k]) !== JSON.stringify(run[k]));
  gate(diff.length === 0, `metric fields differ: ${diff.join(",")}`);
  gate(run.crashed === null, `crashed: ${run.crashed}`);
  gate(f3.failure === null, `wrapper failure: ${f3.failure}`);
  gate(f3.wrappersNeverCalled.length === 0, `never called: ${f3.wrappersNeverCalled.join(",")}`);
  gate(f3.finalTick === run.finalTick, "final tick differs");
  gate(f3.saves.length === 1 && f3.saves[0].sha256 === base.saveSha256 && run.saveSha256 === base.saveSha256, "save SHA-256 differs");
  metrics.push({ cfg, fieldsCompared: keys.length, differing: diff, baseSha256: base.saveSha256, runSha256: run.saveSha256, serializedSha256: f3.saves[0]?.sha256, serializedBytes: f3.saves[0]?.bytes, baseBytes: base.saveBytes ?? "not recorded" });

  for (const need of ["hunger", "rest"] as const) {
    const holds: Hold[] = f3.holds.filter((h: Hold) => h.needId === need);
    const wideBase = base.holds[need];
    const ended = holds.filter((h) => h.endTick !== null);
    const wideLength = (h: Hold) => h.endTick! - h.adoptedAt;
    // The Phase-4 holds, counted from adoption, must reproduce the old wide intervals.
    gate(ended.length === wideBase.closed, `${need}: wide count ${ended.length} != ${wideBase.closed}`);
    gate(max(ended.map(wideLength)) === wideBase.maxLength, `${need}: wide max differs`);
    gate(max(ended.map((h) => h.bound)) === wideBase.maxBound, `${need}: wide max bound differs`);
    const wideReasons = count(ended.map((h) => h.endReason));
    gate(JSON.stringify(Object.entries(wideReasons).sort()) === JSON.stringify(Object.entries(wideBase.reasons).sort()), `${need}: wide reasons differ`);
    gate(holds.length - ended.length === wideBase.openAtEnd.length, `${need}: open count differs`);
    if (wideBase.longest !== null) {
      const l = wideBase.longest;
      gate(ended.some((h) => h.colonist === l.colonist && h.adoptedAt === l.adoptedAt && h.endTick === l.end && h.bound === l.bound), `${need}: longest wide interval not reproduced`);
    }

    const real: { h: Hold; s: Segment }[] = [];
    const preStart: { h: Hold; s: Segment }[] = [];
    const paused: { h: Hold; s: Segment }[] = [];
    for (const h of holds) {
      let at = h.firstHeld;
      for (const s of h.segments) {
        gate(s.start === at && s.length === s.end - s.start && s.length > 0, `${need}: segments not contiguous ${h.colonist}@${h.adoptedAt}`);
        at = s.end;
        (s.kind === "real" ? real : s.kind === "paused" ? paused : preStart).push({ h, s });
        const bad = s.reason === "other" || (s.kind === "real" && (s.length > h.bound || !["completion", "blockage", "trigger2", "paused", "open"].includes(s.reason)));
        if (bad) failing.push({ cfg, colonist: h.colonist, key: h.key, adoptedAt: h.adoptedAt, bound: h.bound, ...s });
        if (s.kind !== "real") {
          notCounted.push([cfg, h.colonist, need, h.adoptedAt, s.kind, s.start, s.end, s.length, s.reason, s.suspendedKey, s.suspendedTier,
            s.outrankers.map((o) => `${o.key}/t${o.tier}/${o.sameNeed ? "sameNeed" : "other"}x${o.ticks}`).join(" ")]);
        }
      }
      if (h.endTick !== null) gate(at === h.endTick, `${need}: segments do not reach the end ${h.colonist}@${h.adoptedAt}`);
      gate(h.endReason !== "other", `${need}: hold ended other ${h.colonist}@${h.adoptedAt}`);
      const mine = h.segments.filter((s) => s.kind === "real");
      const sum = mine.reduce((n, s) => n + s.length, 0);
      if (mine.length > 1) goalSums.push({ cfg, colonist: h.colonist, need, adoptedAt: h.adoptedAt, realSegments: mine.length, sum, bound: h.bound, sumOverBound: sum > h.bound });
      intervals.push([cfg, h.colonist, need, h.adoptedAt, h.levelAtAdoption, h.bound, h.endTick, h.endTick === null ? null : wideLength(h),
        h.firstHeld - h.adoptedAt, h.segments.map((s) => `${s.kind}:${s.start}-${s.end}=${s.length}:${s.reason}`).join(" "), h.endReason]);
    }
    const longest = real.reduce<{ h: Hold; s: Segment } | null>((m, x) => (m === null || x.s.length > m.s.length ? x : m), null);
    const reasons = count(real.map((x) => x.s.reason));
    table.push({
      cfg, need,
      wide: ended.length, wideMax: max(ended.map(wideLength)), wideMaxBound: max(ended.map((h) => h.bound)), wideOpen: holds.length - ended.length,
      real: real.length, realMax: longest?.s.length ?? null, boundOfRealMax: longest?.h.bound ?? null, minSlack: real.length === 0 ? null : Math.min(...real.map((x) => x.h.bound - x.s.length)),
      completion: reasons.completion ?? 0, blockage: reasons.blockage ?? 0, trigger2: reasons.trigger2 ?? 0, endedByPause: reasons.paused ?? 0, open: reasons.open ?? 0, other: reasons.other ?? 0,
      overBound: real.filter((x) => x.s.length > x.h.bound).length,
      preStart: preStart.length, preStartMax: max(preStart.map((x) => x.s.length)),
      paused: paused.length, pausedMax: max(paused.map((x) => x.s.length)), pausedReasons: count(paused.map((x) => x.s.reason)),
      pausedOutranker: count(paused.flatMap((x) => x.s.outrankers.map((o) => `${o.key}/t${o.tier}/${o.sameNeed ? "sameNeed" : "other"}`))),
      preStartOutranker: count(preStart.flatMap((x) => x.s.outrankers.map((o) => `${o.key}/t${o.tier}/${o.sameNeed ? "sameNeed" : "other"}`))),
      lead: count(holds.map((h) => String(h.firstHeld - h.adoptedAt))),
    });
  }
}

if (failing.length > 0) failures.push(`${failing.length} failing segment(s)`);
const rows = (list: unknown[]) => `[\n${list.map((x) => `  ${JSON.stringify(x)}`).join(",\n")}\n ]`;
console.log(`{
 "harness": "d199-f3-phase4-compare",
 "configs": ${JSON.stringify(configs)},
 "pass": ${failures.length === 0},
 "failures": ${JSON.stringify(failures)},
 "failingSegments": ${rows(failing)},
 "metrics": ${rows(metrics)},
 "table": ${rows(table)},
 "goalsWithSeveralRealSegments": ${rows(goalSums)},
 "notCountedColumns": ["cfg","colonist","need","adoptedAt","kind","start","end","length","reason","suspendedKey","suspendedTier","outrankers"],
 "notCounted": ${rows(notCounted)},
 "intervalColumns": ["cfg","colonist","need","adoptedAt","levelAtAdoption","bound","endTick","wideLength","leadTicks","segments","endReason"],
 "intervals": ${rows(intervals)}
}`);
if (failures.length > 0) process.exitCode = 1;
