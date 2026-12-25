#!/usr/bin/env bash
# #196 R3 evidence runner (N4). Run from the worktree root with Git Bash, in the foreground, one process at a time:
#   bash _evidence-196/reproduce-r3.sh checks            <out.json>                     # §2.5 checks again (copy-probe.script.ts, as R2)
#   bash _evidence-196/reproduce-r3.sh scan              <out.json>                     # m3 lexical scan of prototype/src
#   bash _evidence-196/reproduce-r3.sh fixtures          <out.json>                     # m3 scan against scan-fixtures/
#   bash _evidence-196/reproduce-r3.sh hidden-copy       <out.jsonl> <colonists> <days> <seed> <rounds>   # m1/m4/F1 probe
#   bash _evidence-196/reproduce-r3.sh supplement-matrix <out.jsonl>                    # normal baseline, 6 configs, all DayHealth fields
#   bash _evidence-196/reproduce-r3.sh savebytes-matrix  <out.jsonl>                    # measureSaveEachDay, 6 configs, separate processes
#   bash _evidence-196/reproduce-r3.sh compare           <out.json> <normal.jsonl> <savebytes.jsonl> <baseline.jsonl>
# Output and input names are file names inside _evidence-196/.
# Differences from reproduce.sh (R2):
#   - The output file is created only AFTER every process of the mode has succeeded: stdout is collected in a shell
#     variable (command substitution, a pipe, no temp file) and written once with noclobber. A failed run leaves no
#     output file, so the same output name can be used again (R2's `> "$out"` left an empty file behind on failure).
#   - It refuses an existing output path (exit 2) and never deletes or rewrites any file. Each rerun takes a NEW name.
#   - Every invocation appends its exact command, start/end time and exit status to _evidence-196/run-log-r3.txt.
set -euo pipefail
set -o noclobber
here="$(cd "$(dirname "$0")" && pwd)"
log="$here/run-log-r3.txt"
mode="${1:?mode}"; name="${2:?output name}"; shift 2
out="$here/$name"
stamp() { date '+%Y-%m-%dT%H:%M:%S%z'; }
echo "$(stamp) start: bash _evidence-196/reproduce-r3.sh $mode $name${*:+ $*}" >> "$log"
if [ -e "$out" ]; then
  echo "refusing: $name exists" >&2
  echo "$(stamp) refused (exit 2): $name exists" >> "$log"
  exit 2
fi
cd "$here/../prototype"
export BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
fail() { echo "$(stamp) FAILED (exit $1): $mode $name; no output written" >> "$log"; exit "$1"; }
acc=""
add() { acc+="$1"$'\n'; }
case "$mode" in
  checks)
    r="$(bun -e "$(cat "$here/copy-probe.script.ts")" -- checks)" || fail $?
    add "$r" ;;
  scan)
    r="$(bun ../_evidence-196/copy-scan.script.ts scan src ../_evidence-196/copy-scan-allowlist-r3.json)" || fail $?
    add "$r" ;;
  fixtures)
    r="$(bun ../_evidence-196/copy-scan.script.ts fixtures ../_evidence-196/scan-fixtures ../_evidence-196/copy-scan-allowlist-r3.json)" || fail $?
    add "$r" ;;
  hidden-copy)
    for round in $(seq 1 "$4"); do
      echo "$(stamp)   hidden-copy colonists=$1 days=$2 seed=$3 round=$round" >> "$log"
      r="$(bun ../_evidence-196/hidden-copy-probe.script.ts probe "$1" "$2" "$3" "$round")" || fail $?
      add "$r"
    done ;;
  supplement-matrix|savebytes-matrix)
    sub="normal"; [ "$mode" = "savebytes-matrix" ] && sub="savebytes"
    for cfg in "8 10" "3 14"; do for seed in 1 2 3; do
      set -- $cfg
      echo "$(stamp)   $sub colonists=$1 days=$2 seed=$seed" >> "$log"
      r="$(bun ../_evidence-196/baseline-supplement.script.ts "$sub" "$1" "$2" "$seed")" || fail $?
      add "$r"
    done; done ;;
  compare)
    r="$(bun ../_evidence-196/baseline-supplement.script.ts compare "../_evidence-196/$1" "../_evidence-196/$2" "../_evidence-196/$3")" || fail $?
    add "$r" ;;
  *) echo "unknown mode $mode" >&2; echo "$(stamp) unknown mode (exit 2)" >> "$log"; exit 2 ;;
esac
printf '%s' "$acc" > "$out"
echo "$(stamp) end ok: wrote $name ($(wc -c < "$out") bytes)" >> "$log"
