<script lang="ts">
  import type { ComponentProps } from "svelte";
  import TableStructure from "#lib/features/schema/table/TableStructure.svelte";
  import type { StructureRequest, TableTab } from "#lib/features/schema/table/tabs.ts";
  import { PanelHost, usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import StructureBody from "./StructureBody.svelte";
  import type { ColumnStructureAction } from "./structure.ts";

  // The Structure panel beside the grid (Phase 5 task 35, Phase 4 D19, spreadsheet.md "Where a
  // table's structure lives"): the Schema page's tabs, built once, in the shell's panel, with
  // "Open in Schema" for the full page. The tabs read the detail query under the grid's own key,
  // so the panel and the grid hold one copy and an edit made here refreshes both (C3).
  //
  // It renders nothing itself: the page mounts it once, outside the grid, so the panel's open tab
  // and its nested editor outlive the grid's toolbar re-rendering, and calls `open`.

  let {
    structure,
  }: {
    structure: Omit<ComponentProps<typeof TableStructure>, "panel">;
  } = $props();

  const outer = usePanelHost();
  // The tabs' editors open here, inside the panel, not in the shell's one panel (StructureBody).
  const inner = new PanelHost();
  let tab = $state<TableTab>("columns");
  let request = $state.raw<StructureRequest | null>(null);
  let asked = 0;

  const id = $derived(
    `structure:${structure.connection.id}:${structure.schema}.${structure.table}`
  );
  const schemaHref = $derived(
    pathOf("/w/[workspaceId]/c/[connectionId]/schema/[schema]/tables/[table]", {
      workspaceId: structure.workspaceId,
      connectionId: structure.connection.id,
      schema: structure.schema,
      table: structure.table,
    })
  );
  const isOpen = $derived(outer?.current?.id === id);

  /** Opens the panel on `at` (else the tab it last showed). */
  export function open(at?: TableTab) {
    if (!outer) return;
    if (at) tab = at;
    outer.open({
      id,
      title: m.structure_panel_title({ table: structure.table }),
      size: "wide",
      content: body,
      // An editor inside holds the unsaved work; the shell asks before it goes.
      dirty: () => inner.current?.dirty?.() ?? false,
      // Closed or replaced (a row panel opened): the editor inside goes too, and runs its own
      // close (a lock it holds, a draft it keeps).
      onClose: () => inner.dispose(),
    });
  }

  /**
   * Opens the panel on the tab that owns the editor, and asks that tab to open it on `column`
   * (the grid's column menu, task 45): the column's editor with a field focused, or Add index.
   */
  export function edit(column: string, action: ColumnStructureAction) {
    asked += 1;
    request =
      action === "index"
        ? { id: asked, column, tab: "indexes" }
        : { id: asked, column, tab: "columns", focus: action === "type" ? "type" : "name" };
    open(request.tab);
  }

  /** Whether the panel is showing now, for the toolbar button's pressed state. */
  export function showing(): boolean {
    return isOpen;
  }

  // Its body is a snippet of this component: once the page has gone (Open in Schema, another
  // table), the panel goes with it, and an editor inside runs its own close. The schema editors
  // hold no draft worth asking about (none reports `dirty`), so leaving asks nothing.
  $effect(() => {
    const host = outer;
    const mine = id;
    return () => {
      if (host?.current?.id === mine) host.dispose();
    };
  });
</script>

{#snippet body()}
  <StructureBody
    host={inner}
    {schemaHref}
    structure={{ ...structure, panel: { tab, choose: (next) => (tab = next), request } }}
  />
{/snippet}
