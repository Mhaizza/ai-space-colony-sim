// #196 R3 supplementary baseline at 74965bf (design evidence only; changes no file under prototype/, writes no file).
// Run from prototype/ as:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-196/baseline-supplement.script.ts normal    <colonists> <days> <seed>
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-196/baseline-supplement.script.ts savebytes <colonists> <days> <seed>
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-196/baseline-supplement.script.ts compare   <normal.jsonl> <savebytes.jsonl> <baseline.jsonl>
// normal / savebytes print one JSON line; compare prints one JSON document. Paths for compare are relative to prototype/.
//
// normal: same harness call as baseline-74965bf.script.ts (runColonyHealth with now = performance.now, no per-day save),
//   but it keeps EVERY DayHealth field, including the relationship extrema (pairsWithRecord, minAffinity, maxAffinity,
//   hostileOrFracturedDirections) and both log counts, which the §2.2 script did not keep (Jarvis finding on §6 test 10).
//   After the run (outside every wallMs) it times the N5 init copy: slice() of the final eventLog and decisionLog,
//   3 times each, i.e. the O(L0) copy a B-run run() would make when it starts from that state.
// savebytes: the same run with measureSaveEachDay: true, in its own process, so saveBytes is recorded for every day.
//   Its wallMs is printed but is NOT comparable with normal rounds (serialize of a 12-23 MB save per day changes the
//   heap); only the counts and saveBytes are evidence from this mode.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runColonyHealth } from "../prototype/src/testing/colonyHealth.ts";
import { createColonyState } from "../prototype/src/testing/colonyFixture.ts";
import { serialize } from "../prototype/src/core/serialization.ts";

const BASE = "74965bf52500613fb3e772b355b9851e0d3eae1f";
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const argv = process.argv;
const mi = argv.findIndex((a) => a === "normal" || a === "savebytes" || a === "compare");
if (mi < 0) throw new Error("mode must be normal, savebytes or compare");
const mode = argv[mi];

if (mode === "normal" || mode === "savebytes") {
  const [colonists, days, seed] = argv.slice(mi + 1, mi + 4).map(Number);
  const t0 = performance.now();
  const r = runColonyHealth(createColonyState(seed, colonists), { days, now: () => performance.now(), measureSaveEachDay: mode === "savebytes" });
  const totalMs = performance.now() - t0;
  const save = serialize(r.finalState);
  const out: Record<string, unknown> = { base: BASE, runtime: "bun " + Bun.version, mode, colonists, days, seed,
    foodOutTick: r.foodOutTick, totalMs, finalSaveBytes: Buffer.byteLength(save, "utf8"), finalSaveSha256: sha(save),
    wallMsComparable: mode === "normal", rows: r.days };
  if (mode === "normal") {
    const e = r.finalState.eventLog, d = r.finalState.decisionLog;
    const time = (a: readonly unknown[]) => { const t = performance.now(); const c = a.slice(); const ms = performance.now() - t; if (c.length !== a.length) throw new Error("copy length"); return Math.round(ms * 1000) / 1000; };
    out.initCopyProbe = { note: "slice() of the final logs, after the run, outside wallMs; = F3-a cost for a run() that starts from this state",
      L0e: e.length, L0d: d.length, eventLogSliceMs: [time(e), time(e), time(e)], decisionLogSliceMs: [time(d), time(d), time(d)] };
  }
  console.log(JSON.stringify(out));
} else {
  const [normalPath, savePath, basePath] = argv.slice(mi + 1, mi + 4);
  const lines = (p: string) => readFileSync(p, "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
  const normal = lines(normalPath), saves = lines(savePath), base = lines(basePath);
  const key = (x: { colonists: number; days: number; seed: number }) => `${x.colonists}x${x.days}s${x.seed}`;
  const COUNT_FIELDS = ["day", "foodPhase", "events", "decisions", "eventLogRecords", "decisionLogRecords"];
  const DAY_FIELDS = ["day", "foodPhase", "foodStockAtDayEnd", "events", "decisions", "higherPriorityConditions", "suspensionOverflows",
    "blockages", "completions", "socialOffersCreated", "socialOffersResolved", "socialOffersAccepted", "confrontations", "pairsConfronting",
    "pairsWithRecord", "minAffinity", "maxAffinity", "hostileOrFracturedDirections", "eventLogRecords", "decisionLogRecords"];
  const configs: unknown[] = [];
  let allOk = true;
  for (const n of normal) {
    const k = key(n);
    const bs = base.filter((b) => key(b) === k);
    const s = saves.find((x) => key(x) === k);
    const vsBase = bs.map((b) => ({ round: b.round,
      foodOutTick: b.foodOutTick === n.foodOutTick, finalSaveSha256: b.finalSaveSha256 === n.finalSaveSha256, finalSaveBytes: b.finalSaveBytes === n.finalSaveBytes,
      dayCounts: b.rows.length === n.rows.length && b.rows.every((row: Record<string, unknown>, i: number) => COUNT_FIELDS.every((f) => row[f] === n.rows[i][f])) }));
    const vsSave = s ? {
      foodOutTick: s.foodOutTick === n.foodOutTick, finalSaveSha256: s.finalSaveSha256 === n.finalSaveSha256,
      dayFields: s.rows.length === n.rows.length && s.rows.every((row: Record<string, unknown>, i: number) => DAY_FIELDS.every((f) => row[f] === n.rows[i][f])),
      lastDaySaveBytesEqualsFinalSaveBytes: s.rows[s.rows.length - 1].saveBytes === n.finalSaveBytes,
      everyDayHasSaveBytes: s.rows.every((row: Record<string, unknown>) => typeof row.saveBytes === "number"),
      normalHasNoSaveBytes: n.rows.every((row: Record<string, unknown>) => row.saveBytes === null),
    } : null;
    const ok = bs.length === 3 && vsBase.every((v) => v.foodOutTick && v.finalSaveSha256 && v.finalSaveBytes && v.dayCounts) &&
      vsSave !== null && Object.values(vsSave).every(Boolean);
    if (!ok) allOk = false;
    configs.push({ config: k, baseRounds: bs.length, vsBase, vsSavebytesRun: vsSave, ok });
  }
  console.log(JSON.stringify({ mode, base: BASE, files: { normal: normalPath, savebytes: savePath, baseline: basePath },
    countFieldsVsBaseline: COUNT_FIELDS, dayFieldsNormalVsSavebytes: DAY_FIELDS, configs: configs.length, allOk, results: configs }, null, 1));
}
