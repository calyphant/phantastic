<script lang="ts" generics="Body extends object">
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import ClockIcon from "@lucide/svelte/icons/clock";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import LockIcon from "@lucide/svelte/icons/lock";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { untrack, type Snippet } from "svelte";
  import { schemaRefusal, type ApplyMode } from "#lib/api/index.ts";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import type { Answer } from "#lib/domain/schema-change/machine.ts";
  import ConfirmTokenDialog from "#lib/features/confirm/ConfirmTokenDialog.svelte";
  import type { Challenge } from "#lib/features/confirm/confirm-token.svelte.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import RiskView from "#lib/features/risk/RiskView.svelte";
  import { m } from "#paraglide/messages.js";
  import { schemaChangeMessage } from "./code-message.ts";
  import type { SchemaChangeFlow } from "./flow.svelte.ts";
  import WarningView from "./WarningView.svelte";

  // The preview and apply half of every schema edit (schema.md, "The schema-change flow"). The
  // caller renders its draft form as `children` and calls `flow.edit()` on every change; this
  // panel renders what the server answered, exactly as returned, and offers what the server and
  // the policy allow. Closing the panel abandons the request in flight.

  let {
    flow,
    title,
    target,
    fields = [],
    migrationHref,
    extensionsHref,
    incomplete = false,
    children,
  }: {
    flow: SchemaChangeFlow<Body>;
    /** What the change is, such as "Add column". */
    title: string;
    /** The object changed, as named in the confirmation and typed for destructive changes. */
    target: string;
    /** The draft form's field names, as dotted request paths, so 422 problems land on them. */
    fields?: readonly string[];
    /** The migration on the timeline, for a change registered rather than applied. */
    migrationHref?: (migrationId: string) => string;
    /** The extensions page, linked from an extension warning. */
    extensionsHref?: string;
    /**
     * The draft breaks a rule the server would refuse, shown on its field by the editor: the
     * preview waits until it is fixed rather than spend a round trip on a known refusal.
     */
    incomplete?: boolean;
    children?: Snippet;
  } = $props();

  const MODE_LABEL = {
    now: m.schema_change_mode_now,
    pending: m.schema_change_mode_pending,
    review_required: m.schema_change_mode_review,
    background: m.schema_change_mode_background,
    queued: m.schema_change_mode_pending,
  } satisfies Record<ApplyMode, () => string>;

  const MODE_HINT = {
    now: m.schema_change_mode_now_hint,
    pending: m.schema_change_mode_pending_hint,
    review_required: m.schema_change_mode_review_hint,
    background: m.schema_change_mode_background_hint,
    queued: m.schema_change_mode_pending_hint,
  } satisfies Record<ApplyMode, () => string>;

  const id = $props.id();
  const current = $derived(flow.state);
  const access = $derived(flow.access);
  const offer = $derived(flow.offer);
  const shown: Answer | null = $derived(
    current.status === "previewed" ||
      current.status === "submitting" ||
      current.status === "needs_confirmation"
      ? current.preview
      : null
  );

  // The mode the person picked, kept while it is still offered; otherwise the preferred one.
  let picked = $state<ApplyMode | null>(null);
  const mode = $derived(
    offer && picked && offer.modes.includes(picked) ? picked : offer?.preferred
  );

  let dialog = $state<ReturnType<typeof ConfirmTokenDialog>>();
  let asked: Challenge | null = null;

  function ask(challenge: Challenge) {
    if (challenge === asked) return;
    asked = challenge;
    dialog?.ask(challenge);
  }

  $effect(() => {
    const challenge = flow.challenge;
    if (challenge) untrack(() => ask(challenge));
  });

  $effect(() => {
    // Closing the panel (unmounting it) abandons whatever is in flight.
    return () => flow.close();
  });

  // Destructive and security-decreasing changes are confirmed by typing the object's name.
  const typed = $derived.by(() => {
    const level = flow.challenge?.riskLevel ?? shown?.risk_level;
    return level === "destructive" || level === "security_sensitive" ? target : undefined;
  });

  async function confirm(token: string) {
    await flow.confirm(token);
    const again = flow.challenge;
    if (again) {
      // A fresh challenge (the last token was refused): ask it in the same dialog, kept open.
      ask(again);
      throw new Error("confirmation asked again");
    }
  }

  const label = (object: Answer["affected_objects"] extends (infer O)[] | undefined ? O : never) =>
    [object.schema_name, object.table_name, object.name].filter(Boolean).join(".");
