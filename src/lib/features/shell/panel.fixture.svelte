<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { usePanelHost } from "./panel.svelte.ts";

  // Opens panels the way a page does, one of them holding unsaved work.

  const host = usePanelHost()!;
  let draft = $state("");
</script>

{#snippet details()}
  <p>Row 42</p>
{/snippet}

{#snippet editor()}
  <label class="grid gap-1 text-sm">
    Name
    <input class="rounded border px-2 py-1" bind:value={draft} />
  </label>
{/snippet}

<!-- Uncontrolled: what is typed lives only in this node, so a remount would lose it. -->
{#snippet note()}
  <label class="grid gap-1 text-sm">
    Note
    <input class="rounded border px-2 py-1" />
  </label>
{/snippet}

<div class="mt-4 flex gap-2">
  <Button onclick={() => host.open({ id: "details", title: "Row details", content: details })}>
    Open details
  </Button>
  <Button
    onclick={() =>
      host.open({ id: "editor", title: "Edit row", content: editor, dirty: () => draft !== "" })}
  >
    Open editor
  </Button>
  <Button onclick={() => host.open({ id: "note", title: "Note", content: note })}>Open note</Button>
</div>
