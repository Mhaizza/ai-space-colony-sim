// D-199-IMPLEMENT-R2 §1-2: turns off only the ADR-30 hold (trigger 6 = plain ADR-28 D2). No source file is changed.
// Use: bun test --preload ../_evidence-199-impl/rc-holdoff.preload.ts <test files>
import { mock } from "bun:test";
import * as decide from "../prototype/src/decision/decide.js";

const real = { ...decide };

mock.module("../prototype/src/decision/decide.js", () => ({
  ...real,
  suspensionResolves: (...[, , suspended, candidates, skills, snapshot]: Parameters<typeof real.suspensionResolves>) =>
    !real.outranksActionably(candidates, suspended.tier, skills, snapshot),
}));
console.log("rc-holdoff: ADR-30 hold is OFF");
