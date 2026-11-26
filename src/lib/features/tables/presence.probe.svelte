<script lang="ts">
  import { createPresence } from "./presence.svelte.ts";
  import type { TableRef } from "#lib/api/index.ts";

  let {
    workspaceId,
    ref,
    userId,
    keys,
  }: { workspaceId: string; ref: TableRef; userId: string | null; keys: (string | null)[] } =
    $props();
  const presence = createPresence(() => ({ workspaceId, ref, userId, enabled: true }));
</script>

<ul>
  {#each keys as key, index (index)}
    {@const mark = presence.markOf(key)}
    <li data-testid="row-{index}">
      {#if mark}{mark.mine ? "mine" : (mark.email ?? "Another member")}{:else}clean{/if}
    </li>
  {/each}
</ul>
