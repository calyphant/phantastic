import type { ConnectionResponse } from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

/**
 * The one line a card shows about what stands in the way (D13), in this order: unreachable,
 * degraded (with the baseline's own error when it has one), baseline required, sleeping, and a
 * role that can only read. An unknown status is not guessed at. Privileges that could not be read
 * are gated as read-only elsewhere (connections.md), but the card says they are unknown rather
 * than state a fact it does not have (C43).
 */
export function blockerOf(connection: ConnectionResponse): string | null {
  if (connection.status === "unreachable") return m.conn_blocker_unreachable();
  if (connection.status === "degraded") {
    return connection.baseline_state?.last_error ?? m.conn_blocker_degraded();
  }
  if (connection.lifecycle_state === "baseline_required") return m.conn_blocker_baseline();
  if (connection.status === "sleeping") return m.conn_blocker_sleeping();
  const privileges = connection.capabilities?.privileges;
  if (!privileges) return m.conn_blocker_privileges_unknown();
  if (privileges.is_read_only) return m.conn_blocker_read_only();
  return null;
}
