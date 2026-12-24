<script lang="ts">
  import CheckCircleIcon from "@lucide/svelte/icons/circle-check";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { browserClient, workspace, type ApplyWindowResponse } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { riskEntry } from "#lib/components/badges/risk.ts";
  import { RISK_LEVELS } from "#lib/domain/migrations/vocab.ts";
  import { weekdayNames } from "#lib/domain/migrations/windows.ts";
  import { SvelteSet } from "svelte/reactivity";
  import { WindowEditor } from "#lib/features/migrations/governance/window-editor.svelte.ts";
  import { m } from "#paraglide/messages.js";

  // The apply-window editor (Phase 6 task 52, D21): name, days, start and end, the time zone
  // from the IANA list, risk levels, active, and — when creating — the scope. A workspace scope
  // asks for confirmation first, because it applies to every connection. Equal times are refused
  // before anything is sent; a malformed-policy refusal is worded, never shown as a code.

  let {
    workspaceId,
    connectionId,
    window,
    onSaved,
    onCancel,
  }: {
    workspaceId: string;
    connectionId: string;
    window: ApplyWindowResponse | null;
    /** Refetches the windows after a save or a delete. */
    onSaved: () => Promise<unknown>;
    onCancel: () => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const id = $props.id();
  // The editor is seeded from the window being edited; the component remounts for each edit,
  // so a derived editor is created once per window.
  const editor = $derived(new WindowEditor(window));
  $effect(() => () => editor.abort());
  const days = weekdayNames();

  let confirming = $state(false);
  let confirmDelete = $state(false);

  const problem = $derived(editor.validationProblem ?? editor.problem);

  function toggle<T>(set: SvelteSet<T>, value: T) {
    if (set.has(value)) set.delete(value);
    else set.add(value);
  }

  async function save() {
    if (!editor.canSave) return;
    if (!editor.editing && editor.scope === "workspace") {
      confirming = true;
      return;
    }
    await send();
  }

  async function send() {
    const ok = await editor.save(browserClient(scope), connectionId);
    if (ok) await onSaved();
  }

  async function remove() {
    const ok = await editor.remove(browserClient(scope), connectionId);
    if (ok) {
      await onSaved();
      onCancel();
    }
  }
</script>

<section
  aria-labelledby="window-edit-title"
  data-testid="window-editor"
  class="grid gap-4 rounded-xl border bg-surface p-4"
>
  <h3 id="window-edit-title" class="text-base font-semibold">
    {editor.editing ? m.governance_window_edit_title() : m.governance_window_new_title()}
  </h3>

  {#if editor.saved}
    <p class="flex items-center gap-1.5 text-sm" data-testid="window-saved" role="status">
      <CheckCircleIcon class="size-4 shrink-0 text-success" aria-hidden="true" />
      {m.governance_window_saved()}
    </p>
  {/if}
  {#if editor.deleted}
    <p class="flex items-center gap-1.5 text-sm" data-testid="window-deleted" role="status">
      <CheckCircleIcon class="size-4 shrink-0 text-success" aria-hidden="true" />
      {m.governance_window_deleted()}
    </p>
  {/if}
  {#if problem}
    <Alert.Root data-testid="window-problem">
      <TriangleAlertIcon aria-hidden="true" />
      <Alert.Title>{problem}</Alert.Title>
    </Alert.Root>
  {/if}

  <div class="grid gap-1.5">
    <Label for={`${id}-name`}>{m.governance_window_name()}</Label>
    <Input id={`${id}-name`} bind:value={editor.name} maxlength={120} data-testid="window-name" />
  </div>

  <fieldset class="grid gap-2">
    <legend class="text-sm font-medium">{m.governance_window_days()}</legend>
    <div class="flex flex-wrap gap-3">
      {#each days as day, index (index)}
        <label class="flex items-center gap-1.5 text-sm">
          <Checkbox
            checked={editor.days.has(index)}
            onCheckedChange={() => toggle(editor.days, index)}
            aria-label={day}
            data-testid={`window-day-${index}`}
          />
          {day}
        </label>
      {/each}
    </div>
  </fieldset>

  <div class="flex flex-wrap gap-4">
    <div class="grid gap-1.5">
      <Label for={`${id}-start`}>{m.governance_window_start()}</Label>
      <Input id={`${id}-start`} type="time" bind:value={editor.start} data-testid="window-start" />
    </div>
    <div class="grid gap-1.5">
      <Label for={`${id}-end`}>{m.governance_window_end()}</Label>
      <Input id={`${id}-end`} type="time" bind:value={editor.end} data-testid="window-end" />
    </div>
    <div class="grid gap-1.5">
      <Label for={`${id}-timezone`}>{m.governance_window_timezone()}</Label>
      <Select.Root
        type="single"
        bind:value={() => editor.timezone, (next) => (editor.timezone = next)}
      >
        <Select.Trigger id={`${id}-timezone`} class="w-full" data-testid="window-timezone">
          {editor.timezone}
        </Select.Trigger>
        <Select.Content>
          {#each editor.timezones as zone (zone)}
            <Select.Item value={zone} label={zone} />
          {/each}
        </Select.Content>
      </Select.Root>
    </div>
  </div>

  <fieldset class="grid gap-2">
    <legend class="text-sm font-medium">{m.governance_window_risks()}</legend>
    <div class="flex flex-wrap gap-3">
      {#each RISK_LEVELS as level (level)}
        <label class="flex items-center gap-1.5 text-sm">
          <Checkbox
            checked={editor.risks.has(level)}
            onCheckedChange={() => toggle(editor.risks, level)}
            data-testid={`window-risk-${level}`}
          />
          {riskEntry(level).entry.label()}
        </label>
      {/each}
    </div>
    <p class="text-xs text-text-secondary">{m.governance_windows_all_risks()}</p>
  </fieldset>

  <label class="flex items-center gap-1.5 text-sm">
    <Checkbox
      checked={editor.isActive}
      onCheckedChange={(next) => (editor.isActive = next === true)}
      data-testid="window-active"
    />
    {m.governance_window_active_label()}
  </label>

  {#if !editor.editing}
    <fieldset class="grid gap-2">
      <legend class="text-sm font-medium">{m.governance_window_scope()}</legend>
      <label class="flex items-center gap-1.5 text-sm">
        <input
          type="radio"
          name={`${id}-scope`}
          value="connection"
          bind:group={editor.scope}
          data-testid="window-scope-connection"
        />
        {m.governance_window_scope_connection()}
      </label>
      <label class="flex items-center gap-1.5 text-sm">
        <input
          type="radio"
          name={`${id}-scope`}
          value="workspace"
          bind:group={editor.scope}
          data-testid="window-scope-workspace"
        />
        {m.governance_window_scope_workspace()}
      </label>
    </fieldset>
  {/if}

  <div class="flex flex-wrap gap-2">
    <Button disabled={!editor.canSave} onclick={() => void save()} data-testid="window-save">
      {editor.editing ? m.governance_window_save() : m.governance_window_create()}
    </Button>
    <Button variant="outline" onclick={onCancel} data-testid="window-cancel">
      {m.governance_window_cancel()}
    </Button>
    {#if editor.editing}
      <Button
        variant="destructive"
        onclick={() => (confirmDelete = true)}
        data-testid="window-delete"
      >
        {m.governance_window_delete()}
      </Button>
    {/if}
  </div>
</section>

<ConfirmDialog
  bind:open={confirming}
  title={m.governance_window_scope_workspace()}
  target={editor.name.trim()}
  consequence={m.governance_window_scope_workspace_confirm()}
  confirmLabel={m.governance_window_create()}
  destructive={false}
  onConfirm={() => void send()}
/>

<ConfirmDialog
  bind:open={confirmDelete}
  title={m.governance_window_delete_title()}
  target={editor.editing?.name ?? ""}
  consequence={m.governance_window_delete_consequence()}
  confirmLabel={m.governance_window_delete_title()}
  onConfirm={() => void remove()}
/>
