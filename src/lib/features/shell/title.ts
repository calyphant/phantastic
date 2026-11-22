import { m } from "#paraglide/messages.js";

/**
 * The document title, most specific part first: `pageTitle("Columns", "users")` is
 * "Columns · users · Calyphant" (F1). Empty parts are skipped, so a caller can pass a name that
 * has not loaded yet.
 */
export function pageTitle(...parts: (string | null | undefined)[]): string {
  return [...parts.filter((part): part is string => Boolean(part?.trim())), m.app_name()].join(
    " · "
  );
}
