// #196 B-run, m1 per-step counter rule (design/event-log-copy-performance.md §5.1 F3, §2.4).
// INTERNAL to run() and its tests. It takes only identity flags and lengths, never the logs.

/** What one run() step did to the two run-owned log arrays, judged by identity and length. */
export interface StepCopies {
  /** Records of the prior event log counted as copied: its length when the array object changed, else 0. */
  readonly copiedEvent: number;
  /** Same for the decision log. */
  readonly copiedDecision: number;
  /**
   * True when EITHER array object changed in this step, whatever its length. F3 requires the
   * same array object on every step, so a replaced EMPTY array is a change too, though it copies 0 records.
   */
  readonly arrayChanged: boolean;
}

/**
 * The m1 rule for one step: `sameEvent`/`sameDecision` say whether the step returned the very same
 * array object it was given; `lengthEvent`/`lengthDecision` are the prior lengths. The copy counts and
 * the identity change are separate: a zero-length replacement counts as a change with 0 copied records.
 */
export function countStepCopies(
  sameEvent: boolean,
  sameDecision: boolean,
  lengthEvent: number,
  lengthDecision: number,
): StepCopies {
  return {
    copiedEvent: sameEvent ? 0 : lengthEvent,
    copiedDecision: sameDecision ? 0 : lengthDecision,
    arrayChanged: !sameEvent || !sameDecision,
  };
}
