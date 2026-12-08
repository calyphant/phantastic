<script lang="ts">
  import PlusIcon from "@lucide/svelte/icons/plus";
  import XIcon from "@lucide/svelte/icons/x";
  import type { MigrationResponse } from "#lib/api/index.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import {
    MAX_GROUPS,
    MIN_GROUPS,
    splitGroups,
    type SplitDraft,
  } from "#lib/domain/migrations/resolve.ts";
  import { m } from "#paraglide/messages.js";

  // Split a migration into groups of its statements (Phase 6 task 36, D17). The statements are
  // the server's parse of the SQL, shown in order; the person names 2 to 100 groups and puts each
  // statement in one. Only indexes are sent, so the console never cuts SQL itself.

  let {
    statements,
    draft = $bindable(),
    idPrefix,
  }: {
    statements: NonNullable<MigrationResponse["statements"]>;
    draft: SplitDraft;
    idPrefix: string;
  } = $props();

  const checked = $derived(splitGroups(statements, draft));
  const PROBLEM = {
    group_count: () => m.migrations_split_group_count({ min: MIN_GROUPS, max: MAX_GROUPS }),
    label: m.migrations_split_label_problem,
    empty_group: m.migrations_split_empty_group,
    unassigned: m.migrations_split_unassigned,
  } as const;

  const groupName = (i: number) =>
    draft.labels[i]?.trim() || m.migrations_split_group({ n: i + 1 });

  function addGroup() {
    if (draft.labels.length >= MAX_GROUPS) return;
    draft = { ...draft, labels: [...draft.labels, ""] };
  }

  function removeGroup(i: number) {
    if (draft.labels.length <= MIN_GROUPS) return;
    // Statements of the removed group move to the first remaining one; later groups shift down.
    const assignment: Record<number, number> = {};
    for (const [index, group] of Object.entries(draft.assignment)) {
      assignment[Number(index)] = group === i ? 0 : group > i ? group - 1 : group;
    }
    draft = { labels: draft.labels.filter((_, j) => j !== i), assignment };
  }
</script>

<div class="grid gap-4" data-testid="split-editor">
  <fieldset class="grid gap-2">
    <legend class="mb-1 text-sm font-medium">{m.migrations_split_groups()}</legend>
    {#each draft.labels as _, i (i)}
      <div class="flex items-center gap-2">
        <Label for={`${idPrefix}-group-${i}`} class="w-20 shrink-0 text-text-secondary"
          >{m.migrations_split_group({ n: i + 1 })}</Label
        >
        <Input
          id={`${idPrefix}-group-${i}`}
          maxlength={255}
          bind:value={draft.labels[i]}
          placeholder={m.migrations_split_label_placeholder()}
          data-testid={`split-label-${i}`}
        />
        <Button
          variant="ghost"
          size="icon"
          disabled={draft.labels.length <= MIN_GROUPS}
          aria-label={m.migrations_split_remove({ n: i + 1 })}
          onclick={() => removeGroup(i)}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
    {/each}
    <Button
      variant="outline"
      size="sm"
      class="w-fit"
      disabled={draft.labels.length >= MAX_GROUPS}
      onclick={addGroup}
      data-testid="split-add-group"
    >
      <PlusIcon aria-hidden="true" />
      {m.migrations_split_add_group()}
    </Button>
  </fieldset>

  <ol class="grid gap-3">
    {#each statements as statement (statement.index)}
      {@const group = draft.assignment[statement.index] ?? 0}
      <li class="grid gap-2" data-testid={`split-statement-${statement.index}`}>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-medium"
            >{m.migrations_split_statement({ n: statement.index + 1 })}</span
          >
          <Select.Root
            type="single"
            value={String(group)}
            onValueChange={(next) => {
              if (next === undefined) return;
              draft = {
                ...draft,
                assignment: { ...draft.assignment, [statement.index]: Number(next) },
              };
            }}
          >
            <Select.Trigger
              class="w-48"
              aria-label={m.migrations_split_goes_to({ n: statement.index + 1 })}
              data-testid={`split-assign-${statement.index}`}>{groupName(group)}</Select.Trigger
            >
            <Select.Content>
              {#each draft.labels as _, i (i)}
                <Select.Item value={String(i)} label={groupName(i)} />
              {/each}
            </Select.Content>
          </Select.Root>
        </div>
        <CodeView
          code={statement.sql}
          label={m.migrations_split_statement({ n: statement.index + 1 })}
        />
      </li>
    {/each}
  </ol>

  {#if !checked.ok}
    <p class="text-sm text-text-secondary" role="status" data-testid="split-problem">
      {PROBLEM[checked.problem]()}
    </p>
  {/if}
</div>
