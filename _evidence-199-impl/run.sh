#!/usr/bin/env bash
# D-199-IMPLEMENT run wrapper. Run from <wt>/prototype: bash ../_evidence-199-impl/run.sh <name> <ext> <command...>
# stdout -> raw file (never overwritten); command, times and exit code -> its own log. Paths stay relative.
set -C -u
name="$1"; ext="$2"; shift 2
export BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
out="../_evidence-199-impl/$name.$ext"
log="../_evidence-199-impl/$name.log"
start="$(date '+%Y-%m-%dT%H:%M:%S%z')"
"$@" > "$out" 2>&1
code=$?
printf 'cmd: %s\ncwd: <wt>/prototype\nstart: %s\nend: %s\nexit: %s\nstdout+stderr: %s\n' "$*" "$start" "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$code" "$name.$ext" > "$log"
echo "$name exit $code"
exit $code
