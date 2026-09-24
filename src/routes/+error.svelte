<!-- src/routes/+error.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import logo from "$lib/assets/logo.svg";

  const status = $derived($page.status);
  const isNotFound = $derived(status === 404);
  const isUnavailable = $derived(status === 503);
  const isAuth = $derived(status === 401 || status === 403);

  // Workspace context survives the failure — the failed URL still tells us
  // which workspace the user was in, so recovery leads back there instead
  // of dumping them on the account workspaces list.
  const workspaceSlug = $derived($page.url.pathname.match(/^\/w\/([^/]+)/)?.[1] ?? null);
  const workspaceHome = $derived(workspaceSlug ? `/w/${workspaceSlug}` : "/workspaces");
  const loginHref = $derived(
    `/login?redirect=${encodeURIComponent($page.url.pathname + $page.url.search)}`
  );

  const title = $derived(
    isNotFound
      ? "Page not found"
      : isUnavailable
        ? "Service temporarily unavailable"
        : isAuth
          ? "Session expired"
          : "Something went wrong"
  );

  const eyebrow = $derived(
    isNotFound
      ? "Not found"
      : isUnavailable
        ? "Transient outage"
        : isAuth
          ? "Authentication"
          : "Unexpected error"
  );

  const dotClass = $derived(
    isNotFound ? "bg-text-muted" : isUnavailable ? "bg-warning" : "bg-error"
  );

  function goBack() {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = workspaceHome;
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

    <p
      class="mb-4 flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-widest text-text-muted"
    >
      <span
        class="inline-block h-2 w-2 rounded-full {dotClass} {isUnavailable ? 'animate-pulse' : ''}"
        aria-hidden="true"
      ></span>
      {eyebrow} · Calyphant
    </p>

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
        <a href={loginHref} class="btn btn-primary">Sign in again</a>
        {#if workspaceSlug}
          <a href={workspaceHome} class="btn">Back to workspace</a>
        {:else}
          <a href="/workspaces" class="btn">Go to workspaces</a>
        {/if}
      {:else if isNotFound}
        <button type="button" class="btn" onclick={goBack}>Go back</button>
        {#if workspaceSlug}
          <a href={workspaceHome} class="btn btn-primary">Back to workspace</a>
        {:else}
          <a href="/workspaces" class="btn btn-primary">Go to workspaces</a>
        {/if}
      {:else}
        <button type="button" class="btn btn-primary" onclick={retry}>Try again</button>
        {#if workspaceSlug}
          <button type="button" class="btn" onclick={() => (window.location.href = workspaceHome)}>
            Back to workspace
          </button>
          <a href="/workspaces" class="btn btn-ghost">Workspaces</a>
        {:else}
          <button type="button" class="btn" onclick={goBack}>Go back</button>
          <a href="/workspaces" class="btn btn-ghost">Workspaces</a>
        {/if}
      {/if}
    </div>
  </div>
</div>
