import type { ConnectionResponse } from "#lib/api/index.ts";
import { connectionAccess, readOnlyMessage } from "#lib/domain/access/can.ts";
import { m } from "#paraglide/messages.js";

/**
 * The one line a card shows about what stands in the way (D13), in this order: unreachable,
 * degraded (with the baseline's own error when it has one), baseline required, sleeping, and a
 * role that can only read, from `capabilities.access`. An unknown status is not guessed at. Write
 * access that could not be verified is refused as unverified elsewhere (connections.md), and the
 * card says so rather than call the role read-only, a fact it does not have (C43).
 */
export function blockerOf(connection: ConnectionResponse): string | null {
  if (connection.status === "unreachable") return m.conn_blocker_unreachable();
  if (connection.status === "degraded") {
    return connection.baseline_state?.last_error ?? m.conn_blocker_degraded();
  }
  if (connection.lifecycle_state === "baseline_required") return m.conn_blocker_baseline();
  if (connection.status === "sleeping") return m.conn_blocker_sleeping();
  const access = connectionAccess(connection);
  if (access.write === "unknown") return m.conn_blocker_privileges_unknown();
  if (access.write === "no") {
    // A standby or a read-only session default has its own fix; a role without grants is the
    // plain case.
    return access.reason === "REPLICA" || access.reason === "SESSION_DEFAULT"
      ? readOnlyMessage(access.reason)
      : m.conn_blocker_read_only();
  }
  return null;
}
