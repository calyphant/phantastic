<!-- src/routes/(app)/w/[workspaceSlug]/settings/+page.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import BackLink from "#lib/components/ui/BackLink.svelte";
  import { workspaceSettingsHref, workspaceSettingsNav } from "#lib/config/workspace-settings-nav.ts";

  const workspace = $derived(page.data?.workspace);
  const slug = $derived((page.params as Record<string, string>).workspaceSlug);
  const role = $derived(workspace?.role ?? "viewer");

  const descriptions: Record<string, string> = {
    general: "Name, URL, plan, and danger zone for this workspace.",
    team: "Members, invites, roles, and ownership transfer.",
    "share-links": "Read-only links for clients — no account needed.",
    security: "TLS enforcement and CA trust for every connection.",
    migrations: "Connection governance and promotion environments.",
    billing: "Plan, usage, AI credits, invoices, and billing profile.",
  };

  const groups: { title: string; segments: readonly string[] }[] = [
    { title: "Workspace", segments: ["general", "team", "share-links"] },
    { title: "Governance", segments: ["security", "migrations"] },
    { title: "Billing", segments: ["billing"] },
  ];

  const restrictedBadge: Record<string, string | null> = $derived({
    general: null,
    team: ["owner", "admin"].includes(role) ? null : "Admin to invite",
    "share-links": ["owner", "admin"].includes(role) ? null : "Admin to manage",
    security: role === "owner" ? null : "Owner only",
    migrations: ["owner", "admin"].includes(role) ? null : "Admin to manage",
    billing: null,
  });

  function entry(segment: string) {
    return workspaceSettingsNav.find((item) => item.segment === segment)!;
  }
</script>

<svelte:head>
  <title>Settings — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="settings-page">
  <BackLink href="/w/{slug}" label={workspace?.name ?? "Workspace"} />

  <div class="settings-header">
    <h1 class="settings-title">Settings</h1>
    <p class="settings-subtitle">Everything about this workspace in one place.</p>
  </div>

  {#each groups as group (group.title)}
    <section class="settings-group" aria-label={group.title}>
      <h2 class="settings-group__title">{group.title}</h2>
      <nav class="dir-list" aria-label="{group.title} settings">
        {#each group.segments as segment (segment)}
          {@const item = entry(segment)}
          {@const Icon = item.icon}
          {@const badge = restrictedBadge[segment]}
          <a href={workspaceSettingsHref(slug, item.segment)} class="dir-card">
            <span class="dir-card__icon"><Icon size={18} /></span>
            <span class="dir-card__text">
              <span class="dir-card__label-row">
                <span class="dir-card__label">{item.label}</span>
                {#if badge}
                  <span class="dir-card__badge">{badge}</span>
                {/if}
              </span>
              <span class="dir-card__desc">{descriptions[item.segment] ?? ""}</span>
            </span>
            <span class="dir-card__chev" aria-hidden="true">→</span>
          </a>
        {/each}
      </nav>
    </section>
  {/each}
</div>

<style>
  .settings-page {
    max-width: 680px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }
  .settings-header {
    padding-bottom: 1.5rem;
    border-bottom: 1px solid var(--border);
  }
  .settings-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0 0 0.25rem;
  }
  .settings-subtitle {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }
  .settings-group {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .settings-group__title {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    margin: 0;
  }
  .dir-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .dir-card {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1rem 1.125rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    text-decoration: none;
    transition:
      border-color var(--duration-fast),
      transform var(--duration-fast);
  }
  .dir-card:hover {
    border-color: var(--border-strong);
    transform: translateY(-1px);
  }
  .dir-card__icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    border-radius: var(--radius-md);
    background: var(--brand-subtle);
    color: var(--brand);
    flex-shrink: 0;
  }
  .dir-card__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }
  .dir-card__label-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .dir-card__label {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .dir-card__badge {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 7px;
    border-radius: 999px;
    white-space: nowrap;
  }
  .dir-card__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.45;
  }
  .dir-card__chev {
    color: var(--text-muted);
    font-size: 1rem;
    flex-shrink: 0;
  }
  .dir-card:hover .dir-card__chev {
    color: var(--brand);
  }
</style>
