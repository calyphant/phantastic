import { isIdentifier } from "#lib/domain/tables/identifier.ts";

/**
 * The schema the Tables list shows (D2): `?schema=` when it is listed, else the workspace default
 * (`null` means `public`), else `public`, else the first listed. Only names the table routes accept
 * can be chosen (D1), so a refused name is never the answer. `null` when no schema can be shown.
 */
export function chooseSchema(
  requested: string | null,
  listed: readonly string[],
  workspaceDefault: string | null,
  // The Schema pages read any name Postgres allows (Phase 5 D2), so they turn this off.
  { requireIdentifier = true }: { requireIdentifier?: boolean } = {}
): string | null {
  const usable = requireIdentifier ? listed.filter(isIdentifier) : listed;
  for (const candidate of [requested, workspaceDefault ?? "public", "public"]) {
    if (candidate !== null && usable.includes(candidate)) return candidate;
  }
  return usable[0] ?? null;
}
