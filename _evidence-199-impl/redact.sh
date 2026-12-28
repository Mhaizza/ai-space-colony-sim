#!/usr/bin/env bash
# Runs a command and replaces the worktree's real path with <wt> in its output. Used inside run.sh from <wt>/prototype.
set -o pipefail
W=$(cd .. && pwd -W)
B=${W//\//\\\\}
"$@" 2>&1 | sed -e "s|$B|<wt>|g" -e "s|$W|<wt>|g"
