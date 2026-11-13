<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/recommendations/+page.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { onDestroy } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";
  import { isBusinessPlusTier } from "#lib/utils/monitoring-tier.ts";
  import { Card, CardContent } from "#lib/components/ui/card/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import TierGateNotice from "#lib/components/monitoring/TierGateNotice.svelte";
  import Drawer from "#lib/components/ui/Drawer.svelte";
  import SparklesIcon from "@lucide/svelte/icons/sparkles";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import CheckIcon from "@lucide/svelte/icons/check";
  import type { MonitoringRecommendation } from "#lib/api/types.ts";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  const slug = $derived((page.data?.workspaceSlug as string | undefined) ?? "");
  const connId = $derived((page.data?.connectionId as string | undefined) ?? "");
  const billingTier = $derived(page.data?.workspace?.billing_tier as string | undefined);
  const isBusinessPlus = $derived(isBusinessPlusTier(billingTier));

  let schemaName = $state("public");
  let minMs = $state(100);
  let analyzing = $state(false);
  let recommendations = $state<MonitoringRecommendation[] | null>(null);
  let rateLimited = $state(false);
  let cooldownSecs = $state(0);
  let cooldownInterval: ReturnType<typeof setInterval> | null = null;

  let selected = $state<MonitoringRecommendation | null>(null);
  let labelInput = $state("");
  let applying = $state(false);
  let applyResult = $state<{ ok: boolean; message: string } | null>(null);
  const appliedTitles = $state(new Set<string>());

  function startCooldown(seconds: number) {
    rateLimited = true;
    cooldownSecs = seconds;
    if (cooldownInterval) clearInterval(cooldownInterval);
    cooldownInterval = setInterval(() => {
      cooldownSecs -= 1;
      if (cooldownSecs <= 0) {
        rateLimited = false;
        if (cooldownInterval) clearInterval(cooldownInterval);
        cooldownInterval = null;
      }
    }, 1000);
  }

  async function analyze() {
    analyzing = true;
    const r = await api.platform.monitoring.createRecommendations(connId, { schema_name: schemaName, min_ms: minMs });
    if (r.ok) {
      recommendations = r.data.recommendations;
    } else if (r.meta.status === 429) {
      startCooldown(60);
      toast.warning("Rate limited", "Recommendations can be generated 3 times per minute. Try again shortly.");
    } else if (r.meta.status === 403) {
      toast.error("Insufficient privileges", r.error.error);
    } else {
      toast.error("Couldn't generate recommendations", r.error.error);
    }
    analyzing = false;
  }

  function openRecommendation(rec: MonitoringRecommendation) {
    selected = rec;
    labelInput = rec.title.slice(0, 60);
    applyResult = null;
  }

  async function copySql(sql: string) {
    await navigator.clipboard.writeText(sql);
    toast.success("Copied", "SQL copied to clipboard.");
  }

  function openInEditor(sql: string) {
    window.location.href = `/w/${slug}/connections/${connId}/queries?sql=${encodeURIComponent(sql)}`;
  }

  async function applyRecommendation() {
    if (!selected) return;
    applying = true;
    applyResult = null;
    const r = await api.platform.monitoring.applyRecommendation(connId, {
      sql: selected.sql,
      label: labelInput || selected.title,
      apply_immediately: false,
    });
    if (r.ok) {
      if (r.data.syntax_valid) {
        applyResult = { ok: true, message: r.data.message };
        appliedTitles.add(selected.title);
        toast.success("Migration created", r.data.message);
      } else {
        applyResult = { ok: false, message: r.data.error };
        toast.error("SQL syntax error", r.data.error);
      }
    } else {
      applyResult = { ok: false, message: r.error.error };
      toast.error("Couldn't create migration", r.error.error);
    }
    applying = false;
  }

  onDestroy(() => {
    if (cooldownInterval) clearInterval(cooldownInterval);
  });

  function impactVariant(impact: string): "destructive" | "secondary" | "outline" {
    if (impact === "high") return "destructive";
    if (impact === "medium") return "secondary";
    return "outline";
  }
</script>

<svelte:head>
  <title>Monitoring — Recommendations</title>
</svelte:head>

