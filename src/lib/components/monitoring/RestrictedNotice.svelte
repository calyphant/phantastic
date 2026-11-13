<!-- src/lib/components/monitoring/RestrictedNotice.svelte -->
<script lang="ts">
  import { Card, CardContent } from "#lib/components/ui/card/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import LockIcon from "@lucide/svelte/icons/lock";

  interface Props {
    message: string;
    requiredRole?: string | null;
    compact?: boolean;
  }

  let { message, requiredRole, compact = false }: Props = $props();
</script>

{#if compact}
  <span class="restricted-inline" title={message}>
    <Badge variant="outline" class="restricted-badge">
      <LockIcon size={11} />
      Restricted
    </Badge>
  </span>
{:else}
  <Card class="restricted-card">
    <CardContent class="restricted-card__content">
      <div class="restricted-icon">
        <LockIcon size={16} />
      </div>
      <div class="restricted-body">
        <p class="restricted-message">{message}</p>
        {#if requiredRole}
          <code class="restricted-hint">GRANT {requiredRole} TO your_role;</code>
        {/if}
      </div>
    </CardContent>
  </Card>
{/if}

<style>
  .restricted-inline {
    display: inline-flex;
  }
  :global(.restricted-badge) {
    color: var(--text-muted);
    background: var(--surface-subtle);
    border-color: var(--border);
  }

  :global(.restricted-card) {
    background: var(--info-subtle);
    border-color: var(--info-border);
  }
  :global(.restricted-card__content) {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
  }
  .restricted-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-md);
    background: var(--surface);
    border: 1px solid var(--info-border);
    color: var(--info);
    flex-shrink: 0;
  }
  .restricted-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
  }
  .restricted-message {
    font-size: 0.8125rem;
    color: var(--text-primary);
    margin: 0;
  }
  .restricted-hint {
    display: inline-block;
    width: fit-content;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 3px 8px;
    color: var(--text-secondary);
  }
</style>
