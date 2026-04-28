/**
 * src/lib/utils/cn.ts
 *
 * Lightweight class-name joiner. Filters out falsy values so conditional
 * Tailwind classes can be expressed as plain boolean expressions without
 * needing a third-party library.
 *
 * Usage:
 *   cn("btn", isActive && "btn-primary", size === "sm" && "btn-sm", className)
 */
export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}