<script lang="ts">
  import type { RewindPlanResponse } from "#lib/api/index.ts";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import { reversibilityLabel } from "#lib/domain/migrations/revert.ts";
  import { m } from "#paraglide/messages.js";

  // A rewind plan (Phase 6 task 74, D29): the hops, the reversibility in words, the risk and its
  // reasons, and the compensating SQL exactly as the server wrote it. The backup requirement is
  // the plan's `requires_snapshot`, shown beside the plan so the section can require a backup
  // choice before it applies.

  let { plan }: { plan: RewindPlanResponse } = $props();
</script>

<section aria-labelledby="revert-plan-heading" class="grid gap-3" data-testid="revert-plan">
  <h3 id="revert-plan-heading" class="text-base font-semibold">{m.revert_plan_title()}</h3>

  <dl class="grid gap-1 text-sm">
    <div class="flex gap-2">
      <dt class="text-text-secondary">{m.revert_simulation_hops()}</dt>
      <dd class="font-medium" data-testid="revert-plan-hops">{plan.hops}</dd>
    </div>
    <div class="flex gap-2">
      <dt class="text-text-secondary">{m.revert_reversibility_label()}</dt>
      <dd>
        <Badge variant="outline" data-testid="revert-plan-reversibility"
          >{reversibilityLabel(plan.reversibility)}</Badge
        >
      </dd>
    </div>
    <div class="flex gap-2">
      <dt class="text-text-secondary">{m.revert_risk_label()}</dt>
      <dd><RiskBadge level={plan.risk_level} reasons={plan.risk_reasons} /></dd>
    </div>
  </dl>

  <CodeView code={plan.combined_sql} label={m.revert_plan_sql()} />
</section>
