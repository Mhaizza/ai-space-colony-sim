// #196 implementation fixture (m3 evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R5-2: jsonValueEqual (save-time deep comparison, no log-length guard of its own) is now guarded: a call from the
// per-tick closure FAILs, directly, transitively and as a generic call; a call outside the closure is reported (F3-d).

export function tick(a: unknown, b: unknown): boolean {
  // @expect call-outside-run-only#guarded
  return jsonValueEqual(a, b) && checkStep(a, b);
}

function checkStep(a: unknown, b: unknown): boolean {
  // @expect call-outside-run-only#guarded
  return jsonValueEqual<unknown>(a, b);
}

export function onLoad(a: unknown, b: unknown): boolean {
  // @expect-allowed call-outside-run-only
  return jsonValueEqual(a, b);
}

function jsonValueEqual<T>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
