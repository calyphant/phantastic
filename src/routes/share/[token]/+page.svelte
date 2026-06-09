<!-- src/routes/share/[token]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { clearAuthTokens } from "$lib/utils/auth-cookies";
  import { refreshAccountSession } from "$lib/utils/auth-session";
  import { enterWorkspace } from "$lib/utils/workspace-entry";

  const token = $derived($page.params.token);
  const api = createCalyphantApi();

  type State =
    | "loading"
    | "success"
    | "invalid"
    | "expired"
    | "auth_required"
    | "workspace_required";

  let viewState = $state<State>("loading");
  let workspaceSlug = $state<string | null>(null);
  let workspaceName = $state<string | null>(null);
  let error = $state("");

  onMount(async () => {
    if (!token) {
      viewState = "invalid";
      error = "This invite link is not valid.";
      return;
    }

    try {
      const accountSession = await refreshAccountSession();
      if (!accountSession.ok) {
        if (
          accountSession.reason === "missing_refresh_token" ||
          accountSession.reason === "session_invalid" ||
          accountSession.reason === "invalid_token_type" ||
          accountSession.reason === "validation"
        ) {
          clearAuthTokens();
          viewState = "auth_required";
        } else {
          viewState = "invalid";
          error = accountSession.message;
        }
        return;
      }

      const acceptResult = await api.iam.teams.acceptInvite(token, accountSession.accessToken);

      if (acceptResult.ok) {
        const workspacesResult = await api.iam.teams.listWorkspaces(accountSession.accessToken);
        if (!workspacesResult.ok) {
          if (workspacesResult.meta.status === 401) {
            viewState = "auth_required";
          } else {
            viewState = "workspace_required";
            error = workspacesResult.error.error ?? "Choose the accepted workspace before opening it.";
          }
          return;
        }

        const acceptedWorkspace = workspacesResult.data.workspaces.find(
          (workspace) => workspace.id === acceptResult.data.workspace_id
        );
        if (!acceptedWorkspace) {
          viewState = "workspace_required";
          error = "Choose the accepted workspace before opening it.";
          return;
        }

        workspaceSlug = acceptedWorkspace.slug;
        workspaceName = acceptedWorkspace.name;
        viewState = "success";

        const entry = await enterWorkspace({
          id: acceptResult.data.workspace_id,
          slug: acceptedWorkspace.slug,
        });

        if (entry.ok) return;

        if (
          entry.reason === "missing_refresh_token" ||
          entry.reason === "session_invalid" ||
          entry.reason === "invalid_token_type" ||
          entry.reason === "validation"
        ) {
          clearAuthTokens();
          viewState = "auth_required";
        } else if (entry.reason === "workspace_forbidden") {
          viewState = "workspace_required";
          error = "Choose an available workspace before opening this invite.";
        } else {
          viewState = "invalid";
          error = entry.message;
        }
      } else if (acceptResult.meta.status === 401) {
        viewState = "auth_required";
      } else {
        const msg = (acceptResult.error.error ?? "").toLowerCase();
        if (msg.includes("expired") || msg.includes("invalid")) {
          viewState = "expired";
        } else {
          viewState = "invalid";
          error = acceptResult.error.error ?? "This invite link is not valid.";
        }
      }
    } catch {
      viewState = "invalid";
      error = "Something went wrong. Check your connection.";
    }
  });
</script>

<svelte:head>
  <title>Workspace Invite — Calyphant</title>
</svelte:head>

