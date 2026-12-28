// D-199-IMPLEMENT-R2 §3: values for runOwned.test.ts P3-b (8 colonists x 10 days, seed 1) on the new rule.
// One process = one straight run plus resume at day 3 and day 7. Run at least twice and compare the lines.
// Use (from <wt>/prototype): bun ../_evidence-199-impl/pin-runowned.script.ts <label>
import { createHash } from "node:crypto";
import { TICKS_PER_DAY } from "../prototype/src/config/constants.js";
import { deserialize, serialize } from "../prototype/src/core/serialization.js";
import { run } from "../prototype/src/simulation/run.js";
import { createColonyState } from "../prototype/src/testing/colonyFixture.js";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const days = 10;
const straight = serialize(run(createColonyState(1, 8), days * TICKS_PER_DAY).finalState);
const resumes = [3, 7].map((at) => {
  const save = serialize(run(createColonyState(1, 8), at * TICKS_PER_DAY).finalState);
  const loaded = deserialize(save);
  const counts = [loaded.eventLog.length, loaded.decisionLog.length];
  const resumed = serialize(run(loaded, (days - at) * TICKS_PER_DAY).finalState);
  return { day: at, loadedCounts: counts, resumedByteEqualToStraight: resumed === straight, loadedStateUnchanged: serialize(loaded) === save };
});
console.log(JSON.stringify({ label: process.argv[2] ?? "", colonists: 8, seed: 1, days, sha256: sha(straight), bytes: Buffer.byteLength(straight), resumes }));
