<!-- src/routes/+error.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import logo from "$lib/assets/logo.svg";
</script>

<div class="min-h-screen flex flex-col items-center justify-center bg-bg px-6">
  <div class="max-w-md w-full text-center">
    <div class="mb-6">
      <img src={logo} alt="" width="48" height="48" class="mx-auto" />
    </div>

    <p class="text-7xl font-bold text-brand mb-4" style="font-family: var(--font-mono)">
      {$page.status}
    </p>

    <h1 class="text-2xl font-semibold text-text-primary mb-3">
      {$page.status === 404 ? "Page not found" : "Something went wrong"}
    </h1>

    <p class="text-text-secondary mb-8">
      {$page.error?.message ?? "We couldn't find what you were looking for. Let's get you back on track."}
    </p>

    <a href="/workspaces" class="btn btn-primary">Go to workspaces</a>
  </div>
</div>