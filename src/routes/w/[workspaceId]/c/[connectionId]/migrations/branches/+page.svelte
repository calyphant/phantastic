<script lang="ts">
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { buildBranchGraph } from "#lib/domain/migrations/branches.ts";
  import BranchList from "#lib/features/migrations/branches/BranchList.svelte";
  import BranchPanel from "#lib/features/migrations/branches/BranchPanel.svelte";
  import NewBranchDialog from "#lib/features/migrations/branches/NewBranchDialog.svelte";
  import { createBranchTree } from "#lib/features/migrations/branches/tree.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The Branches page (Phase 6 tasks 58, 59 and 60, D23, D24): the canvas and the list beside it,
  // both reading the one tree query, and the selected branch's panel. The canvas is loaded on
  // demand, so the Timeline's bundle carries neither the flow nor ELK; its worker is terminated
  // when the canvas leaves (the canvas owns its layout).

  let { data }: PageProps = $props();

  const tree = createBranchTree(() => ({
    workspaceId: data.workspaceId,
    connectionId: data.connection.id,
  }));

  let view = $state<"canvas" | "list">("canvas");
  let selectedId = $state<string | null>(null);
  const graph = $derived(tree.data ? buildBranchGraph(tree.data) : null);
  const selected = $derived(tree.data?.items.find((item) => item.id === selectedId) ?? null);
</script>

<div class="grid gap-4" data-testid="branches-page">
  <div class="flex flex-wrap items-center gap-2" role="group" aria-label={m.branches_view_label()}>
    <Button
      variant={view === "canvas" ? "default" : "outline"}
      size="sm"
      aria-pressed={view === "canvas"}
      onclick={() => (view = "canvas")}
      data-testid="branches-view-canvas"
    >
      {m.branches_view_canvas()}
    </Button>
    <Button
      variant={view === "list" ? "default" : "outline"}
      size="sm"
      aria-pressed={view === "list"}
      onclick={() => (view = "list")}
      data-testid="branches-view-list"
    >
      {m.branches_view_list()}
    </Button>
    <div class="ml-auto">
      <NewBranchDialog
        workspaceId={data.workspaceId}
        connectionId={data.connection.id}
        tree={tree.data ?? null}
        role={data.role}
        policy={data.policy.ok ? data.policy.data.effective_policy : undefined}
        onCreated={(created) => {
          selectedId = created.id;
        }}
      />
    </div>
  </div>

  <AsyncView query={tree}>
    {#snippet success(treeData)}
      <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div class="grid gap-4">
          {#if view === "canvas"}
            <!-- Imported on demand, so the Timeline's bundle carries neither the flow nor ELK (D24). -->
            {#await import("#lib/features/migrations/branches/BranchCanvas.svelte")}
              <p class="text-sm text-text-secondary" role="status">
                {m.branches_canvas_loading()}
              </p>
            {:then { default: BranchCanvas }}
              {#if graph}
                <BranchCanvas {graph} onSelect={(id) => (selectedId = id)} />
              {/if}
            {:catch}
              <p role="alert" class="text-sm text-destructive">{m.branches_canvas_failed()}</p>
            {/await}
          {:else}
            <BranchList tree={treeData} {selectedId} onSelect={(id) => (selectedId = id)} />
          {/if}
        </div>
        {#if selected}
          {#key selected.id}
            <BranchPanel
              workspaceId={data.workspaceId}
              connectionId={data.connection.id}
              series={selected}
              tree={treeData}
              role={data.role}
              policy={data.policy.ok ? data.policy.data.effective_policy : undefined}
              onDeleted={() => {
                selectedId = null;
              }}
              onClose={() => {
                selectedId = null;
              }}
            />
          {/key}
        {/if}
      </div>
    {/snippet}
  </AsyncView>
</div>
