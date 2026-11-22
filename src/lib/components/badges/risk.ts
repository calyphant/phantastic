import FlameIcon from "@lucide/svelte/icons/flame";
import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
import ShieldIcon from "@lucide/svelte/icons/shield";
import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
import type { RiskLevel } from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";
import type { StatusEntry } from "./status.ts";

// Risk is the backend's classification, shown as it came (F11, C48). A level the console does not
// know, or none at all, is shown as risky: guessing "normal" would understate a change.
const RISK = {
  safe: { label: m.risk_safe, icon: ShieldCheckIcon, tone: "success" },
  normal: { label: m.risk_normal, icon: ShieldIcon, tone: "neutral" },
  risky: { label: m.risk_risky, icon: TriangleAlertIcon, tone: "warning" },
  destructive: { label: m.risk_destructive, icon: FlameIcon, tone: "danger" },
  security_sensitive: { label: m.risk_security_sensitive, icon: ShieldAlertIcon, tone: "danger" },
} satisfies Record<RiskLevel, StatusEntry>;

/** The entry to show, and whether the level was one the server actually classified. */
export function riskEntry(level: string | null | undefined): {
  entry: StatusEntry;
  classified: boolean;
} {
  if (level != null && Object.hasOwn(RISK, level)) {
    return { entry: RISK[level as RiskLevel], classified: true };
  }
  return { entry: RISK.risky, classified: false };
}
