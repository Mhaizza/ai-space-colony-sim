// D-199-R2 — Gate C2 M7 (determinism) on 74965bf, read-only use of prototype/src.
// Calls the existing checkColonyDeterminism (double run, save round-trip, verifyReplay,
// reversed roster order, save/load continuation at loadAtDay). Prints one JSON line; writes nothing.
// Run from wt-design-199/prototype:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-199/determinism.script.ts m7 <colonists> <days> <seed> <loadAtDay>
import { checkColonyDeterminism } from "../prototype/src/testing/colonyHealth.ts";

const argv = process.argv;
const at = argv.findIndex((a) => a === "m7");
if (at < 0) throw new Error("usage: m7 <colonists> <days> <seed> <loadAtDay>");
const [colonists, days, seed, loadAtDay] = argv.slice(at + 1, at + 5).map(Number);
const t0 = Date.now();
const r = checkColonyDeterminism(seed, colonists, days, loadAtDay);
console.log(JSON.stringify({
  base: "74965bf", colonists, seed, days, loadAtDay,
  doubleRunIdentical: r.doubleRunIdentical,
  saveRoundTripStable: r.saveRoundTripStable,
  replay: r.replay,
  rosterOrderIndependent: r.rosterOrderIndependent,
  saveLoadContinuationIdentical: r.saveLoadContinuationIdentical,
  finalSaveBytes: r.finalSaveBytes,
  wallMs: Date.now() - t0,
}));
