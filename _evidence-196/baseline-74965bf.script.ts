
import { createHash } from "node:crypto";
import { runColonyHealth } from "./src/testing/colonyHealth.ts";
import { createColonyState } from "./src/testing/colonyFixture.ts";
import { serialize } from "./src/core/serialization.ts";
const [colonists, days, seed, round] = process.argv.slice(-4).map(Number);
const t0 = performance.now();
const r = runColonyHealth(createColonyState(seed, colonists), { days, now: () => performance.now() });
const totalMs = performance.now() - t0;
const save = serialize(r.finalState);
console.log(JSON.stringify({
  base: "74965bf52500613fb3e772b355b9851e0d3eae1f", runtime: "bun " + Bun.version, colonists, days, seed, round,
  foodOutTick: r.foodOutTick, totalMs,
  finalSaveBytes: Buffer.byteLength(save, "utf8"), finalSaveSha256: createHash("sha256").update(save, "utf8").digest("hex"),
  rows: r.days.map(d => ({ day: d.day, foodPhase: d.foodPhase, events: d.events, decisions: d.decisions,
    eventLogRecords: d.eventLogRecords, decisionLogRecords: d.decisionLogRecords, wallMs: d.wallMs })),
}));
