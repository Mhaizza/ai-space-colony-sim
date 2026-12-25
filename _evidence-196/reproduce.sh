#!/usr/bin/env bash
# #196 evidence runner. Run from the worktree root with Git Bash, in the foreground, one process at a time:
#   bash _evidence-196/reproduce.sh baseline-matrix   <out.jsonl> <out.log>   # §2.1 original: 3 rounds x {8x10, 3x14} x seeds 1-3
#   bash _evidence-196/reproduce.sh baseline-one      <out.jsonl> <colonists> <days> <seed> <round>
#   bash _evidence-196/reproduce.sh attribution       <out.jsonl> <colonists> <days> <seed>   # §2.3 original concat wrapper
#   bash _evidence-196/reproduce.sh copies-matrix     <out.jsonl>                             # §2.4 identity/length copy counter, {8x10, 3x14} x seeds 1-3
#   bash _evidence-196/reproduce.sh copies            <out.jsonl> <colonists> <days> <seed>   # §2.4 one config
#   bash _evidence-196/reproduce.sh checks            <out.json>                              # §2.5 P2 and init-copy checks
# Output paths are file names inside _evidence-196/. The runner refuses to touch an existing output file.
# Each script file is passed verbatim to `bun -e` from prototype/, which is how the 2026-12-25 baseline
# (18:38) and attribution (18:46) were run. BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 turns off Bun's cache dir.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
mode="$1"; out="$here/$2"; shift 2
if [ -e "$out" ]; then echo "refusing: $out exists" >&2; exit 2; fi
cd "$here/../prototype"
export BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
case "$mode" in
  baseline-matrix)
    log="$here/$1"
    if [ -e "$log" ]; then echo "refusing: $log exists" >&2; exit 2; fi
    SCRIPT="$(cat "$here/baseline-74965bf.script.ts")"
    {
      echo "start $(date -Iseconds)"
      for round in 1 2 3; do for cfg in "8 10" "3 14"; do for seed in 1 2 3; do
        set -- $cfg
        echo "run colonists=$1 days=$2 seed=$seed round=$round at $(date -Iseconds)"
        bun -e "$SCRIPT" -- "$1" "$2" "$seed" "$round" >> "$out" || echo "FAILED exit=$?"
      done; done; done
      echo "end $(date -Iseconds)"
    } > "$log" 2>&1 ;;
  baseline-one) bun -e "$(cat "$here/baseline-74965bf.script.ts")" -- "$1" "$2" "$3" "$4" >> "$out" ;;
  attribution)  bun -e "$(cat "$here/attribution-concat-74965bf.script.ts")" -- "$1" "$2" "$3" >> "$out" ;;
  copies-matrix)
    SCRIPT="$(cat "$here/copy-probe.script.ts")"
    for cfg in "8 10" "3 14"; do for seed in 1 2 3; do
      set -- $cfg
      echo "copies colonists=$1 days=$2 seed=$seed at $(date -Iseconds)" >&2
      bun -e "$SCRIPT" -- copies "$1" "$2" "$seed" >> "$out"
    done; done ;;
  copies)       bun -e "$(cat "$here/copy-probe.script.ts")" -- copies "$1" "$2" "$3" >> "$out" ;;
  checks)       bun -e "$(cat "$here/copy-probe.script.ts")" -- checks > "$out" ;;
  *) echo "unknown mode $mode" >&2; exit 2 ;;
esac
