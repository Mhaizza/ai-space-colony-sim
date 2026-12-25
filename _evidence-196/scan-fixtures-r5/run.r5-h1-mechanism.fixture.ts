// #196 R5 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R4-1, H1 exception MECHANISM only. The allowlist entry fixture-H1-mechanism is enabled for THIS fixture file only
// (fixtureOnly; a scan of src ignores it, and the src entry H1-saveBytes stays disabled). It shows what the
// exception would admit if the owner chose H1: ONE serialize site in the named boundary function. A second site is
// over-count. Because the admitted edge is not followed, serialize's own reads are F3-d (reported, not FAIL).

export function run(a: never, steps: number, measureSaveBytes: boolean): number {
  let bytes = 0;
  for (let s = 0; s < steps; s++) {
    if (measureSaveBytes && (s + 1) % 1440 === 0) bytes += boundarySaveBytes(a);
  }
  return bytes;
}

function boundarySaveBytes(a: never): number {
  // @expect-allowed call-outside-run-only
  const first = serialize(a).length;
  // @expect call-outside-run-only#over-count
  const second = serialize(a).length;
  return first + second;
}

function serialize(a: never): string {
  // @expect-allowed call-outside-run-only
  assertDecisionLogMatchesEventLog(a, a);
  // @expect-allowed call-outside-run-only
  return String(encodeEventLog(a).length);
}

function assertDecisionLogMatchesEventLog(a: never, b: never): void {
  void a; void b;
}

function encodeEventLog(a: never): readonly unknown[] {
  void a;
  return [];
}
