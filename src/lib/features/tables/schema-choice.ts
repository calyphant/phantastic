import { isIdentifier } from "#lib/domain/tables/identifier.ts";

/**
 * The schema the Tables list shows (D2): `?schema=` when it is listed, else the workspace default
 * (`null` means `public`), else `public`, else the first listed. Only names the table routes accept
 * can be chosen (D1), so a refused name is never the answer. `null` when no schema can be shown.
 */
export function chooseSchema(
  requested: string | null,
  listed: readonly string[],
  workspaceDefault: string | null
): string | null {
  const usable = listed.filter(isIdentifier);
  for (const candidate of [requested, workspaceDefault ?? "public", "public"]) {
    if (candidate !== null && usable.includes(candidate)) return candidate;
  }
  return usable[0] ?? null;
}
