
import { runColonyHealth } from "./src/testing/colonyHealth.ts";
import { createColonyState } from "./src/testing/colonyFixture.ts";
const [colonists, days, seed] = process.argv.slice(-3).map(Number);
const orig = Array.prototype.concat; let concatMs = 0, concatCalls = 0, copiedElems = 0;
Array.prototype.concat = function (...a) { const t = performance.now(); const r = orig.apply(this, a); concatMs += performance.now() - t; concatCalls++; copiedElems += r.length; return r; };
const marks = [];
const r = runColonyHealth(createColonyState(seed, colonists), { days, now: () => { marks.push([concatMs, concatCalls, copiedElems]); return performance.now(); } });
Array.prototype.concat = orig;
const rows = r.days.map((d, i) => { const a = marks[2*i], b = marks[2*i+1]; return { day: d.day, foodPhase: d.foodPhase, eventLogRecords: d.eventLogRecords, wallMs: +d.wallMs.toFixed(1), concatMs: +(b[0]-a[0]).toFixed(1), concatCalls: b[1]-a[1], concatResultElems: b[2]-a[2], concatShare: +((b[0]-a[0])/d.wallMs).toFixed(3) }; });
console.log(JSON.stringify({ base: "74965bf52500613fb3e772b355b9851e0d3eae1f", runtime: "bun " + Bun.version, note: "in-memory Array.prototype.concat timing wrapper; wrapper overhead included in wallMs", colonists, days, seed, rows }));
