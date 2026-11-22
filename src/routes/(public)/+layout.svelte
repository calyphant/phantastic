<script lang="ts">
  // Sign-in and other pages that need no session: no sidebar, no switchers, nothing that reads one.
  let { children } = $props();
</script>

<div class="flex min-h-svh flex-col items-center justify-center px-4 py-10">
  {@render children()}
</div>
