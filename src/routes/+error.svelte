<!-- src/routes/+error.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import logo from "$lib/assets/logo.svg";

  const status = $derived($page.status);
  const isNotFound = $derived(status === 404);
  const isUnavailable = $derived(status === 503);
  const isAuth = $derived(status === 401 || status === 403);

  const title = $derived(
    isNotFound
      ? "Page not found"
      : isUnavailable
        ? "Service temporarily unavailable"
        : isAuth
          ? "Session expired"
          : "Something went wrong"
  );

  function goBack() {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = "/workspaces";
    }
  }

  function retry() {
    window.location.reload();
  }
</script>

<div class="min-h-screen flex flex-col items-center justify-center bg-bg px-6">
  <div class="max-w-md w-full text-center">
    <div class="mb-6">
      <img src={logo} alt="" width="48" height="48" class="mx-auto" />
    </div>

    <p class="text-7xl font-bold text-brand mb-4" style="font-family: var(--font-mono)">
      {status}
    </p>

    <h1 class="text-2xl font-semibold text-text-primary mb-3">
      {title}
    </h1>

    <p class="text-text-secondary mb-8">
      {$page.error?.message ??
        (isNotFound
          ? "We couldn't find what you were looking for. Let's get you back on track."
          : isUnavailable
            ? "This looks transient — your workspace and data are untouched. Try again."
            : "An unexpected error stopped this page. Try again or go back.")}
    </p>

    <div class="flex flex-wrap items-center justify-center gap-3">
      {#if isAuth}
        <a href="/login" class="btn btn-primary">Sign in again</a>
        <a href="/workspaces" class="btn">Go to workspaces</a>
      {:else if isNotFound}
        <button type="button" class="btn" onclick={goBack}>Go back</button>
        <a href="/workspaces" class="btn btn-primary">Go to workspaces</a>
      {:else}
        <button type="button" class="btn btn-primary" onclick={retry}>Try again</button>
        <button type="button" class="btn" onclick={goBack}>Go back</button>
        <a href="/workspaces" class="btn btn-ghost">Workspaces</a>
      {/if}
    </div>
  </div>
</div>
