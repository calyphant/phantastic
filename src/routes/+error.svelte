<!-- src/routes/+error.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
</script>

<div class="min-h-screen flex flex-col items-center justify-center bg-bg px-6">
  <div class="max-w-md w-full text-center">
    <div class="mb-6">
      <svg width="48" height="48" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" class="mx-auto">
        <rect width="28" height="28" rx="7" fill="#4F7CFF"/>
        <path d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667" stroke="white" stroke-width="2" stroke-linecap="round"/>
        <circle cx="14" cy="14" r="2.5" fill="white"/>
        <path d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333" stroke="white" stroke-width="2" stroke-linecap="round"/>
      </svg>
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