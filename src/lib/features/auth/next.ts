/**
 * A place to go after signing in, from the `next` query parameter. Only a path on this site
 * passes: one `/` then a path, no scheme, no `//` (which a browser reads as another host), no
 * backslash (some browsers treat it as `/`) and no control characters. Anything else is `null`,
 * so the caller falls back to its default and `next` cannot point off the site (F13).
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  if (raw.includes("\\") || /\p{Cc}/u.test(raw)) return null;
  try {
    // A path that resolves to another origin is refused whatever it looks like.
    return new URL(raw, "https://site.invalid").origin === "https://site.invalid" ? raw : null;
  } catch {
    return null;
  }
}
