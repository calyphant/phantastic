import type { ApprovalStatusResponse } from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// The Approval tab's reading of `approval-status` (Phase 6 tasks 43 to 46, D19). Each status has
// its words, its tone and the one thing a person can do next; who may do it is decided with the
// role, the request's creator and the effective policy, and the server checks it again (C7).

export type ApprovalState = ApprovalStatusResponse["status"];
type Tone = "neutral" | "progress" | "success" | "warning" | "danger";

const STATES = {
  not_required: {
    label: m.approval_not_required,
    hint: m.approval_not_required_hint,
    tone: "neutral",
    next: null,
  },
  missing: {
    label: m.approval_missing,
    hint: m.approval_missing_hint,
    tone: "warning",
    next: "request",
  },
  pending: {
    label: m.approval_pending,
    hint: m.approval_pending_hint,
    tone: "progress",
    next: "review",
  },
  approved: {
    label: m.approval_approved,
    hint: m.approval_approved_hint,
    tone: "success",
    next: null,
  },
  rejected: {
    label: m.approval_rejected,
    hint: m.approval_rejected_hint,
    tone: "danger",
    next: "request",
  },
  cancelled: {
    label: m.approval_cancelled,
    hint: m.approval_cancelled_hint,
    tone: "neutral",
    next: "request",
  },
  expired: {
    label: m.approval_expired,
    hint: m.approval_expired_hint,
    tone: "warning",
    next: "request",
  },
} as const satisfies Record<
  ApprovalState,
  { label: () => string; hint: () => string; tone: Tone; next: "request" | "review" | null }
>;

export interface ApprovalView {
  known: boolean;
  label: string;
  hint: string;
  tone: Tone;
  /** What the status asks for next: a (new) request, a review, or nothing. */
  next: "request" | "review" | null;
}

/** A status's words; one this build does not know shows the server's value and offers nothing (C48). */
export function approvalView(status: string): ApprovalView {
  if (!Object.hasOwn(STATES, status)) {
    return { known: false, label: status, hint: "", tone: "neutral", next: null };
  }
  const entry = STATES[status as ApprovalState];
  return {
    known: true,
    label: entry.label(),
    hint: entry.hint(),
    tone: entry.tone,
    next: entry.next,
  };
}

/** Approve is hidden from the request's creator unless the policy allows self-approval (D19). */
export function mayApprove(input: {
  admin: boolean;
  userId: string | null;
  createdBy: string | null;
  selfApprovalAllowed: boolean;
}): boolean {
  if (!input.admin) return false;
  const own = input.userId !== null && input.userId === input.createdBy;
  return !own || input.selfApprovalAllowed;
}

/** Cancel: the request's creator (editor and up) or any admin (D19). */
export function mayCancel(input: {
  admin: boolean;
  editor: boolean;
  userId: string | null;
  createdBy: string | null;
}): boolean {
  if (input.admin) return true;
  return input.editor && input.userId !== null && input.userId === input.createdBy;
}

/** Text a field takes: trimmed, within `min` to `max` characters. */
export const within = (text: string, min: number, max: number): boolean => {
  const length = text.trim().length;
  return length >= min && length <= max;
};

/** The server words for the review and request refusals the console names (D19). */
export const APPROVAL_CODES = {
  SELF_APPROVAL_FORBIDDEN: m.approval_self_forbidden,
  DUPLICATE_REVIEWER_DECISION: m.approval_duplicate_decision,
  APPROVAL_ALREADY_RESOLVED: m.approval_already_resolved,
  EXPIRED_APPROVAL_REQUEST: m.approval_expired_request,
  APPROVAL_NOT_REQUIRED: m.approval_not_required_refusal,
} as const;

export function approvalRefusal(code: string, fallback: string): string {
  return Object.hasOwn(APPROVAL_CODES, code)
    ? APPROVAL_CODES[code as keyof typeof APPROVAL_CODES]()
    : fallback;
}

// The approvals list (Phase 6 task 42). Its filters live in the URL so a link opens the same list;
// they are read once per navigation, with the clock the `load` ran at, so the query key is stable.

export const APPROVALS_PAGE = 25;
export const REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "cancelled",
  "expired",
] as const;
const RISKS = ["safe", "normal", "risky", "destructive", "security_sensitive"] as const;
export const EXPIRING = ["day", "week"] as const;
export const SORTS = ["newest", "expiring"] as const;

export interface ApprovalListParams {
  status: (typeof REQUEST_STATUSES)[number] | null;
  risk: (typeof RISKS)[number] | null;
  expiring: (typeof EXPIRING)[number] | null;
  sort: (typeof SORTS)[number];
  offset: number;
}

const pick = <T extends string>(values: readonly T[], value: string | null): T | null =>
  value !== null && (values as readonly string[]).includes(value) ? (value as T) : null;

/** The URL's filters; Pending is the default status and `status=all` lists every status. */
export function approvalListParams(search: URLSearchParams): ApprovalListParams {
  const raw = search.get("status");
  const offset = Number(search.get("offset") ?? "0");
  return {
    status: raw === "all" ? null : (pick(REQUEST_STATUSES, raw) ?? "pending"),
    risk: pick(RISKS, search.get("risk")),
    expiring: pick(EXPIRING, search.get("expiring")),
    sort: pick(SORTS, search.get("sort")) ?? "newest",
    offset: Number.isInteger(offset) && offset > 0 ? offset : 0,
  };
}

const DAY = 86_400_000;

/** The server's filters for the URL's, with an expiry window measured from `now`. */
export function approvalRequestFilters(params: ApprovalListParams, now: number) {
  return {
    ...(params.status ? { status: params.status } : {}),
    ...(params.risk ? { risk_level: params.risk } : {}),
    ...(params.expiring
      ? {
          expires_after: new Date(now).toISOString(),
          expires_before: new Date(now + (params.expiring === "day" ? DAY : 7 * DAY)).toISOString(),
        }
      : {}),
    sort_by: params.sort === "expiring" ? ("expires_at" as const) : ("created_at" as const),
    sort_direction: params.sort === "expiring" ? ("asc" as const) : ("desc" as const),
    limit: APPROVALS_PAGE,
    offset: params.offset,
  };
}

/** The URL for `params`, dropping each default so the plain list has the plain path. */
export function approvalListSearch(params: ApprovalListParams): string {
  const search = new URLSearchParams();
  if (params.status !== "pending") search.set("status", params.status ?? "all");
  if (params.risk) search.set("risk", params.risk);
  if (params.expiring) search.set("expiring", params.expiring);
  if (params.sort !== "newest") search.set("sort", params.sort);
  if (params.offset > 0) search.set("offset", String(params.offset));
  const text = search.toString();
  return text ? `?${text}` : "";
}
