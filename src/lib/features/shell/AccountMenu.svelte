<script lang="ts">
  import LogOutIcon from "@lucide/svelte/icons/log-out";
  import ShieldIcon from "@lucide/svelte/icons/shield";
  import { userPrefersMode } from "mode-watcher";
  import { goto } from "$app/navigation";
  import { signOut } from "#lib/api/index.ts";
  import { clearAllQueryDrafts } from "#lib/features/sql-editor/drafts.svelte.ts";
  import { chooseTheme as pickTheme } from "#lib/features/account/theme.svelte.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import { pageExists, pathOf } from "./routes.ts";

  // The person's own menu (F1): who is signed in, the theme, the staff console for superadmins
  // once it exists, and sign out.

  let {
    name,
    email,
    staff,
    savesTheme = false,
  }: {
    name: string;
    email: string;
    /** A superadmin, who gets the way into the staff console. */
    staff: boolean;
    /** The theme choice is also written to the person's preference (not while viewing as them). */
    savesTheme?: boolean;
  } = $props();

  const initials = $derived(
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join("") || email.slice(0, 1).toUpperCase()
  );

  const adminHref = $derived(staff && pageExists("/admin") ? pathOf("/admin", {}) : null);

  let signingOut = $state(false);
  async function leave() {
    if (signingOut) return;
    signingOut = true;
    try {
      await signOut();
      clearAllQueryDrafts();
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- localizeHref resolves it
      await goto(localizeHref("/"), { refreshAll: true });
    } finally {
      signingOut = false;
    }
  }

  function chooseTheme(value: string) {
    if (value === "system" || value === "light" || value === "dark") {
      void pickTheme(value, savesTheme);
    }
  }
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger
    class="inline-flex size-8 items-center justify-center rounded-full border bg-surface-subtle text-xs font-semibold outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    <span aria-hidden="true">{initials}</span>
    <span class="sr-only">{m.shell_account_menu({ name: name || email })}</span>
  </DropdownMenu.Trigger>
  <DropdownMenu.Content align="end" class="w-60">
    <DropdownMenu.Label class="grid font-normal">
      <span class="truncate font-medium">{name || email}</span>
      {#if name}
        <span class="truncate text-xs text-muted-foreground">{email}</span>
      {/if}
    </DropdownMenu.Label>
    <DropdownMenu.Separator />
    <DropdownMenu.Group>
      <DropdownMenu.GroupHeading>{m.shell_theme()}</DropdownMenu.GroupHeading>
      <DropdownMenu.RadioGroup value={userPrefersMode.current} onValueChange={chooseTheme}>
        <DropdownMenu.RadioItem value="system">{m.shell_theme_system()}</DropdownMenu.RadioItem>
        <DropdownMenu.RadioItem value="light">{m.shell_theme_light()}</DropdownMenu.RadioItem>
        <DropdownMenu.RadioItem value="dark">{m.shell_theme_dark()}</DropdownMenu.RadioItem>
      </DropdownMenu.RadioGroup>
    </DropdownMenu.Group>
    <DropdownMenu.Separator />
    {#if adminHref}
      <DropdownMenu.Item>
        {#snippet child({ props })}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
          <a href={adminHref} {...props}>
            <ShieldIcon aria-hidden="true" />
            {m.shell_staff_console()}
          </a>
        {/snippet}
      </DropdownMenu.Item>
    {/if}
    <DropdownMenu.Item disabled={signingOut} onSelect={leave}>
      <LogOutIcon aria-hidden="true" />
      {m.shell_sign_out()}
    </DropdownMenu.Item>
  </DropdownMenu.Content>
</DropdownMenu.Root>
