<script lang="ts">
  import GaugeIcon from "@lucide/svelte/icons/gauge";
  import type { PlanLimits } from "#lib/api/index.ts";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { buttonVariants } from "#lib/components/ui/button/index.ts";
  import type { PlanLimitKey } from "#lib/domain/access/actions.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale, localizeHref } from "#paraglide/runtime.js";
  import { formatLimit, limitLabel } from "./plan-limit.ts";

  // Shown where a plan limit stopped an action (a 402, or the access check's `plan_limit`): which
  // limit, what the plan allows, what is in use, and where to change the plan. Only owners and
  // admins can open billing (the API answers 404 to others), so everyone else is told who can.

  let {
    limit,
    limits,
    used,
    workspaceId,
    canChangePlan,
  }: {
    /** The limit the action consumes, as named in `PlanLimits`. */
    limit: PlanLimitKey;
    /** The workspace's limits from `GET /billing/limits/{id}`, when they have been read. */
    limits: PlanLimits | null | undefined;
    /** Current use against the limit, when the caller knows it. */
    used?: number | null;
    workspaceId: string;
    /** `can("billing.manage", ...)` allowed this viewer. */
    canChangePlan: boolean;
  } = $props();

  const locale = $derived(getLocale());
  const allowed = $derived(limits ? formatLimit(limit, limits[limit], locale) : null);
  const inUse = $derived(used == null ? null : formatLimit(limit, used, locale));
  const plansHref = $derived(
    localizeHref(`/w/${encodeURIComponent(workspaceId)}/settings/billing/plans`)
  );
</script>

<Alert.Root data-slot="plan-limit">
  <GaugeIcon aria-hidden="true" />
  <Alert.Title>{m.limit_reached_title({ name: limitLabel(limit) })}</Alert.Title>
  <Alert.Description class="grid gap-3">
    <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      <dt>{m.limit_allowed()}</dt>
      <dd class="font-medium text-foreground tabular-nums">
        {#if allowed}{allowed}{:else}<Unknown />{/if}
      </dd>
      {#if used !== undefined}
        <dt>{m.limit_in_use()}</dt>
        <dd class="font-medium text-foreground tabular-nums">
          {#if inUse}{inUse}{:else}<Unknown />{/if}
        </dd>
      {/if}
    </dl>
    {#if canChangePlan}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- localised above -->
      <a
        href={plansHref}
        data-slot="button"
        class={buttonVariants({ variant: "outline", size: "sm", class: "justify-self-start" })}
      >
        {m.limit_see_plans()}
      </a>
    {:else}
      <p>{m.limit_ask_admin()}</p>
    {/if}
  </Alert.Description>
</Alert.Root>
