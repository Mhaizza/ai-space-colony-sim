// D-199-R3 N1 — equivalence check: the R2 harness output (c2-harness-74965bf.jsonl, inline
// classifier) versus the R3 harness output (r3-c2-harness-74965bf.jsonl, split-out classifier).
// Compares every field except wallMs (wall-clock time) and the two R3-only additions
// ("harness" and C2.M2_detail). Reads the two files given; writes nothing; exits 1 on any difference.
// Run from wt-design-199/prototype:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-199/c2-equivalence.script.ts eq <r2.jsonl> <r3.jsonl>
import { readFileSync } from "node:fs";

const argv = process.argv;
const at = argv.findIndex((a) => a === "eq");
if (at < 0) throw new Error("usage: eq <r2.jsonl> <r3.jsonl>");
const [fa, fb] = argv.slice(at + 1, at + 3);
const load = (f: string) => readFileSync(f, "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(",")}]`
  : v !== null && typeof v === "object" ? `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(",")}}`
  : JSON.stringify(v);
const strip = (o: Record<string, unknown>) => {
  const c = structuredClone(o);
  delete c.wallMs; delete c.harness;
  if (c.C2 && typeof c.C2 === "object") delete (c.C2 as Record<string, unknown>).M2_detail;
  return c;
};
const A = load(fa), B = load(fb);
let diff = 0;
if (A.length !== B.length) { diff++; console.log(JSON.stringify({ lineCountMismatch: [A.length, B.length] })); }
for (let i = 0; i < Math.min(A.length, B.length); i++) {
  const same = canon(strip(A[i])) === canon(strip(B[i]));
  if (!same) diff++;
  console.log(JSON.stringify({ line: i + 1, colonists: A[i].colonists, seed: A[i].seed, days: A[i].days, equalExceptWallMs: same,
    saveSha256: [A[i].saveSha256, B[i].saveSha256], M2: [A[i].C2.M2_harness_sameP_within_W, B[i].C2.M2_harness_sameP_within_W],
    M3noNeg: [A[i].C2.M3_entriesWithoutNegEvent, B[i].C2.M3_entriesWithoutNegEvent],
    M4: [A[i].C2.M4_harness_pairDirTicksPastWindowNoNegEvent, B[i].C2.M4_harness_pairDirTicksPastWindowNoNegEvent],
    M4viol: [A[i].C2.M4_harness_violations, B[i].C2.M4_harness_violations],
    M4b1: [A[i].C2.M4b1, B[i].C2.M4b1], M4b2: [A[i].C2.M4b2, B[i].C2.M4b2], r3_M2_detail: B[i].C2.M2_detail }));
}
console.log(JSON.stringify({ summary: true, r2: fa, r3: fb, lines: [A.length, B.length], differing: diff, ignored: ["wallMs", "harness", "C2.M2_detail"] }));
if (diff > 0) process.exit(1);
