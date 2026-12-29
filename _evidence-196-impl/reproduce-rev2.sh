#!/usr/bin/env bash
# #196 IMPLEMENTATION evidence runner, fix round D-196-IMPL-R2. Same rules as reproduce-impl.sh (kept unchanged), but it
# uses impl-evidence-rev2.script.ts and copy-scan-rev2.script.ts and logs to run-log-rev2.txt, so no earlier file in
# _evidence-196-impl/ is written, appended to or replaced. Run from the worktree root with Git Bash, in the foreground,
# one mode at a time; inside a mode every config is its own bun process, one after another (never in parallel).
# Output names are plain file names inside _evidence-196-impl/.
#   bash _evidence-196-impl/reproduce-rev2.sh matrix           <out.jsonl> <round>   # 6 configs ({8x10, 3x14} x seeds 1-3)
#   bash _evidence-196-impl/reproduce-rev2.sh savebytes        <out.jsonl>           # H1 serialize ON, 6 configs
#   bash _evidence-196-impl/reproduce-rev2.sh resume           <out.jsonl>           # 8x10, saves at day 3 and 7, seeds 1-3
#   bash _evidence-196-impl/reproduce-rev2.sh m2               <out.jsonl>           # {8, 3} colonists x seeds 1-3
#   bash _evidence-196-impl/reproduce-rev2.sh m4               <out.jsonl>           # {8x10, 3x14} x seeds 1-3
#   bash _evidence-196-impl/reproduce-rev2.sh copies-check     <out.json>    # _evidence-196/copy-probe.script.ts "copies" vs the committed blob
#   bash _evidence-196-impl/reproduce-rev2.sh scan             <out-impl-rev2.json>
#   bash _evidence-196-impl/reproduce-rev2.sh fixtures         <out-impl-rev2.json> <scan-fixtures|scan-fixtures-r4|scan-fixtures-r5|scan-fixtures-impl>
#   bash _evidence-196-impl/reproduce-rev2.sh tests            <out.txt>     # bun test (Bun's runner, not Vitest), whole prototype suite
#   bash _evidence-196-impl/reproduce-rev2.sh compare          <out.json> <matrix.jsonl[,..]> <savebytes.jsonl> <resume.jsonl> <m2.jsonl> <m4.jsonl>
# Rules: stdout is collected in a shell variable (no temp file) and written once, with noclobber, only after the process
# succeeded; an existing output name is refused (exit 2); nothing is deleted or rewritten; every invocation appends its
# command, times and exit status to run-log-rev2.txt. _evidence-196/ is only READ.
set -euo pipefail
set -o noclobber
here="$(cd "$(dirname "$0")" && pwd)"
log="$here/run-log-rev2.txt"
mode="${1:?mode}"; name="${2:?output name}"; shift 2
out="$here/$name"
stamp() { date '+%Y-%m-%dT%H:%M:%S%z'; }
echo "$(stamp) start: bash _evidence-196-impl/reproduce-rev2.sh $mode $name${*:+ $*} (HEAD $(git -C "$here" rev-parse --short=12 HEAD), tree $(git -C "$here" status --porcelain -- ../prototype | wc -l | tr -d ' ') uncommitted prototype paths)" >> "$log"
if [ -e "$out" ] || [ "$(basename "$name")" != "$name" ]; then
  echo "refusing: $name exists or is not a plain name" >&2
  echo "$(stamp) refused (exit 2): $name exists or is not a plain name" >> "$log"
  exit 2
