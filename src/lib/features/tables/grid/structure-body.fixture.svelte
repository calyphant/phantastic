<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ComponentProps } from "svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import { PanelHost } from "#lib/features/shell/panel.svelte.ts";
  import StructureBody from "./StructureBody.svelte";

  // The panel's body with its nested host in the test's hands, so a draft editor that reports
  // `dirty` (which no schema editor does yet) can be opened in it.

  let {
    structure,
    onclosed,
  }: {
    structure: ComponentProps<typeof StructureBody>["structure"];
    onclosed: () => void;
  } = $props();
  const client = createQueryClient();
  const host = new PanelHost();
  let draft = $state("");
</script>

{#snippet editor()}
  <label>Draft <input bind:value={draft} /></label>
{/snippet}

<QueryClientProvider {client}>
  <button
    onclick={() =>
      host.open({
        id: "draft",
        title: "Draft editor",
        content: editor,
        dirty: () => draft !== "",
        onClose: () => {
          draft = "";
          onclosed();
        },
      })}>Open draft</button
  >
  <StructureBody {host} schemaHref="/schema/public/tables/users" {structure} />
</QueryClientProvider>