</script>

<section class="grid gap-4" aria-labelledby="{id}-title" aria-busy={flow.busy}>
  <h2 id="{id}-title" class="text-base font-semibold">{title}</h2>

  <!-- The draft is locked while a submit is in flight: the flow ignores edits then (it sends the
       previewed body), so a field changed now would show a choice that was not sent. -->
  <fieldset class="contents" disabled={current.status === "submitting"}>
    {@render children?.()}
  </fieldset>

  {#if !access.allowed}
    <Alert.Root data-slot="schema-change-blocked">
      <LockIcon aria-hidden="true" />
      <Alert.Title>{access.blocker.label}</Alert.Title>
      {#if access.blocker.message || flow.retryEpoch}
        <Alert.Description class="grid gap-2">
          {#if access.blocker.message}<p>{access.blocker.message}</p>{/if}
          {#if flow.retryEpoch}
            {@const retry = flow.retryEpoch}
            <Button variant="outline" size="sm" class="w-fit" onclick={() => retry()}>
              {m.state_retry()}
            </Button>
          {/if}
        </Alert.Description>
      {/if}
    </Alert.Root>
  {/if}

  <!-- The flow replaced the person's preview on its own (the schema moved, or the token ran out).
       The notice stays with the new preview, so a click on Apply that did not apply is explained
       rather than looking like nothing happened (schema.md, the STALE_SCHEMA row). -->
  {#if flow.replaced && (current.status === "previewing" || current.status === "previewed")}
    <Alert.Root role="status" data-slot="schema-change-replaced">
      <RefreshCwIcon aria-hidden="true" />
      <Alert.Title>
        {flow.replaced === "confirmation_expired"
          ? m.confirm_token_expired()
          : m.schema_change_stale()}
      </Alert.Title>
      <Alert.Description>{m.schema_change_restaled_hint()}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if current.status === "previewing"}
    <p class="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
      {m.schema_change_previewing()}
    </p>
  {/if}

  {#if shown}
    <div class="grid gap-4" data-slot="schema-change-preview">
      {#if shown.message}
        <p class="text-sm">{shown.message}</p>
      {/if}
      <RiskView level={shown.risk_level} reasons={shown.risk_reasons} sql={shown.sql} />

      {#if shown.affected_objects?.length}
        <div class="grid gap-1">
          <h3 class="text-sm font-medium">{m.schema_change_affected()}</h3>
          <ul class="grid gap-0.5 text-sm">
            {#each shown.affected_objects as object, index (index)}
              <li>
                <span class="font-mono">{label(object)}</span>
                <span class="text-muted-foreground">({object.type}, {object.operation})</span>
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if shown.warnings?.length}
        <div class="grid gap-2">
          <h3 class="text-sm font-medium">{m.schema_change_warnings()}</h3>
          <ul class="grid gap-3">
            {#each shown.warnings as warning, index (index)}
              <li class="rounded-md border border-border p-3">
                <WarningView {warning} {extensionsHref} />
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if shown.conflicts?.length && !shown.warnings?.some((w) => w.code === "SCHEMA_CHANGE_CONFLICTS")}
        <div class="grid gap-1">
          <h3 class="text-sm font-medium">{m.schema_change_conflicts()}</h3>
          <ul class="list-disc pl-5 text-sm">
            {#each shown.conflicts as conflict, index (conflict.conflict_id ?? index)}
              <li>{conflict.message}</li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if shown.extensions_required?.length && !shown.warnings?.some((w) => w.code === "EXTENSIONS_REQUIRED")}
        <WarningView
          warning={{ code: "EXTENSIONS_REQUIRED", extensions: shown.extensions_required }}
          {extensionsHref}
        />
      {/if}

      {#if "projection_banner" in shown && shown.projection_banner}
        <p class="text-sm text-muted-foreground">
          {m.schema_change_projection({ count: shown.projection_banner.pending_count })}
        </p>
      {/if}

      {#if shown.next_actions?.length}
        <div class="grid gap-1">
          <h3 class="text-sm font-medium">{m.schema_change_next_actions()}</h3>
          <ul class="list-disc pl-5 text-sm">
            {#each shown.next_actions as action (action.code)}
              <li>{action.label}</li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
  {/if}

  {#if current.status === "previewed" && current.requiredMode}
    <Alert.Root>
      <ClockIcon aria-hidden="true" />
      <Alert.Title>{m.schema_change_registration_required()}</Alert.Title>
      <Alert.Description>{m.schema_change_registration_required_hint()}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if current.status === "previewed" && !offer}
    <p class="text-sm text-muted-foreground" role="status">{m.schema_change_policy_loading()}</p>
  {/if}

  {#if offer && mode}
    {#if offer.reviewRequired}
      <p class="text-sm">{m.schema_change_review_required()}</p>
    {/if}
    {#if offer.policyUnknown}
      <p class="text-sm">{m.schema_change_policy_unknown()}</p>
    {/if}
    {#if offer.applyBlocked}
      <p class="text-sm" data-testid="apply-blocked">
        {m.schema_change_apply_blocked({ reason: offer.applyBlocked.label })}
      </p>
    {/if}
    <fieldset class="grid gap-2">
      <legend class="mb-1 text-sm font-medium">{m.schema_change_mode_legend()}</legend>
      <RadioGroup.Root value={mode} onValueChange={(value) => (picked = value as ApplyMode)}>
        {#each offer.modes as option (option)}
          <div class="flex items-start gap-2">
            <RadioGroup.Item
              value={option}
              id="{id}-{option}"
              aria-describedby="{id}-{option}-hint"
              class="mt-0.5"
            />
            <div class="grid gap-0.5">
              <Label for="{id}-{option}">{MODE_LABEL[option]()}</Label>
              <p id="{id}-{option}-hint" class="text-xs text-muted-foreground">
                {MODE_HINT[option]()}
              </p>
            </div>
          </div>
        {/each}
      </RadioGroup.Root>
    </fieldset>
  {/if}

  {#if current.status === "applied"}
    <Alert.Root role="status">
      <CircleCheckIcon aria-hidden="true" />
      <Alert.Title>{m.schema_change_applied()}</Alert.Title>
      {#if current.answer.message}<Alert.Description>{current.answer.message}</Alert.Description
        >{/if}
    </Alert.Root>
  {:else if current.status === "pending"}
    <Alert.Root role="status">
      <ClockIcon aria-hidden="true" />
      <Alert.Title>
        {m.schema_change_registered({
          label:
            current.answer.migration_label ??
            current.answer.migration_version ??
            current.migrationId,
        })}
      </Alert.Title>
      <Alert.Description>
        {current.answer.status === "applying"
          ? m.schema_change_applying()
          : current.answer.status === "needs-review"
            ? m.schema_change_needs_review()
            : m.schema_change_saved_for_later()}
        {#if migrationHref}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the caller resolves it -->
          <a
            href={migrationHref(current.migrationId)}
            class="font-medium underline underline-offset-4"
          >
            {m.schema_change_open_migration()}
          </a>
        {/if}
      </Alert.Description>
    </Alert.Root>
  {:else if current.status === "blocked"}
    <Alert.Root data-slot="schema-change-refused">
      <TriangleAlertIcon aria-hidden="true" />
      {#if current.blocked.kind === "read_only"}
        <Alert.Title>{m.schema_change_read_only()}</Alert.Title>
        <Alert.Description class="grid gap-1">
          {#if current.blocked.message}<p>{current.blocked.message}</p>{/if}
          {#if current.blocked.hint}<p>{current.blocked.hint}</p>{/if}
          <dl class="grid grid-cols-[auto_1fr] gap-x-3">
            {#if current.blocked.currentRole}
              <dt>{m.schema_change_current_role()}</dt>
              <dd class="font-mono">{current.blocked.currentRole}</dd>
            {/if}
            {#if current.blocked.missingPrivileges.length}
              <dt>{m.schema_change_missing_privileges()}</dt>
              <dd class="font-mono">{current.blocked.missingPrivileges.join(", ")}</dd>
            {/if}
          </dl>
        </Alert.Description>
      {:else if current.blocked.kind === "enum_value_drop"}
        <Alert.Title>{m.schema_change_enum_drop()}</Alert.Title>
        <Alert.Description>{m.schema_change_enum_drop_hint()}</Alert.Description>
      {:else}
        <Alert.Title>{current.blocked.message ?? m.schema_change_refused()}</Alert.Title>
        <Alert.Description class="grid gap-1">
          {#if current.blocked.error}<p>{current.blocked.error}</p>{/if}
          {@const action = schemaChangeMessage(current.blocked.code)}
          {#if action}<p data-slot="schema-change-action">{action}</p>{/if}
          {#if current.blocked.answer.next_actions?.length}
            <ul class="list-disc pl-5">
              {#each current.blocked.answer.next_actions as action (action.code)}
                <li>{action.label}</li>
              {/each}
            </ul>
          {/if}
        </Alert.Description>
      {/if}
    </Alert.Root>
  {:else if current.status === "failed"}
    {#if current.failure.kind === "answer"}
      <Alert.Root data-slot="schema-change-failed">
        <TriangleAlertIcon aria-hidden="true" />
        <Alert.Title>{current.failure.message ?? m.schema_change_failed()}</Alert.Title>
        {@const action = schemaChangeMessage(current.failure.code)}
        {#if current.failure.error || action}
          <Alert.Description class="grid gap-1">
            {#if current.failure.error}<p>{current.failure.error}</p>{/if}
            {#if action}<p data-slot="schema-change-action">{action}</p>{/if}
          </Alert.Description>
        {/if}
      </Alert.Root>
    {:else}
      <!-- A refusal that states its reason shows the server's words (D13): an extension owns the
           object, a request the server rejected, or a grantee or privilege the editor also marks
           on its field. Every other one reads as its kind. -->
      {@const refusal = schemaRefusal(current.failure.error)}
      {#if "message" in refusal}
        <Alert.Root variant="destructive" data-slot="schema-change-refused">
          <TriangleAlertIcon aria-hidden="true" />
          <Alert.Title>{m.schema_change_refused()}</Alert.Title>
          <Alert.Description>{refusal.message}</Alert.Description>
        </Alert.Root>
      {:else}
        <ErrorState
          error={presentError(current.failure.error, {}, { operation: "mutation", fields })}
        />
      {/if}
    {/if}
  {:else if current.status === "stale"}
    <Alert.Root role="status">
      <RefreshCwIcon aria-hidden="true" />
      <Alert.Title>
        {current.reason === "confirmation_expired"
          ? m.confirm_token_expired()
          : m.schema_change_stale()}
      </Alert.Title>
      <Alert.Description>{m.schema_change_stale_hint()}</Alert.Description>
    </Alert.Root>
  {/if}

  <div class="flex flex-wrap justify-end gap-2">
    {#if current.status !== "applied" && current.status !== "pending"}
      <Button
        variant={offer ? "outline" : "default"}
        disabled={!access.allowed ||
          flow.busy ||
          incomplete ||
          current.status === "needs_confirmation" ||
          (current.status === "blocked" && current.blocked.kind === "read_only")}
        onclick={() => flow.preview()}
      >
        {shown || current.status === "stale"
          ? m.schema_change_preview_again()
          : m.schema_change_preview()}
      </Button>
    {/if}
    {#if offer && mode}
      <Button
        disabled={!access.allowed || flow.busy}
        aria-busy={current.status === "submitting"}
        onclick={() => flow.submit(mode)}
      >
        {#if current.status === "submitting"}
          <LoaderCircleIcon class="animate-spin" aria-hidden="true" />
        {/if}
        {MODE_LABEL[mode]()}
      </Button>
    {/if}
  </div>
</section>

<ConfirmTokenDialog
  bind:this={dialog}
  title={m.schema_change_confirm_title()}
  {target}
  consequence={m.schema_change_confirm_consequence()}
  confirmLabel={m.schema_change_confirm_action()}
  sql={shown?.sql ?? []}
  expected={typed}
  inputKey={current.status === "draft" ? "draft" : "previewed"}
  onConfirm={confirm}
  onExpire={() => void flow.expireConfirmation()}
  onDismiss={() => flow.cancelConfirmation()}
/>
