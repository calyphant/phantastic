import type { SslMode } from "#lib/api/index.ts";

// Pure helpers over a database URL (D16). The URL carries the password, so none of them throws,
// logs or returns anything built from it except the URL itself: a parse failure is `null`.
// `new URL()` is not used, because it would re-encode the user's bytes (the password among them).

/** The schemes `CreateConnectionRequest.url` accepts (its `pattern` in `openapi.json`). */
const ACCEPTED = /^postgresql(s|\+[a-z]+)?:\/\/\S+/;
const POSTGRES = /^postgres:\/\//;

/** Whether the schema's pattern accepts the URL as typed. */
export const schemeAccepted = (url: string): boolean => ACCEPTED.test(url);

/** Whether the only problem is the short `postgres://` scheme, which the fix button rewrites. */
export const shortScheme = (url: string): boolean => POSTGRES.test(url);

/** `postgres://…` becomes `postgresql://…`; anything else is returned unchanged. */
export const withScheme = (url: string): string => url.replace(POSTGRES, "postgresql://");

interface Split {
  base: string;
  query: string | null;
  fragment: string;
}

function split(url: string): Split {
  const hash = url.indexOf("#");
  const fragment = hash === -1 ? "" : url.slice(hash);
  const rest = hash === -1 ? url : url.slice(0, hash);
  const mark = rest.indexOf("?");
  return mark === -1
    ? { base: rest, query: null, fragment }
    : { base: rest.slice(0, mark), query: rest.slice(mark + 1), fragment };
}

const isSslmode = (part: string) => part.split("=")[0]?.toLowerCase() === "sslmode";

/** The URL's `sslmode` query value as written, or `null` when it names none. */
export function sslmodeOf(url: string): string | null {
  const { query } = split(url);
  if (query === null) return null;
  const part = query.split("&").find(isSslmode);
  if (part === undefined) return null;
  const value = part.slice(part.indexOf("=") + 1);
  if (!part.includes("=") || value === "") return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * The URL with `sslmode` set to `mode`. Only that parameter changes: an existing one is rewritten
 * in place (and any repeat of it dropped), otherwise it is appended. Every other byte stays.
 */
export function withSslmode(url: string, mode: SslMode): string {
  const { base, query, fragment } = split(url);
  if (query === null) return `${base}?sslmode=${mode}${fragment}`;
  const parts = query === "" ? [] : query.split("&");
  let placed = false;
  const next: string[] = [];
  for (const part of parts) {
    if (!isSslmode(part)) {
      next.push(part);
    } else if (!placed) {
      next.push(`sslmode=${mode}`);
      placed = true;
    }
  }
  if (!placed) next.push(`sslmode=${mode}`);
  return `${base}?${next.join("&")}${fragment}`;
}
