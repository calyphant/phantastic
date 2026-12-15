<script lang="ts">
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import InfoIcon from "@lucide/svelte/icons/info";
  import type { DriftStatusResponse } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { Access } from "#lib/domain/access/can.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { driftErrorLabel, driftState } from "#lib/domain/migrations/drift.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import AdoptDriftDialog from "./AdoptDriftDialog.svelte";

  // The drift banner (Phase 6 task 53, D22): the policy's drift block, in the migrations layout
  // and on the connection overview. A clean recent scan and a missing drift block show nothing;
  // a scan that never ran is unknown, not clean. Only detected drift offers Adopt, and only to
  // an editor (D22): viewers still see the state, without the button.

  let {
    workspaceId,
    connectionId,
    drift,
    access,
    onAdopted,
  }: {
    workspaceId: string;
    connectionId: string;
    drift: DriftStatusResponse | null | undefined;
    /** `can("migration.create", ...)`: adopting writes a migration. */
    access: Access;
    /** After an adoption, so the page re-reads the policy and the banner clears. */
    onAdopted?: () => void;
  } = $props();

  const status = $derived(driftState(drift));
  const locale = $derived(getLocale());
  let adopting = $state(false);

  const tone = $derived(status === "never-scanned" ? "neutral" : "warning");
  const title = $derived(
    status === "never-scanned"
      ? m.governance_drift_never()
      : status === "failing"
        ? m.governance_drift_failing()
        : m.governance_drift_detected()
  );
  const detail = $derived(
    status === "failing" && drift?.last_error
      ? driftErrorLabel(drift.last_error)
      : status === "detected"
        ? m.governance_drift_detected_hint()
        : null
  );
  const scanned = $derived(
    status === "detected" && drift?.detected_at
      ? formatAbsolute(drift.detected_at, undefined, locale)
      : status === "failing" && drift?.last_attempt_at
        ? formatAbsolute(drift.last_attempt_at, undefined, locale)
        : null
  );
  const showAdopt = $derived(status === "detected" && access.allowed);
</script>

{#if status !== "clean" && status !== "unknown"}
  <div
    role="note"
    class={cn("flex flex-col gap-2 rounded-lg border p-3 text-sm", TONE_CLASS[tone])}
    data-testid="drift-banner"
    data-state={status}
  >
    <p class="flex items-center gap-2 font-medium">
      {#if status === "never-scanned"}
        <InfoIcon class="size-4 shrink-0" aria-hidden="true" />
      {:else}
        <TriangleAlertIcon class="size-4 shrink-0" aria-hidden="true" />
      {/if}
      {title}
    </p>
    {#if detail}<p>{detail}</p>{/if}
    {#if scanned}<p class="text-text-secondary">{scanned}</p>{/if}
    {#if showAdopt}
      <div>
        <Button size="sm" onclick={() => (adopting = true)} data-testid="drift-adopt">
          {m.governance_drift_adopt()}
        </Button>
      </div>
    {/if}
  </div>
  <AdoptDriftDialog
    {workspaceId}
    {connectionId}
    {access}
    open={adopting}
    onOpenChange={(next) => (adopting = next)}
    onAdopted={() => onAdopted?.()}
  />
{/if}