{#if !isBusinessPlus}
  <TierGateNotice requiredTier="mega_team" workspaceSlug={slug} feature="AI recommendations" variant="page" />
{:else}
  <div class="recs-page">
    <Card class="analyze-card">
      <CardContent class="analyze-card__content">
        <div class="analyze-card__info">
          <div class="analyze-card__icon">
            <SparklesIcon size={20} />
          </div>
          <div>
            <p class="analyze-card__title">AI-generated index &amp; schema recommendations</p>
            <p class="analyze-card__desc">
              Analyzes slow queries, existing indexes, and schema context to suggest improvements. Limited to 3 analyses per minute.
            </p>
          </div>
        </div>

        <div class="analyze-card__controls">
          <label class="filter-field">
            <span>Schema</span>
            <input class="input" type="text" bind:value={schemaName} />
          </label>
          <label class="filter-field">
            <span>Min query duration</span>
            <select class="input" bind:value={minMs}>
              <option value={0}>Any</option>
              <option value={50}>50ms+</option>
              <option value={100}>100ms+</option>
              <option value={500}>500ms+</option>
            </select>
          </label>
          {#if rateLimited}
            <p class="cooldown-note">Try again in {cooldownSecs}s</p>
          {/if}
          <button type="button" class="btn btn-primary" onclick={analyze} disabled={analyzing || rateLimited}>
            {#if analyzing}
              Analyzing…
            {:else}
              <SparklesIcon size={14} />
              Analyze &amp; generate recommendations
            {/if}
          </button>
        </div>
      </CardContent>
    </Card>

    {#if recommendations !== null}
      {#if recommendations.length === 0}
        <Card class="all-good">
          <CardContent class="all-good__content">
            <CheckIcon size={18} />
            <p>No recommendations — this schema looks well-tuned for the queries analyzed.</p>
          </CardContent>
        </Card>
      {:else}
        <div class="rec-list">
          {#each recommendations as rec (rec.title)}
            <button type="button" class="rec-card" onclick={() => openRecommendation(rec)}>
              <div class="rec-card__header">
                <Badge variant={impactVariant(rec.impact)}>{rec.impact}</Badge>
                <span class="rec-card__title">{rec.title}</span>
                {#if appliedTitles.has(rec.title)}
                  <Badge variant="outline">Applied</Badge>
                {/if}
                <span class="rec-card__table mono">{rec.table}</span>
              </div>
              <p class="rec-card__reason">{rec.reason}</p>
            </button>
          {/each}
        </div>
      {/if}
    {/if}
  </div>
{/if}

<Drawer
  open={selected !== null}
  title={selected?.title ?? ""}
  subtitle={selected?.table}
  width="lg"
  onclose={() => (selected = null)}
>
  {#snippet body()}
    {#if selected}
      <p class="detail-reason">{selected.reason}</p>
      <pre class="sql-block">{selected.sql}</pre>

      {#if selected.affected_queries.length > 0}
        <div class="affected-queries">
          <p class="affected-queries__title">Affected queries</p>
          {#each selected.affected_queries as q, i (i)}
            <pre class="sql-block sql-block--sm">{q}</pre>
          {/each}
        </div>
      {/if}

      {#if !appliedTitles.has(selected.title)}
        <div class="apply-form">
          <label class="filter-field">
            <span>Migration label</span>
            <input class="input" type="text" bind:value={labelInput} />
          </label>
          {#if applyResult}
            <p class:apply-result--ok={applyResult.ok} class:apply-result--error={!applyResult.ok} class="apply-result">
              {applyResult.message}
            </p>
          {/if}
        </div>
      {:else}
        <p class="apply-result apply-result--ok">Migration created.</p>
      {/if}
    {/if}
  {/snippet}
  {#snippet footer()}
    {#if selected}
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => selected && copySql(selected.sql)}>
        <CopyIcon size={14} />
        Copy SQL
      </button>
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => selected && openInEditor(selected.sql)}>
        Run in editor
      </button>
      {#if !appliedTitles.has(selected.title)}
        <button type="button" class="btn btn-primary btn-sm" onclick={applyRecommendation} disabled={applying}>
          {applying ? "Creating…" : "Create migration"}
        </button>
      {/if}
    {/if}
  {/snippet}
</Drawer>

<style>
  .recs-page {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  :global(.analyze-card) {
    background: var(--pulse-subtle);
    border-color: var(--pulse-border);
  }
  :global(.analyze-card__content) {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .analyze-card__info {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
  }
  .analyze-card__icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: var(--radius-lg);
    background: var(--surface);
    border: 1px solid var(--pulse-border);
    color: var(--pulse);
    flex-shrink: 0;
  }
  .analyze-card__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }
  .analyze-card__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: var(--space-1) 0 0;
  }
  .analyze-card__controls {
    display: flex;
    align-items: flex-end;
    gap: var(--space-3);
    flex-wrap: wrap;
  }

  .filter-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .filter-field .input {
    width: auto;
    min-width: 140px;
  }

  .cooldown-note {
    font-size: 0.75rem;
    color: var(--warning);
    margin: 0;
  }

  :global(.all-good) {
    background: var(--success-subtle);
    border-color: var(--success-border);
  }
  :global(.all-good__content) {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--success);
  }
  :global(.all-good__content) p {
    color: var(--text-secondary);
    margin: 0;
    font-size: 0.8125rem;
  }

  .rec-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .rec-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    text-align: left;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    cursor: pointer;
    transition:
      border-color var(--duration-fast) var(--ease-out),
      background var(--duration-fast) var(--ease-out);
  }
  .rec-card:hover {
    border-color: var(--border-strong);
    background: var(--surface-subtle);
  }

  .rec-card__header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .rec-card__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .rec-card__table {
    margin-left: auto;
    color: var(--text-muted);
    font-size: 0.75rem;
  }
  .rec-card__reason {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .detail-reason {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .affected-queries__title {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
    margin: 0 0 var(--space-2);
  }

  .sql-block--sm {
    font-size: 0.75rem;
    padding: var(--space-2) var(--space-3);
    margin-bottom: var(--space-2);
  }

  .apply-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .apply-result {
    font-size: 0.8125rem;
    margin: 0;
  }
  .apply-result--ok {
    color: var(--success);
  }
  .apply-result--error {
    color: var(--error);
  }

  .mono {
    font-family: var(--font-mono);
  }
</style>
