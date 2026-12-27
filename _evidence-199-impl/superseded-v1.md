# Superseded v1 baseline run

`measure.script.ts` (v1) and `base-c*.{jsonl,log}` are **not used** by the compare step.

Cause: the hold bound read `NEED_TUNING.satisfaction`, a field that does not exist (the name is `satisfactionPoint`), so `bound` / `maxBound` were null and `overBound` was not evaluated. The v1 files are kept unchanged.

`measure-v2.script.ts` with `base-v2-*` (base) and `new-*` (code commit) replace them.
