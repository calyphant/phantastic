<script lang="ts">
  import type { Snippet } from "svelte";
  import { m } from "#paraglide/messages.js";
  import { useGuestGuard } from "./guest-guard.svelte.ts";

  // The Tables list and the grid, wrapped for a share-link guest (D27): on paper the data is
  // replaced by a notice. For a member this renders its content and nothing else.

  let { guest, children }: { guest: boolean; children: Snippet } = $props();

  useGuestGuard(() => guest);
</script>

{#if guest}
  <div class="print:hidden" data-print-guarded>{@render children()}</div>
  <p class="hidden text-sm print:block" data-testid="guest-print-notice">
    {m.tables_guest_print_notice()}
  </p>
{:else}
  {@render children()}
{/if}
