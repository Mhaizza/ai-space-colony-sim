#!/usr/bin/env bash
# #196 IMPLEMENTATION evidence runner (D-196-IMPLEMENT-A). Run from the worktree root with Git Bash, in the foreground,
# one mode at a time. Output and input names are plain file names inside _evidence-196-impl/.
#   bash _evidence-196-impl/reproduce-impl.sh matrix           <out.jsonl> [round]   # 6 configs ({8x10, 3x14} x seeds 1-3) x rounds (default 1 2 3), one process each
#   bash _evidence-196-impl/reproduce-impl.sh savebytes-matrix <out.jsonl>   # H1 serialize ON, 6 configs, one process each
#   bash _evidence-196-impl/reproduce-impl.sh resume           <out.jsonl>   # 8x10, saves at day 3 and 7, seeds 1-3
#   bash _evidence-196-impl/reproduce-impl.sh m2               <out.jsonl>   # counting Proxy on input logs (8 and 3 colonists, seed 1)
#   bash _evidence-196-impl/reproduce-impl.sh m4               <out.jsonl>   # armed copy built-ins (8x10 s1, 3x14 s1)
#   bash _evidence-196-impl/reproduce-impl.sh copies-check     <out.json>    # _evidence-196/copy-probe.script.ts "copies" on this tree vs copy-probe-74965bf.jsonl
#   bash _evidence-196-impl/reproduce-impl.sh scan             <out.json>    # m3 scan of prototype/src (copy-scan-impl)
#   bash _evidence-196-impl/reproduce-impl.sh fixtures         <out.json> <scan-fixtures|scan-fixtures-r4|scan-fixtures-r5|scan-fixtures-impl>
#   bash _evidence-196-impl/reproduce-impl.sh r5-control       <out.txt>     # the UNCHANGED R5 scanner on scan-fixtures-impl, in memory (shows the R5-1/R5-2 misses)
#   bash _evidence-196-impl/reproduce-impl.sh tests            <out.txt>     # bun test (Bun's runner, not Vitest), whole prototype suite
#   bash _evidence-196-impl/reproduce-impl.sh compare          <out.json> <matrix.jsonl[,matrix2.jsonl...]> <savebytes.jsonl> <resume.jsonl>
# Rules (same as _evidence-196/reproduce-r3.sh): stdout is collected in a shell variable (no temp file) and written once,
# with noclobber, only after every process of the mode succeeded; an existing output name is refused (exit 2); nothing
# is deleted or rewritten; every invocation appends its command, times and exit status to run-log-impl.txt.
# _evidence-196/ is only READ.
set -euo pipefail
set -o noclobber
here="$(cd "$(dirname "$0")" && pwd)"
log="$here/run-log-impl.txt"
mode="${1:?mode}"; name="${2:?output name}"; shift 2
out="$here/$name"
stamp() { date '+%Y-%m-%dT%H:%M:%S%z'; }
echo "$(stamp) start: bash _evidence-196-impl/reproduce-impl.sh $mode $name${*:+ $*}" >> "$log"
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
S=../_evidence-196-impl/impl-evidence.script.ts
case "$mode" in
  matrix)
    rounds="${1:-1 2 3}"
    for round in $rounds; do for cfg in "8 10" "3 14"; do for seed in 1 2 3; do
      set -- $cfg
      echo "$(stamp)   matrix colonists=$1 days=$2 seed=$seed round=$round" >> "$log"
      r="$(timeout 600 bun $S matrix "$1" "$2" "$seed" "$round")" || fail $?
      add "$r"
    done; done; done ;;
  savebytes-matrix)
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
    for c in 8 3; do
      echo "$(stamp)   m2 colonists=$c seed=1" >> "$log"
      r="$(timeout 600 bun $S m2 "$c" 1)" || fail $?
      add "$r"
    done ;;
  m4)
    for cfg in "8 10" "3 14"; do
      set -- $cfg
      echo "$(stamp)   m4 colonists=$1 days=$2 seed=1" >> "$log"
      r="$(timeout 600 bun $S m4 "$1" "$2" 1)" || fail $?
      add "$r"
    done ;;
  copies-check)
    P="$(cat ../_evidence-196/copy-probe.script.ts)"
    got=""
    for cfg in "8 10" "3 14"; do for seed in 1 2 3; do
      set -- $cfg
      echo "$(stamp)   copies colonists=$1 days=$2 seed=$seed" >> "$log"
      r="$(timeout 600 bun -e "$P" -- copies "$1" "$2" "$seed")" || fail $?
      got+="$r"$'\n'
    done; done
    # The archived bytes are the COMMITTED blob (LF). The worktree copy is checked out with CRLF (core.autocrlf=true),
    # so comparing with the worktree file reports every line as different (first copies-check-impl.json, kept as is).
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
    r="$(timeout 120 bun ../_evidence-196-impl/copy-scan-impl.script.ts scan src ../_evidence-196-impl/copy-scan-allowlist-impl.json "$name")" || fail $?
    echo "$(stamp) end ok: $r (the scanner wrote $name itself)" >> "$log"; echo "$r"; exit 0 ;;
  fixtures)
    d="${1:?fixture dir}"
    case "$d" in scan-fixtures|scan-fixtures-r4|scan-fixtures-r5) p="../_evidence-196/$d" ;; scan-fixtures-impl) p="../_evidence-196-impl/$d" ;; *) fail 2 ;; esac
    r="$(timeout 120 bun ../_evidence-196-impl/copy-scan-impl.script.ts fixtures "$p" ../_evidence-196-impl/copy-scan-allowlist-impl.json "$name")" || fail $?
    echo "$(stamp) end ok: $r (the scanner wrote $name itself)" >> "$log"; echo "$r"; exit 0 ;;
  r5-control)
    # The R5 scanner text, unchanged except: no log/output writes (stubbed in memory), the impl fixture dir is accepted,
    # and the result document is printed. Allowlist: the impl one (so jsonValueEqual is guarded by name in both runs).
    code="$(sed -e 's/writeFileSync, appendFileSync, existsSync }/existsSync }/' \
      -e 's/^import { join,/const appendFileSync = (..._a: unknown[]) => {}; import { join,/' \
      -e 's/scan-fixtures|scan-fixtures-r4|scan-fixtures-r5)\$/scan-fixtures|scan-fixtures-r4|scan-fixtures-r5|scan-fixtures-impl)$/' \
      -e 's/^writeFileSync(outPath, text, { flag: "wx" });/process.stdout.write(text);/' ../_evidence-196/copy-scan-r5.script.ts)"
    r="$(timeout 120 bun -e "$code" -- fixtures ../_evidence-196-impl/scan-fixtures-impl ../_evidence-196-impl/copy-scan-allowlist-impl.json control-r5.json)" || fail $?
    add "# UNCHANGED R5 scanner (in memory, no writes) on scan-fixtures-impl with copy-scan-allowlist-impl.json"
    add "$r" ;;
  tests)
    set +e
    r="$(timeout 600 bun test 2>&1)"; rc=$?
    set -e
    add "# bun test (Bun's own runner, not Vitest), cwd prototype/, exit $rc"
    add "$r"
    [ $rc -eq 0 ] || { printf '%s' "$acc" > "$out"; echo "$(stamp) tests exit $rc; output written $name" >> "$log"; exit $rc; } ;;
  compare)
    m=""; IFS=',' read -ra parts <<< "$1"; for x in "${parts[@]}"; do m+="../_evidence-196-impl/$x,"; done
    r="$(timeout 120 bun $S compare "${m%,}" "../_evidence-196-impl/$2" "../_evidence-196-impl/$3")" || fail $?
    add "$r" ;;
  *) fail 2 ;;
esac
printf '%s' "$acc" > "$out"
echo "$(stamp) end ok (exit 0): wrote $name ($(wc -c < "$out") bytes)" >> "$log"
