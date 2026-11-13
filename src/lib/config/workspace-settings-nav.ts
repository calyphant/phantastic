import CreditCardIcon from "@lucide/svelte/icons/credit-card";
import Link2Icon from "@lucide/svelte/icons/link-2";
import SettingsIcon from "@lucide/svelte/icons/settings";
import ShieldIcon from "@lucide/svelte/icons/shield";
import UsersIcon from "@lucide/svelte/icons/users";
import GitBranchIcon from "@lucide/svelte/icons/git-branch";

export const workspaceSettingsNav = [
  { label: "General", segment: "general", icon: SettingsIcon },
  { label: "Team", segment: "team", icon: UsersIcon },
  { label: "Share Links", segment: "share-links", icon: Link2Icon },
  { label: "Security", segment: "security", icon: ShieldIcon },
  { label: "Migrations", segment: "migrations", icon: GitBranchIcon },
  { label: "Billing", segment: "billing", icon: CreditCardIcon },
] as const;

export function workspaceSettingsHref(slug: string, segment: string) {
  return `/w/${slug}/settings/${segment}`;
}
