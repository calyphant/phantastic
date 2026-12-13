import type { WorkspaceRole } from "#lib/api/index.ts";

// The Activity tabs (Phase 6 task 75, D30): Events for everyone, Deliveries for owners and
// admins only — the outbox holds write actions a viewer must never see (C12).

export type ActivityTab = "events" | "deliveries";

export function activityTabs(role: WorkspaceRole | null | undefined): ActivityTab[] {
  const tabs: ActivityTab[] = ["events"];
  if (role === "owner" || role === "admin") tabs.push("deliveries");
  return tabs;
}