<div class="shell">
  <div class="shell__bg" aria-hidden="true">
    <div class="blob b1"></div>
    <div class="blob b2"></div>
    <div class="grid-pattern"></div>
  </div>

  <div class="card">
    {#if viewState === "loading"}
      <div class="state">
        <div class="spinner-lg">
          <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
            <circle cx="20" cy="20" r="16" stroke="var(--border)" stroke-width="3" />
            <path
              d="M20 4a16 16 0 0 1 16 16"
              stroke="var(--brand)"
              stroke-width="3"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <h1 class="state__title">Checking your invite…</h1>
        <p class="state__sub">Just a second while we verify this link.</p>
      </div>
    {:else if viewState === "success"}
      <div class="state">
        <div class="icon-ring icon-ring--success">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <path
              d="M6 14l5 5 11-11"
              stroke="var(--success)"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </div>
        <h1 class="state__title">You're in!</h1>
        <p class="state__sub">
          You've joined {workspaceName || "the workspace"}. Taking you there now…
        </p>
        <div class="progress-bar">
          <div class="progress-bar__fill"></div>
        </div>
      </div>
    {:else if viewState === "workspace_required"}
      <div class="state">
        <div class="icon-circle icon-circle--warn">
          <svg
            width="32"
            height="32"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 8v4" />
            <path d="M12 16h.01" />
          </svg>
        </div>
        <h1 class="state__title">Choose a workspace</h1>
        <p class="state__body">{error}</p>
        <a href="/workspaces" class="btn-primary">View workspaces</a>
      </div>
    {:else if viewState === "auth_required"}
      <div class="state">
        <div class="icon-ring icon-ring--brand">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <rect
              x="6"
              y="13"
              width="16"
              height="10"
              rx="2"
              stroke="var(--brand)"
              stroke-width="1.5"
            />
            <path
              d="M10 13V9a4 4 0 0 1 8 0v4"
              stroke="var(--brand)"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <h1 class="state__title">Sign in first</h1>
        <p class="state__sub">
          You need a Calyphant account to accept this invite. Sign in or create a free account — the
          invite will be waiting.
        </p>
        <div class="actions">
          <a href="/login?redirect=/share/{token}" class="btn-primary">Sign in</a>
          <a href="/register?redirect=/share/{token}" class="btn-outline">Create account</a>
        </div>
      </div>
    {:else if viewState === "expired"}
      <div class="state">
        <div class="icon-ring icon-ring--warning">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <circle cx="14" cy="14" r="10" stroke="var(--warning)" stroke-width="1.5" />
            <path
              d="M14 9v5M14 17.5v.5"
              stroke="var(--warning)"
              stroke-width="1.8"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <h1 class="state__title">Link expired</h1>
        <p class="state__sub">
          This invite has expired or already been used. Ask the workspace owner to send a fresh one.
        </p>
        <a href="/workspaces" class="btn-outline">Go to my workspaces</a>
      </div>
    {:else}
      <div class="state">
        <div class="icon-ring icon-ring--error">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <circle cx="14" cy="14" r="10" stroke="var(--error)" stroke-width="1.5" />
            <path
              d="M10 10l8 8M18 10L10 18"
              stroke="var(--error)"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <h1 class="state__title">Invalid invite</h1>
        <p class="state__sub">
          {error || "This link doesn't look right. It may have been revoked."}
        </p>
        <a href="/workspaces" class="btn-outline">Go to my workspaces</a>
      </div>
    {/if}

    <!-- Branding -->
    <div class="card__brand">
      <div class="brand-icon">
        <svg width="16" height="16" viewBox="0 0 28 28" fill="none">
          <path
            d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667"
            stroke="white"
            stroke-width="2"
            stroke-linecap="round"
          />
          <circle cx="14" cy="14" r="2.5" fill="white" />
          <path
            d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333"
            stroke="white"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <span>Calyphant</span>
    </div>
  </div>
</div>

<style>
  .shell {
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg);
    padding: 2rem 1rem;
    position: relative;
    overflow: hidden;
  }

  .shell__bg {
    position: fixed;
    inset: 0;
    pointer-events: none;
  }

  .blob {
    position: absolute;
    border-radius: 50%;
    filter: blur(80px);
    opacity: 0.07;
  }

  .b1 {
    width: 500px;
    height: 500px;
    background: var(--brand);
    top: -100px;
    left: -100px;
  }

  .b2 {
    width: 400px;
    height: 400px;
    background: var(--pulse);
    bottom: -100px;
    right: -50px;
  }

  .grid-pattern {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(color-mix(in srgb, var(--border) 50%, transparent) 1px, transparent 1px),
      linear-gradient(
        90deg,
        color-mix(in srgb, var(--border) 50%, transparent) 1px,
        transparent 1px
      );
    background-size: 40px 40px;
    opacity: 0.4;
  }

  .card {
    position: relative;
    width: 100%;
    max-width: 420px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 20px;
    padding: 3rem 2.5rem 2rem;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.2);
    animation: card-in 0.35s cubic-bezier(0.16, 1, 0.3, 1) both;
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  @keyframes card-in {
    from {
      opacity: 0;
      transform: translateY(20px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .state {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 1rem;
    padding-bottom: 2rem;
  }

  .icon-ring {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 2px solid;
    animation: pop-in 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) 0.1s both;
  }

  @keyframes pop-in {
    from {
      transform: scale(0);
      opacity: 0;
    }
    to {
      transform: scale(1);
      opacity: 1;
    }
  }

  .icon-ring--success {
    background: color-mix(in oklab, var(--success) 10%, transparent);
    border-color: color-mix(in oklab, var(--success) 30%, transparent);
  }

  .icon-ring--brand {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
  }

  .icon-ring--warning {
    background: color-mix(in oklab, var(--warning) 10%, transparent);
    border-color: color-mix(in oklab, var(--warning) 30%, transparent);
  }

  .icon-ring--error {
    background: color-mix(in oklab, var(--error) 10%, transparent);
    border-color: color-mix(in oklab, var(--error) 30%, transparent);
  }

  .state__title {
    font-size: 1.625rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.025em;
    margin: 0;
    font-family: var(--font-mono);
  }

  .state__sub {
    font-size: 0.9rem;
    color: var(--text-secondary);
    line-height: 1.6;
    margin: 0;
    max-width: 30ch;
  }

  .spinner-lg {
    animation: spin 1s linear infinite;
    width: 40px;
    height: 40px;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .progress-bar {
    width: 100%;
    height: 3px;
    background: var(--border);
    border-radius: 999px;
    overflow: hidden;
  }

  .progress-bar__fill {
    height: 100%;
    background: var(--success);
    border-radius: 999px;
    animation: fill 2s linear both;
  }

  @keyframes fill {
    from {
      width: 0%;
    }
    to {
      width: 100%;
    }
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    width: 100%;
  }

  .btn-primary {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.75rem 1.5rem;
    background: var(--brand);
    color: #fff;
    font-size: 0.9375rem;
    font-weight: 600;
    border: none;
    border-radius: 8px;
    text-decoration: none;
    font-family: var(--font-sans);
    transition:
      background 0.15s,
      transform 0.12s;
  }

  .btn-primary:hover {
    background: var(--brand-hover);
    transform: translateY(-1px);
  }

  .btn-outline {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.6875rem 1.5rem;
    background: transparent;
    color: var(--text-secondary);
    font-size: 0.875rem;
    font-weight: 500;
    border: 1px solid var(--border);
    border-radius: 8px;
    text-decoration: none;
    font-family: var(--font-sans);
    transition:
      border-color 0.15s,
      color 0.15s;
  }

  .btn-outline:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .card__brand {
    border-top: 1px solid var(--border);
    padding-top: 1.25rem;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .brand-icon {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    background: var(--brand);
    display: flex;
    align-items: center;
    justify-content: center;
  }
</style>
