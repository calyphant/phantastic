<script lang="ts" module>
  export interface Crumb {
    label: string;
    /** Omitted for the page on screen, and for a level whose page does not exist yet. */
    href?: string | null;
  }
</script>

<script lang="ts">
  import BotIcon from "@lucide/svelte/icons/bot";
  import SearchIcon from "@lucide/svelte/icons/search";
  import type { Snippet } from "svelte";
  import LocaleSwitcher from "#lib/components/LocaleSwitcher.svelte";
  import * as Breadcrumb from "#lib/components/ui/breadcrumb/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Sidebar from "#lib/components/ui/sidebar/index.ts";
  import { useAiState } from "#lib/features/ai/state.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import Bell from "#lib/features/notifications/Bell.svelte";
  import AccountMenu from "./AccountMenu.svelte";
  import { pageExists } from "./routes.ts";

  const ai = useAiState();

  // The bar over every signed-in page (F1): the sidebar toggle (the drawer on narrow screens),
  // where you are, the switchers for the level, the language, and the account menu. On a phone
  // only the last crumb shows, so the bar never scrolls sideways.

  let {
    crumbs,
    switchers,
    account,
    onOpenCommand,
  }: {
    crumbs: Crumb[];
    switchers?: Snippet;
    /** The signed-in person; `null` for a share-link guest, who has no account to show. */
    account: {
      name: string;
      email: string;
      staff: boolean;
      /** The person acts as themself (not a staff member viewing as them): writes are theirs. */
      self?: boolean;
    } | null;
    onOpenCommand?: () => void;
  } = $props();
</script>

<header
  class="sticky top-0 z-(--z-sticky) flex h-12 shrink-0 items-center gap-2 border-b bg-background px-3"
>
  <Sidebar.Trigger class="-ml-1" />
  <span aria-hidden="true" class="mr-1 h-4 w-px shrink-0 bg-border"></span>
  <Breadcrumb.Root class="min-w-0 flex-1">
    <Breadcrumb.List class="flex-nowrap">
      {#each crumbs as crumb, index (index)}
        {@const last = index === crumbs.length - 1}
        <Breadcrumb.Item class={last ? "min-w-0" : "hidden md:inline-flex"}>
          {#if last || !crumb.href}
            <Breadcrumb.Page class="truncate">{crumb.label}</Breadcrumb.Page>
          {:else}
            <Breadcrumb.Link href={crumb.href} class="truncate">{crumb.label}</Breadcrumb.Link>
          {/if}
        </Breadcrumb.Item>
        {#if !last}
          <Breadcrumb.Separator class="hidden md:inline-flex" />
        {/if}
      {/each}
    </Breadcrumb.List>
  </Breadcrumb.Root>
  {#if switchers}
    <div class="hidden items-center gap-1 sm:flex">{@render switchers()}</div>
  {/if}
  {#if onOpenCommand}
    <Button
      variant="outline"
      size="sm"
      class="h-7 min-w-7 gap-2 px-2 text-xs text-muted-foreground"
      aria-keyshortcuts="Control+K Meta+K"
      onclick={onOpenCommand}
    >
      <SearchIcon class="size-3.5" aria-hidden="true" />
      <span class="sr-only md:not-sr-only">{m.command_dialog_title()}</span>
      <kbd
        aria-hidden="true"
        class="hidden rounded border bg-muted px-1 font-mono text-[10px] md:inline"
      >
        ⌘K
      </kbd>
    </Button>
  {/if}
  {#if ai?.available && ai.pageContext}
    <Button
      variant="outline"
      size="sm"
      class="h-7 gap-1.5 px-2 text-xs"
      onclick={() => ai.requestOpen()}
    >
      <BotIcon class="size-3.5" aria-hidden="true" />
      <span class="sr-only sm:not-sr-only">{m.ai_open_button()}</span>
    </Button>
  {/if}
  <LocaleSwitcher />
  <!-- The inbox is the person's own; a share-link guest has none (D13). -->
  {#if account && pageExists("/(account)/notifications")}
    <Bell canWrite={account.self ?? false} />
  {/if}
  {#if account}
    <AccountMenu
      name={account.name}
      email={account.email}
      staff={account.staff}
      savesTheme={account.self ?? false}
    />
  {:else}
    <span class="rounded-md border px-2 py-0.5 text-xs text-muted-foreground">
      {m.shell_guest()}
    </span>
  {/if}
</header>
