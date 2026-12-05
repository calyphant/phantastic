<script lang="ts">
  import PlusIcon from "@lucide/svelte/icons/plus";
  import type { ConnectionResponse } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { schemaPageEditing } from "../page-editing.svelte.ts";
  import CreateTablePanel from "./CreateTablePanel.svelte";

  // "New table" (Phase 5 task 66, D22), on the Schema list and the Tables list: both open the
  // one panel, under `schema.change`. A role that may not change the schema sees it disabled with
  // the reason, or not at all where the access says hidden (D12).

  let {
    workspaceId,
    connection,
    role,
    guest,
    impersonating,
    schema,
  }: {
    workspaceId: string;
    connection: ConnectionResponse;
    role: string | null | undefined;
    guest: boolean;
    impersonating: boolean;
    schema: string;
  } = $props();

  const host = usePanelHost();
  const editing = schemaPageEditing(() => ({
    workspaceId,
    connection,
    role,
    guest,
    impersonating,
    schema,
  }));
  const access = $derived(editing.access);
  const shown = $derived(!!host && (access.allowed || access.presentation === "disabled"));
  let open = $state(false);

  function show() {
    if (!host) return;
    open = true;
    host.open({
      id: `table:create:${schema}`,
      title: m.new_table_title(),
      content: panel,
      onClose: () => (open = false),
    });
  }
</script>

{#snippet panel()}
  {#if open}<CreateTablePanel {editing} onclose={() => host?.close()} />{/if}
{/snippet}

{#if shown}
  <Button
    size="sm"
    disabled={!access.allowed}
    title={access.allowed ? undefined : access.blocker.label}
    onclick={show}
    data-testid="new-table"><PlusIcon aria-hidden="true" />{m.new_table_title()}</Button
  >
{/if}
