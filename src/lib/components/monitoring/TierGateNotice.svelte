<!-- src/lib/components/monitoring/TierGateNotice.svelte -->
<script lang="ts">
  import { Card, CardContent } from "#lib/components/ui/card/index.ts";
  import SparklesIcon from "@lucide/svelte/icons/sparkles";

  interface Props {
    requiredTier: "team" | "mega_team";
    workspaceSlug: string;
    feature: string;
    variant?: "page" | "inline";
  }

  let { requiredTier, workspaceSlug, feature, variant = "page" }: Props = $props();

  const tierLabel = $derived(requiredTier === "mega_team" ? "Business" : "Team");
</script>

<Card class="tier-gate tier-gate--{variant}">
  <CardContent class="tier-gate__content">
    <div class="tier-gate__icon">
      <SparklesIcon size={variant === "page" ? 22 : 16} />
    </div>
    <div class="tier-gate__body">
      <h3 class="tier-gate__title">{feature} requires {tierLabel}</h3>
      <p class="tier-gate__desc">
        Upgrade this workspace to the {tierLabel} plan or higher to unlock {feature.toLowerCase()}.
      </p>
      <a class="btn btn-primary btn-sm tier-gate__cta" href="/w/{workspaceSlug}/settings/billing">
        View plans
      </a>
    </div>
  </CardContent>
</Card>

<style>
  :global(.tier-gate) {
    background: var(--pulse-subtle);
    border-color: var(--pulse-border);
  }
  :global(.tier-gate--page) {
    margin: var(--space-8) auto;
    max-width: 460px;
  }
  :global(.tier-gate__content) {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: var(--space-3);
  }
  :global(.tier-gate--inline .tier-gate__content) {
    flex-direction: row;
    text-align: left;
    align-items: flex-start;
  }

  .tier-gate__icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: var(--radius-lg);
    background: var(--surface);
    border: 1px solid var(--pulse-border);
    color: var(--pulse);
    flex-shrink: 0;
  }
  :global(.tier-gate--inline) .tier-gate__icon {
    width: 32px;
    height: 32px;
  }

  .tier-gate__body {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }
  :global(.tier-gate--inline) .tier-gate__body {
    align-items: flex-start;
  }

  .tier-gate__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }
  .tier-gate__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }
  .tier-gate__cta {
    margin-top: var(--space-1);
  }
</style>
