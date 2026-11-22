/** The custom avatar limits (users.md, D12): JPEG, PNG or WebP, at most 5 MB. */
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/** Which limit a file breaks before it is sent, or `null` when it may go. */
export function avatarFileProblem(file: Pick<File, "type" | "size">): "type" | "size" | null {
  if (!(AVATAR_TYPES as readonly string[]).includes(file.type)) return "type";
  if (file.size > AVATAR_MAX_BYTES) return "size";
  return null;
}

/** Up to two initials for an avatar fallback, from the name or else the address. */
export function initialsOf(name: string, email: string): string {
  const fromName = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => [...part][0]!.toUpperCase())
    .join("");
  return fromName || ([...email][0] ?? "?").toUpperCase();
}
