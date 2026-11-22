import type { Tone } from "./status.ts";

// Colour only reinforces the icon and the word; it never carries the state alone (C29). The text
// stays the foreground colour, because the state colours are too light to read as text on the
// light theme; only the icon and the border take the tone.
export const TONE_CLASS = {
  neutral: "border-border bg-muted text-foreground",
  progress: "border-info-border bg-info-subtle text-foreground [&>svg]:text-info",
  success: "border-success-border bg-success-subtle text-foreground [&>svg]:text-success",
  warning: "border-warning-border bg-warning-subtle text-foreground [&>svg]:text-warning",
  danger: "border-error-border bg-error-subtle text-foreground [&>svg]:text-error",
} satisfies Record<Tone, string>;
