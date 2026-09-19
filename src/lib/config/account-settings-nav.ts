import UserIcon from "@lucide/svelte/icons/user";
import SlidersHorizontalIcon from "@lucide/svelte/icons/sliders-horizontal";
import BellIcon from "@lucide/svelte/icons/bell";
import KeyRoundIcon from "@lucide/svelte/icons/key-round";
import BriefcaseIcon from "@lucide/svelte/icons/briefcase";

export const accountSettingsNav = [
  { label: "Profile", segment: "profile", icon: UserIcon },
  { label: "Preferences", segment: "preferences", icon: SlidersHorizontalIcon },
  { label: "Notifications", segment: "notifications", icon: BellIcon },
  { label: "API Keys", segment: "api-keys", icon: KeyRoundIcon },
  { label: "Workspaces", segment: "workspace-slots", icon: BriefcaseIcon },
] as const;

export function accountSettingsHref(segment: string) {
  return `/settings/${segment}`;
}
