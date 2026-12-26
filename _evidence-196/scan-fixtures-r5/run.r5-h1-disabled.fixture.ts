// #196 R5 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R4-1, H1 exception DEFINED but NOT enabled (as for src): the H1 shape of design §4.1 (opt-in saveBytes, one
// serialize per day boundary in a named boundary function) still FAILs, with the reason that the exception is
// disabled. Because the edge is followed, serialize's own O(L) helpers are in the per-tick closure and FAIL too.

export function run(a: never, steps: number, measureSaveBytes: boolean): number {
  let bytes = 0;
  for (let s = 0; s < steps; s++) {
    if (measureSaveBytes && (s + 1) % 1440 === 0) bytes += boundarySaveBytes(a);
  }
  return bytes;
}

function boundarySaveBytes(a: never): number {
  // @expect call-outside-run-only#boundary-exception
  return serialize(a).length;
}

function serialize(a: never): string {
  // @expect call-outside-run-only#guarded
  assertDecisionLogMatchesEventLog(a, a);
  return "";
}

function assertDecisionLogMatchesEventLog(a: never, b: never): void {
  void a; void b;
}
