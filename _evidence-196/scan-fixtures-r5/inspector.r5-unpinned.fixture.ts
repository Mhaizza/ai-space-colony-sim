// #196 R5 fixture (design evidence; NOT part of prototype/; scanned only, never executed). Other-file context.
// R4-3: the allowlist entry for this fixture deliberately has NO inLoop. The R5 scanner FAILs any finding matched
// to an unpinned entry, so an entry cannot silently allow a site on either side of a loop.

import type { EventLog } from "../scan-fixtures/logs.owned-clean.fixture.js";

type S = { eventLog: EventLog };

export function recentEvents(state: S, limit: number): EventLog {
  // @expect slice#unpinned
  return state.eventLog.slice(-limit);
}