fi
cd "$here/../prototype"
export BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
echo "$(stamp)   runtime: bun $(bun --version), cwd prototype/, BUN_RUNTIME_TRANSPILER_CACHE_PATH=0" >> "$log"
fail() { echo "$(stamp) FAILED (exit $1): $mode $name; no output written" >> "$log"; exit "$1"; }
acc=""
add() { acc+="$1"$'\n'; }
S=../_evidence-196-impl/impl-evidence-rev2.script.ts
case "$mode" in
  matrix)
    round="${1:?round}"
    for cfg in "8 10" "3 14"; do for seed in 1 2 3; do
      set -- $cfg
      echo "$(stamp)   matrix colonists=$1 days=$2 seed=$seed round=$round" >> "$log"
      r="$(timeout 600 bun $S matrix "$1" "$2" "$seed" "$round")" || fail $?
      add "$r"
    done; done ;;
  savebytes)
    for cfg in "8 10" "3 14"; do for seed in 1 2 3; do
      set -- $cfg
      echo "$(stamp)   savebytes colonists=$1 days=$2 seed=$seed" >> "$log"
      r="$(timeout 600 bun $S savebytes "$1" "$2" "$seed")" || fail $?
      add "$r"
    done; done ;;
  resume)
    for seed in 1 2 3; do
      echo "$(stamp)   resume 8x10 seed=$seed" >> "$log"
      r="$(timeout 600 bun $S resume "$seed")" || fail $?
      add "$r"
    done ;;
  m2)
    for c in 8 3; do for seed in 1 2 3; do
      echo "$(stamp)   m2 colonists=$c seed=$seed" >> "$log"
      r="$(timeout 600 bun $S m2 "$c" "$seed")" || fail $?
      add "$r"
    done; done ;;
  m4)
    for cfg in "8 10" "3 14"; do for seed in 1 2 3; do
      set -- $cfg
      echo "$(stamp)   m4 colonists=$1 days=$2 seed=$seed" >> "$log"
      r="$(timeout 600 bun $S m4 "$1" "$2" "$seed")" || fail $?
      add "$r"
    done; done ;;
  copies-check)
    P="$(cat ../_evidence-196/copy-probe.script.ts)"
    got=""
    for cfg in "8 10" "3 14"; do for seed in 1 2 3; do
      set -- $cfg
      echo "$(stamp)   copies colonists=$1 days=$2 seed=$seed" >> "$log"
      r="$(timeout 600 bun -e "$P" -- copies "$1" "$2" "$seed")" || fail $?
      got+="$r"$'\n'
    done; done
    base_blob="$(git show 5e972de:_evidence-196/copy-probe-74965bf.jsonl)"
    want="$base_blob"$'\n'
    same=false; [ "$got" = "$want" ] && same=true
    lines=""
    i=0
    while IFS= read -r w; do
      i=$((i+1)); g="$(printf '%s' "$got" | sed -n "${i}p")"
      eq=false; [ "$g" = "$w" ] && eq=true
      lines+="{\"line\":$i,\"byteEqual\":$eq,\"gotSha256\":\"$(printf '%s' "$g" | sha256sum | cut -d' ' -f1)\",\"baseSha256\":\"$(printf '%s' "$w" | sha256sum | cut -d' ' -f1)\"},"
    done <<< "$base_blob"
    add "{\"check\":\"direct tick() copy probe on this tree vs the committed blob 5e972de:_evidence-196/copy-probe-74965bf.jsonl (public tick() keeps copy-on-append)\",\"runtime\":\"bun $(bun --version)\",\"allByteEqual\":$same,\"lines\":[${lines%,}]}" ;;
  scan)
    r="$(timeout 120 bun ../_evidence-196-impl/copy-scan-rev2.script.ts scan src ../_evidence-196-impl/copy-scan-allowlist-impl.json "$name")" || fail $?
    echo "$(stamp) end ok: $r (the scanner wrote $name itself)" >> "$log"; echo "$r"; exit 0 ;;
  fixtures)
    d="${1:?fixture dir}"
    case "$d" in scan-fixtures|scan-fixtures-r4|scan-fixtures-r5) p="../_evidence-196/$d" ;; scan-fixtures-impl) p="../_evidence-196-impl/$d" ;; *) fail 2 ;; esac
    r="$(timeout 120 bun ../_evidence-196-impl/copy-scan-rev2.script.ts fixtures "$p" ../_evidence-196-impl/copy-scan-allowlist-impl.json "$name")" || fail $?
    echo "$(stamp) end ok: $r (the scanner wrote $name itself)" >> "$log"; echo "$r"; exit 0 ;;
  tests)
    set +e
    r="$(timeout 600 bun test 2>&1)"; rc=$?
    set -e
    add "# bun test (Bun's own runner, not Vitest), cwd prototype/, exit $rc"
    add "$r"
    [ $rc -eq 0 ] || { printf '%s' "$acc" > "$out"; echo "$(stamp) tests exit $rc; output written $name" >> "$log"; exit $rc; } ;;
  compare)
    m=""; IFS=',' read -ra parts <<< "$1"; for x in "${parts[@]}"; do m+="../_evidence-196-impl/$x,"; done
    r="$(timeout 120 bun $S compare-rev2 "${m%,}" "../_evidence-196-impl/$2" "../_evidence-196-impl/$3" "../_evidence-196-impl/$4" "../_evidence-196-impl/$5")" || fail $?
    add "$r" ;;
  *) fail 2 ;;
esac
printf '%s' "$acc" > "$out"
echo "$(stamp) end ok (exit 0): wrote $name ($(wc -c < "$out") bytes)" >> "$log"
