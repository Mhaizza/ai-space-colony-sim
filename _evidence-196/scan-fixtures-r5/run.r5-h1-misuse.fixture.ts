// #196 R5 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R4-1, H1 exception limits (mechanism only; fixture-H1-misuse is enabled for THIS fixture file only). Even with the
// exception enabled: a serialize site inside a loop of the boundary function FAILs (loop-position), and a call from
// another per-tick function (stepOnce) FAILs, which also pulls serialize into the closure, so its helper call FAILs.

export function run(a: never, steps: number): number {
  let n = 0;
  for (let s = 0; s < steps; s++) n += stepOnce(a);
  return n + boundarySaveBytes(a, 3);
}

function stepOnce(a: never): number {
  // @expect call-outside-run-only#guarded
  return serialize(a).length;
}

function boundarySaveBytes(a: never, k: number): number {
  let n = 0;
  for (let i = 0; i < k; i++) {
    // @expect call-outside-run-only#loop-position
    n += serialize(a).length;
  }
  return n;
}

function serialize(a: never): string {
  // @expect call-outside-run-only#guarded
  assertDecisionLogMatchesEventLog(a, a);
  return "";
}

function assertDecisionLogMatchesEventLog(a: never, b: never): void {
  void a; void b;
}
