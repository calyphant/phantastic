<script lang="ts">
  import { goto } from "$app/navigation";
  import * as Command from "#lib/components/ui/command/index.ts";
  import { m } from "#paraglide/messages.js";
  import type { NavSection } from "./nav.ts";

  // Global Cmd/Ctrl+K navigation palette mounted by `AppShell`. Uses the same permission-filtered
  // `sections` list as the sidebar so it never exposes a route the viewer cannot open (F2).

  let { sections, open = $bindable(false) }: { sections: NavSection[]; open?: boolean } = $props();
  let query = $state("");

  function onkeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
      event.preventDefault();
      open = !open;
      if (open) query = "";
    }
  }

  function select(href: string) {
    open = false;
    query = "";
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- built by navFor/pathOf
    void goto(href);
  }
</script>

<svelte:window {onkeydown} />

<Command.Dialog bind:open bind:value={query} data-testid="command-palette">
  <Command.Input placeholder={m.command_dialog_placeholder()} />
  <Command.List>
    <Command.Empty>{m.command_dialog_empty()}</Command.Empty>
    {#each sections as section (section.id)}
      <Command.Group heading={section.label ?? m.shell_navigation()}>
        {#each section.items as item (item.id)}
          {@const Icon = item.icon}
          <Command.Item value={item.label} onSelect={() => select(item.href)}>
            <Icon class="size-4" aria-hidden="true" />
            <span>{item.label}</span>
          </Command.Item>
        {/each}
      </Command.Group>
    {/each}
  </Command.List>
</Command.Dialog>
