<script lang="ts">
  import { untrack } from "svelte";
  import CheckCircleIcon from "@lucide/svelte/icons/circle-check";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { browserClient, workspace, type GovernancePolicyReadResponse } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { roleName } from "#lib/domain/access/can.ts";
  import {
    APPROVAL_RISK_LEVELS,
    POLICY_GROUPS,
    severityLabel,
  } from "#lib/domain/migrations/policy.ts";
  import { riskEntry } from "#lib/components/badges/risk.ts";
  import { PolicyEditor } from "#lib/features/migrations/governance/policy-form.svelte.ts";
  import { m } from "#paraglide/messages.js";

  // The owner's policy editor (Phase 6 task 50, D20). The draft starts from the effective policy;
  // only changed fields are sent, with `expected_version` and one idempotency key. A version
  // mismatch reloads the policy and keeps the owner's edits on screen to reapply. The form is
  // rendered only for the workspace owner; everyone else reads the view (task 49).

  let {
    workspaceId,
    connectionId,
    read,
    onSaved,
    environmentId,
  }: {
    workspaceId: string;
    connectionId: string;
    read: GovernancePolicyReadResponse;
    /** Refetches the policy after a save; the fresh read reseeds the editor. */
    onSaved: () => Promise<unknown>;
    /** Task 65, D28: the environment this policy is scoped to, if any. */
    environmentId?: string | null;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const id = $props.id();
  const editor = new PolicyEditor(() => read);
  let controller: AbortController | null = null;
  $effect(() => () => controller?.abort());

  // A fresh read reseeds the editor without dropping the owner's edits (D20). The reseed
  // call is untracked: it reads the editor's own draft state and writes it back, which
  // would otherwise re-trigger this effect forever (svelte5-effect-self-reference-loop).
  $effect(() => {
    if (read) untrack(() => editor.reseed(read, editor.hasChanges || editor.stale));
  });

  const problem = $derived(editor.validationProblem ?? editor.problem);
  const flagLabel = (value: boolean | null) =>
    value === null ? m.governance_not_set() : value ? m.governance_yes() : m.governance_no();

  function toggleList(key: string, item: string) {
    const list = editor.draft[key] as string[];
    editor.draft[key] = list.includes(item)
      ? list.filter((entry) => entry !== item)
      : [...list, item];
    editor.touch(key);
  }

  async function save() {
    controller?.abort();
    controller = new AbortController();
    const result = await editor.save(
      browserClient(scope),
      connectionId,
      controller.signal,
      environmentId
    );
    if (result.refetch) await onSaved();
  }
</script>

<section aria-labelledby="policy-edit" data-testid="policy-form" class="grid gap-4">
  <h3 id="policy-edit" class="text-base font-semibold">{m.governance_edit_title()}</h3>
  <p class="text-sm text-text-secondary">{m.governance_edit_hint()}</p>

  {#if editor.stale}
    <Alert.Root data-testid="policy-stale">
      <TriangleAlertIcon aria-hidden="true" />
      <Alert.Title>{m.governance_stale()}</Alert.Title>
      <Alert.Description>{m.governance_stale_hint()}</Alert.Description>
    </Alert.Root>
  {/if}
  {#if editor.saved}
    <p class="flex items-center gap-1.5 text-sm" data-testid="policy-saved" role="status">
      <CheckCircleIcon class="size-4 shrink-0 text-success" aria-hidden="true" />
      {m.governance_saved()}
    </p>
  {/if}
  {#if problem}
    <p class="text-sm text-destructive" data-testid="policy-problem" role="alert">{problem}</p>
  {/if}

  {#each POLICY_GROUPS as group (group.id)}
    <fieldset class="grid gap-3 rounded-md border border-border p-3">
      <legend class="px-1 text-sm font-medium">{group.label()}</legend>
      {#each group.fields as field (field.key)}
        {@const key = String(field.key)}
        <div class="grid gap-1.5" data-testid={`policy-edit-${key}`}>
          {#if field.kind === "number" || field.kind === "text-list" || field.kind === "role-min" || field.kind === "severity"}
            <Label for={`${id}-${key}`}>{field.label()}</Label>
          {:else}
            <span class="text-sm font-medium">{field.label()}</span>
          {/if}
          {#if field.kind === "risk-list"}
            <div class="flex flex-wrap gap-4">
              {#each APPROVAL_RISK_LEVELS as level (level)}
                <div class="flex items-center gap-2">
                  <Checkbox
                    id={`${id}-${key}-${level}`}
                    checked={(editor.draft[key] as string[]).includes(level)}
                    onCheckedChange={() => toggleList(key, level)}
                  />
                  <Label for={`${id}-${key}-${level}`} class="font-normal"
                    >{riskEntry(level).entry.label()}</Label
                  >
                </div>
              {/each}
            </div>
          {:else if field.kind === "role-list"}
            <div class="flex flex-wrap gap-4">
              {#each ["owner", "admin", "editor", "viewer"] as role (role)}
                <div class="flex items-center gap-2">
                  <Checkbox
                    id={`${id}-${key}-${role}`}
                    checked={(editor.draft[key] as string[]).includes(role)}
                    onCheckedChange={() => toggleList(key, role)}
                  />
                  <Label for={`${id}-${key}-${role}`} class="font-normal"
                    >{roleName(role as never)}</Label
                  >
                </div>
              {/each}
            </div>
          {:else if field.kind === "bool"}
            <div class="flex items-center gap-2">
              <Checkbox
                id={`${id}-${key}`}
                checked={editor.draft[key] as boolean}
                onCheckedChange={(on) => {
                  editor.draft[key] = on;
                  editor.touch(key);
                }}
              />
              <Label for={`${id}-${key}`} class="font-normal">{field.label()}</Label>
            </div>
          {:else if field.kind === "number"}
            <Input
              id={`${id}-${key}`}
              class="sm:max-w-xs"
              type="number"
              min={field.min}
              max={field.max}
              value={editor.draft[key] as string}
              oninput={(event) => {
                editor.draft[key] = event.currentTarget.value;
                editor.touch(key);
              }}
              aria-describedby={`${id}-${key}-hint`}
            />
            <p id={`${id}-${key}-hint`} class="text-xs text-text-secondary">
              {m.governance_number_hint({ min: field.min ?? 1, max: field.max ?? 0 })}
            </p>
          {:else if field.kind === "min-approvals"}
            <p class="text-xs text-text-secondary">{m.governance_min_approvals_hint()}</p>
            <div class="grid gap-2 sm:grid-cols-2">
              {#each APPROVAL_RISK_LEVELS as level (level)}
                <div class="grid gap-1">
                  <Label for={`${id}-${key}-${level}`}>{riskEntry(level).entry.label()}</Label>
                  <Input
                    id={`${id}-${key}-${level}`}
                    type="number"
                    min={0}
                    max={99}
                    value={(editor.draft[key] as Record<string, string>)[level]}
                    oninput={(event) => {
                      (editor.draft[key] as Record<string, string>)[level] =
                        event.currentTarget.value;
                      editor.touch(key);
                    }}
                  />
                </div>
              {/each}
            </div>
          {:else if field.kind === "redaction"}
            {@const redaction = editor.draft[key] as {
              redact_literals: boolean | null;
              redact_all_sql: boolean | null;
              replacement: string;
              max_length: string;
              sensitive_keywords: string;
            }}
            <div class="grid gap-2 sm:grid-cols-2">
              <div class="grid gap-1">
                <Label for={`${id}-${key}-literals`}>{m.governance_field_redact_literals()}</Label>
                <Select.Root
                  type="single"
                  value={redaction.redact_literals === null
                    ? "__unset__"
                    : String(redaction.redact_literals)}
                  onValueChange={(value) => {
                    redaction.redact_literals = value === "__unset__" ? null : value === "true";
                    editor.touch(key);
                  }}
                >
                  <Select.Trigger id={`${id}-${key}-literals`} class="w-full">
                    {flagLabel(redaction.redact_literals)}
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="__unset__" label={m.governance_not_set()} />
                    <Select.Item value="true" label={m.governance_yes()} />
                    <Select.Item value="false" label={m.governance_no()} />
                  </Select.Content>
                </Select.Root>
              </div>
              <div class="grid gap-1">
                <Label for={`${id}-${key}-all`}>{m.governance_field_redact_all()}</Label>
                <Select.Root
                  type="single"
                  value={redaction.redact_all_sql === null
                    ? "__unset__"
                    : String(redaction.redact_all_sql)}
                  onValueChange={(value) => {
                    redaction.redact_all_sql = value === "__unset__" ? null : value === "true";
                    editor.touch(key);
                  }}
                >
                  <Select.Trigger id={`${id}-${key}-all`} class="w-full">
                    {flagLabel(redaction.redact_all_sql)}
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="__unset__" label={m.governance_not_set()} />
                    <Select.Item value="true" label={m.governance_yes()} />
                    <Select.Item value="false" label={m.governance_no()} />
                  </Select.Content>
                </Select.Root>
              </div>
              <div class="grid gap-1">
                <Label for={`${id}-${key}-replacement`}
                  >{m.governance_field_redaction_replacement()}</Label
                >
                <Input
                  id={`${id}-${key}-replacement`}
                  value={redaction.replacement}
                  maxlength={201}
                  oninput={(event) => {
                    redaction.replacement = event.currentTarget.value;
                    editor.touch(key);
                  }}
                />
              </div>
              <div class="grid gap-1">
                <Label for={`${id}-${key}-length`}
                  >{m.governance_field_redaction_max_length()}</Label
                >
                <Input
                  id={`${id}-${key}-length`}
                  type="number"
                  min={16}
                  max={2000}
                  value={redaction.max_length}
                  oninput={(event) => {
                    redaction.max_length = event.currentTarget.value;
                    editor.touch(key);
                  }}
                />
              </div>
            </div>
            <div class="grid gap-1">
              <Label for={`${id}-${key}-keywords`}>{m.governance_field_redaction_keywords()}</Label>
              <Input
                id={`${id}-${key}-keywords`}
                value={redaction.sensitive_keywords}
                oninput={(event) => {
                  redaction.sensitive_keywords = event.currentTarget.value;
                  editor.touch(key);
                }}
                aria-describedby={`${id}-${key}-keywords-hint`}
              />
              <p id={`${id}-${key}-keywords-hint`} class="text-xs text-text-secondary">
                {m.governance_channels_hint()}
              </p>
            </div>
          {:else if field.kind === "text-list"}
            <Input
              id={`${id}-${key}`}
              value={editor.draft[key] as string}
              oninput={(event) => {
                editor.draft[key] = event.currentTarget.value;
                editor.touch(key);
              }}
              aria-describedby={`${id}-${key}-hint`}
            />
            <p id={`${id}-${key}-hint`} class="text-xs text-text-secondary">
              {m.governance_channels_hint()}
            </p>
          {:else if field.kind === "role-min"}
            {@const currentRole = editor.draft[key] as string}
            <Select.Root
              type="single"
              value={currentRole || "__unset__"}
              onValueChange={(value) => {
                editor.draft[key] = value === "__unset__" ? "" : value;
                editor.touch(key);
              }}
            >
              <Select.Trigger id={`${id}-${key}`} class="w-full">
                {currentRole ? roleName(currentRole as never) : m.governance_not_set()}
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="__unset__" label={m.governance_not_set()} />
                {#each ["editor", "admin", "owner"] as role (role)}
                  <Select.Item value={role} label={roleName(role as never)} />
                {/each}
              </Select.Content>
            </Select.Root>
          {:else if field.kind === "severity"}
            {@const currentSeverity = editor.draft[key] as string}
            <Select.Root
              type="single"
              value={currentSeverity || "__unset__"}
              onValueChange={(value) => {
                editor.draft[key] = value === "__unset__" ? "" : value;
                editor.touch(key);
              }}
            >
              <Select.Trigger id={`${id}-${key}`} class="w-full">
                {currentSeverity ? severityLabel(currentSeverity) : m.governance_not_set()}
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="__unset__" label={m.governance_not_set()} />
                {#each ["safe", "lossy", "destructive"] as severity (severity)}
                  <Select.Item value={severity} label={severityLabel(severity)} />
                {/each}
              </Select.Content>
            </Select.Root>
          {/if}
        </div>
      {/each}
    </fieldset>
  {/each}

  <div>
    <Button
      disabled={!editor.hasChanges || editor.sending || editor.validationProblem !== null}
      onclick={save}
      data-testid="policy-save"
    >
      {editor.sending ? m.governance_saving() : m.governance_save()}
    </Button>
    {#if !editor.hasChanges}
      <p class="mt-1 text-xs text-text-secondary">{m.governance_nothing_changed()}</p>
    {/if}
  </div>
</section>
