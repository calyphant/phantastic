<script lang="ts">
  import GuestPrintGuard from "./GuestPrintGuard.svelte";

  let { guest }: { guest: boolean } = $props();
</script>

<GuestPrintGuard {guest}>
  <p data-testid="table-data">ada@example.com</p>
</GuestPrintGuard>
