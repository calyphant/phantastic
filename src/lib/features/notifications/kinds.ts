import ArchiveRestoreIcon from "@lucide/svelte/icons/archive-restore";
import BellIcon from "@lucide/svelte/icons/bell";
import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
import CreditCardIcon from "@lucide/svelte/icons/credit-card";
import DatabaseIcon from "@lucide/svelte/icons/database";
import GitBranchIcon from "@lucide/svelte/icons/git-branch";
import MailIcon from "@lucide/svelte/icons/mail";
import MegaphoneIcon from "@lucide/svelte/icons/megaphone";
import ShieldIcon from "@lucide/svelte/icons/shield";
import UsersIcon from "@lucide/svelte/icons/users";
import WrenchIcon from "@lucide/svelte/icons/wrench";
import type { Component } from "svelte";
import type { NotificationKind } from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// How each kind looks (account.md, "Notifications"). Typed over every generated kind, so a new
// one fails `pnpm check` until it is placed here. The tone colours the icon only; the title says
// what happened, so colour is never the only signal (C29).

export type Tone = "neutral" | "success" | "danger" | "info";

interface Look {
  icon: Component;
  tone: Tone;
}

interface Kind extends Look {
  label: () => string;
}

const look = (icon: Component, tone: Tone, label: () => string): Kind => ({ icon, tone, label });

const KINDS = {
  user_verify_email: look(MailIcon, "info", m.notif_kind_user_verify_email),
  user_signup: look(MailIcon, "info", m.notif_kind_user_signup),
  password_reset: look(ShieldIcon, "info", m.notif_kind_password_reset),
  password_changed: look(ShieldIcon, "info", m.notif_kind_password_changed),
  email_change: look(MailIcon, "info", m.notif_kind_email_change),
  security_new_login: look(ShieldIcon, "danger", m.notif_kind_security_new_login),
  team_invite_received: look(UsersIcon, "info", m.notif_kind_team_invite_received),
  team_invite_accepted: look(UsersIcon, "success", m.notif_kind_team_invite_accepted),
  team_role_changed: look(UsersIcon, "neutral", m.notif_kind_team_role_changed),
  db_connection_success: look(DatabaseIcon, "success", m.notif_kind_db_connection_success),
  db_connection_failed: look(DatabaseIcon, "danger", m.notif_kind_db_connection_failed),
  schema_migration_success: look(GitBranchIcon, "success", m.notif_kind_schema_migration_success),
  schema_migration_failed: look(GitBranchIcon, "danger", m.notif_kind_schema_migration_failed),
  backup_completed: look(ArchiveRestoreIcon, "success", m.notif_kind_backup_completed),
  backup_failed: look(ArchiveRestoreIcon, "danger", m.notif_kind_backup_failed),
  billing_checkout_created: look(CreditCardIcon, "neutral", m.notif_kind_billing_checkout_created),
  billing_checkout_expired: look(CreditCardIcon, "neutral", m.notif_kind_billing_checkout_expired),
  billing_payment_succeeded: look(
    CreditCardIcon,
    "success",
    m.notif_kind_billing_payment_succeeded
  ),
  billing_payment_failed: look(CreditCardIcon, "danger", m.notif_kind_billing_payment_failed),
  billing_invoice_created: look(CreditCardIcon, "neutral", m.notif_kind_billing_invoice_created),
  billing_subscription_upgraded: look(
    CreditCardIcon,
    "success",
    m.notif_kind_billing_subscription_upgraded
  ),
  billing_subscription_downgraded: look(
    CreditCardIcon,
    "neutral",
    m.notif_kind_billing_subscription_downgraded
  ),
  billing_subscription_cancelled: look(
    CreditCardIcon,
    "neutral",
    m.notif_kind_billing_subscription_cancelled
  ),
  billing_subscription_expired: look(
    CreditCardIcon,
    "danger",
    m.notif_kind_billing_subscription_expired
  ),
  billing_ai_refill_purchased: look(
    CreditCardIcon,
    "success",
    m.notif_kind_billing_ai_refill_purchased
  ),
  billing_workspace_slot_purchased: look(
    CreditCardIcon,
    "success",
    m.notif_kind_billing_workspace_slot_purchased
  ),
  billing_webhook_failed: look(CreditCardIcon, "danger", m.notif_kind_billing_webhook_failed),
  platform_update: look(MegaphoneIcon, "info", m.notif_kind_platform_update),
  admin_diagnostic_success: look(WrenchIcon, "success", m.notif_kind_admin_diagnostic_success),
  admin_diagnostic_failed: look(WrenchIcon, "danger", m.notif_kind_admin_diagnostic_failed),
  connection_baseline_ready: look(
    CircleCheckIcon,
    "success",
    m.notif_kind_connection_baseline_ready
  ),
  connection_baseline_automatic_failed: look(
    CircleAlertIcon,
    "danger",
    m.notif_kind_connection_baseline_automatic_failed
  ),
  connection_baseline_retry_failed: look(
    CircleAlertIcon,
    "danger",
    m.notif_kind_connection_baseline_retry_failed
  ),
  connection_baseline_reonboard_started: look(
    DatabaseIcon,
    "info",
    m.notif_kind_connection_baseline_reonboard_started
  ),
  connection_baseline_reonboard_succeeded: look(
    CircleCheckIcon,
    "success",
    m.notif_kind_connection_baseline_reonboard_succeeded
  ),
  connection_baseline_reonboard_failed: look(
    CircleAlertIcon,
    "danger",
    m.notif_kind_connection_baseline_reonboard_failed
  ),
  connection_baseline_anchor_required: look(
    CircleAlertIcon,
    "danger",
    m.notif_kind_connection_baseline_anchor_required
  ),
} satisfies Record<NotificationKind, Kind>;

const FALLBACK = look(BellIcon, "neutral", m.notif_unknown_kind);

/** The look of a kind, or the neutral bell for a kind from a newer server. */
export function lookOf(kind: string): Kind {
  return Object.hasOwn(KINDS, kind) ? KINDS[kind as NotificationKind] : FALLBACK;
}

export const TONE_CLASS = {
  neutral: "text-text-secondary",
  success: "text-success",
  danger: "text-destructive",
  info: "text-info",
} satisfies Record<Tone, string>;

/** Every kind this build knows, for the kind filter. */
export const KNOWN_KINDS = Object.keys(KINDS) as NotificationKind[];

/**
 * A notification's link, only when it stays on this site: a single leading `/`, no `//`, no
 * backslash and no control character. Anything else is shown without a link (task 43).
 */
export function safeHref(actionUrl: string | null | undefined): string | null {
  if (typeof actionUrl !== "string" || !actionUrl.startsWith("/")) return null;
  if (actionUrl.startsWith("//") || actionUrl.includes("\\")) return null;
  if (/\p{Cc}/u.test(actionUrl)) return null;
  try {
    const url = new URL(actionUrl, "https://console.invalid");
    return url.origin === "https://console.invalid" ? url.pathname + url.search + url.hash : null;
  } catch {
    return null;
  }
}
