#!/usr/bin/env bash
# #196 R4 evidence runner. Run from the worktree root with Git Bash, in the foreground, one process at a time:
#   bash _evidence-196/reproduce-r4.sh scan      <out.json>                                     # m3 R4 scan of prototype/src
#   bash _evidence-196/reproduce-r4.sh fixtures  <out.json> <fixture dir>                       # m3 R4 scan of scan-fixtures or scan-fixtures-r4
#   bash _evidence-196/reproduce-r4.sh dayprobe  <out.jsonl> <colonists> <days> <seed> <round>  # ONE round of the day-level probe
# Output and input names are names inside _evidence-196/.
# Same rules as reproduce-r3.sh: output is written once, only after success, with noclobber; an existing output name is
# refused (exit 2); nothing is deleted or rewritten. Every invocation appends its exact command, start/end time and
# exit status to _evidence-196/run-log-r4.txt (run-log-r3.txt is not touched). R3-6: optional arguments are logged as
# ${*:+ $*}, so a line never ends with a space.
set -euo pipefail
set -o noclobber
here="$(cd "$(dirname "$0")" && pwd)"
log="$here/run-log-r4.txt"
mode="${1:?mode}"; name="${2:?output name}"; shift 2
out="$here/$name"
stamp() { date '+%Y-%m-%dT%H:%M:%S%z'; }
echo "$(stamp) start: bash _evidence-196/reproduce-r4.sh $mode $name${*:+ $*}" >> "$log"
if [ -e "$out" ]; then
  echo "refusing: $name exists" >&2
  echo "$(stamp) refused (exit 2): $name exists" >> "$log"
  exit 2
fi
cd "$here/../prototype"
export BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
fail() { echo "$(stamp) FAILED (exit $1): $mode $name; no output written" >> "$log"; exit "$1"; }
case "$mode" in
  scan)
    r="$(bun ../_evidence-196/copy-scan-r4.script.ts scan src ../_evidence-196/copy-scan-allowlist-r4.json)" || fail $? ;;
  fixtures)
    case "${1:-}" in scan-fixtures|scan-fixtures-r4) ;; *) echo "$(stamp) bad fixture dir (exit 2)" >> "$log"; exit 2 ;; esac
    r="$(bun ../_evidence-196/copy-scan-r4.script.ts fixtures "../_evidence-196/$1" ../_evidence-196/copy-scan-allowlist-r4.json)" || fail $? ;;
  dayprobe)
    r="$(bun ../_evidence-196/hidden-copy-day-probe.script.ts dayprobe "$1" "$2" "$3" "$4")" || fail $? ;;
  *) echo "unknown mode $mode" >&2; echo "$(stamp) unknown mode (exit 2)" >> "$log"; exit 2 ;;
esac
printf '%s\n' "$r" > "$out"
echo "$(stamp) end ok: wrote $name ($(wc -c < "$out") bytes)" >> "$log"
