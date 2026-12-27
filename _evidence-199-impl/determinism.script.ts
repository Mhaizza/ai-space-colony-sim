// D-199-IMPLEMENT — Gate C2 M7 (determinism), read-only use of prototype/src.
// Calls the existing checkColonyDeterminism (double run, save round-trip, verifyReplay,
// reversed roster order, save/load continuation at loadAtDay). Prints one JSON line; writes nothing.
// Run from <wt>/prototype; the label is the only argument that differs between base and new code:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-199-impl/determinism.script.ts m7 <colonists> <days> <seed> <loadAtDay> <label>
import { checkColonyDeterminism } from "../prototype/src/testing/colonyHealth.ts";

const argv = process.argv;
const at = argv.findIndex((a) => a === "m7");
if (at < 0) throw new Error("usage: m7 <colonists> <days> <seed> <loadAtDay>");
const [colonists, days, seed, loadAtDay] = argv.slice(at + 1, at + 5).map(Number);
const t0 = Date.now();
const r = checkColonyDeterminism(seed, colonists, days, loadAtDay);
console.log(JSON.stringify({
  label: argv[at + 5], colonists, seed, days, loadAtDay,
  doubleRunIdentical: r.doubleRunIdentical,
  saveRoundTripStable: r.saveRoundTripStable,
  replay: r.replay,
  rosterOrderIndependent: r.rosterOrderIndependent,
  saveLoadContinuationIdentical: r.saveLoadContinuationIdentical,
  finalSaveBytes: r.finalSaveBytes,
  wallMs: Date.now() - t0,
}));
