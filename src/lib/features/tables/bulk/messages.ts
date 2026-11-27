import { m } from "#paraglide/messages.js";
import { getLocale } from "#paraglide/runtime.js";
import { BULK_DELETE_CAP, BULK_UPDATE_CAP, type BulkLimit } from "./bulk-body.ts";

/** Why the selection cannot go to a bulk route as it is, said with the route's cap. */
export function bulkLimitMessage(
  limit: BulkLimit,
  action: "delete" | "update",
  count: number
): string {
  const numbers = new Intl.NumberFormat(getLocale());
  if (limit === "too_large") return m.bulk_too_large();
  const cap = numbers.format(action === "delete" ? BULK_DELETE_CAP : BULK_UPDATE_CAP);
  return action === "delete"
    ? m.bulk_too_many_delete({ cap, count: numbers.format(count) })
    : m.bulk_too_many_update({ cap, count: numbers.format(count) });
}
