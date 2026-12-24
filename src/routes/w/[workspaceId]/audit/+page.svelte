<script lang="ts">
  import {
    getLocalTimeZone,
    parseAbsoluteToLocal,
    toCalendarDate,
    type CalendarDate,
  } from "@internationalized/date";
  import { createInfiniteQuery, createQuery } from "@tanstack/svelte-query";
  import { untrack } from "svelte";
  import { afterNavigate, goto } from "$app/navigation";
  import type { AuditEntry, AuditPage, WorkspaceMemberItem } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import Combobox from "#lib/components/combobox/Combobox.svelte";
  import DatePicker from "#lib/components/date-picker/DatePicker.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { formatAbsolute, formatRelative } from "#lib/domain/format/time.ts";
  import ActorName from "#lib/features/workspace/audit/ActorName.svelte";
  import {
    AUDIT_ACTIONS,
    actorOf,
    isSupportEntry,
    renderEntry,
  } from "#lib/features/workspace/audit/entries.ts";
  import {
    AUDIT_MAX_ROWS,
    RESOURCE_TYPES,
    auditCapped,
    searchOf,
  } from "#lib/features/workspace/audit/filters.ts";
  import { auditQuery } from "#lib/features/workspace/audit/queries.ts";
  import { membersQuery } from "#lib/features/workspace/members/queries.ts";
  import { workspaceMessages } from "#lib/features/workspace/messages.ts";
  import { seedOf, type Settled } from "#lib/features/workspace/settled.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale, localizeHref } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // The audit log (task 47, D2). The filters are exact and live in the URL; "Load more" asks for
  // the next page while the last one came back full (the route has no total). "Support entries"
  // is a view over the rows already loaded, and says so. Rows expand to their raw documents.

  let { data }: PageProps = $props();

  const members = createQuery(() =>
    membersQuery(
      data.workspaceId,
      seedOf(data.members as Settled<WorkspaceMemberItem[]>, data.loadedAt)
    )
  );
  const log = createInfiniteQuery(() =>
    auditQuery(
      data.workspaceId,
      data.filters,
      seedOf(data.first as Settled<AuditPage>, data.loadedAt)
    )
  );

  // The form's draft, starting from the URL's filters; applying writes it back to the URL,
  // which the load reads. Every navigation (back, forward, a link) reseeds it from the URL, so
  // the form never shows a filter the list is not using (C3).
  const initial = untrack(() => data.filters);
  let action = $state(initial.action ?? "");
  let resource = $state(initial.resource_type ?? "");
  let actor = $state(initial.actor_id ?? "");
  let since = $state<CalendarDate | undefined>(dayOf(initial.since));

  afterNavigate(() => {
    const filters = data.filters;
    action = filters.action ?? "";
    resource = filters.resource_type ?? "";
    actor = filters.actor_id ?? "";
    since = dayOf(filters.since);
  });

  /** The local day of an ISO timestamp from the URL; a malformed one is no filter. */
  function dayOf(iso: string | null | undefined): CalendarDate | undefined {
    if (!iso) return undefined;
    try {
      return toCalendarDate(parseAbsoluteToLocal(iso));
    } catch {
      return undefined;
    }
  }
  let supportOnly = $state(false);
  let expanded = $state<string | null>(null);

  const actionItems = $derived(AUDIT_ACTIONS.map((a) => ({ value: a, label: a })));
  const resourceItems = RESOURCE_TYPES.map((r) => ({ value: r, label: r }));
  const actorItems = $derived(
    (members.data ?? []).map((member) => ({
      value: member.user_id,
      label: member.name ?? member.email ?? member.user_id,
    }))
  );

  const rows = $derived(log.data?.pages.flatMap((page) => page.entries) ?? []);
  const shown = $derived(supportOnly ? rows.filter(isSupportEntry) : rows);
  const now = Date.now();
  const id = $props.id();

  function apply(event: SubmitEvent) {
    event.preventDefault();
    const search = searchOf({
      action: action || null,
      resource_type: resource || null,
      actor_id: actor || null,
      since: since ? since.toDate(getLocalTimeZone()).toISOString() : null,
    });
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- localised
    void goto(localizeHref(`/w/${encodeURIComponent(data.workspaceId)}/audit${search}`), {
      reset: false,
    });
  }

  function clear() {
    action = "";
    resource = "";
    actor = "";
    since = undefined;
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- localised
    void goto(localizeHref(`/w/${encodeURIComponent(data.workspaceId)}/audit`), {
      reset: false,
    });
  }

  const pretty = (value: unknown) => JSON.stringify(value, null, 2);
  const isLegacy = (entry: AuditEntry) => entry.action === "legacy_unclassified";
</script>

<PageHeader title={m.auditpage_title()} lead={m.auditpage_lead()} />

<form
  class="mb-6 grid grid-cols-1 gap-4 rounded-xl border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4"
  aria-label={m.auditpage_filters()}
  onsubmit={apply}
>
  <div class="flex flex-col gap-2">
    <Label for="{id}-action">{m.auditpage_action()}</Label>
    <Combobox
      id="{id}-action"
      items={actionItems}
      bind:value={action}
      placeholder={m.auditpage_action_any()}
      label={m.auditpage_action()}
    />
  </div>
  <div class="flex flex-col gap-2">
    <Label for="{id}-resource">{m.auditpage_resource()}</Label>
    <Combobox
      id="{id}-resource"
      items={resourceItems}
      bind:value={resource}
      placeholder={m.auditpage_resource_any()}
      label={m.auditpage_resource()}
    />
  </div>
  <div class="flex flex-col gap-2">
    <Label for="{id}-actor">{m.auditpage_actor()}</Label>
    <Combobox
      id="{id}-actor"
      items={actorItems}
      bind:value={actor}
      placeholder={m.auditpage_actor_any()}
      label={m.auditpage_actor()}
    />
  </div>
  <div class="flex flex-col gap-2">
    <DatePicker id="{id}-since" label={m.auditpage_since()} bind:value={since} />
  </div>
  <div class="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
    <Button type="submit">{m.auditpage_apply()}</Button>
    <Button type="button" variant="ghost" onclick={clear}>{m.auditpage_clear()}</Button>
    <div class="ml-auto flex items-center gap-2">
      <Switch id="{id}-support" bind:checked={supportOnly} />
      <Label for="{id}-support">{m.auditpage_support_only()}</Label>
    </div>
  </div>
</form>

{#if supportOnly}
  <p class="mb-3 text-sm text-text-secondary" role="status" data-testid="support-note">
    {m.auditpage_support_note({ count: rows.length })}
  </p>
{/if}

<AsyncView
  query={log}
  messages={workspaceMessages}
  isEmpty={() => shown.length === 0}
  emptyTitle={m.auditpage_empty()}
  emptyDescription={m.auditpage_empty_lead()}
>
  {#snippet success()}
    <ul
      class="flex flex-col divide-y rounded-xl border bg-surface"
      aria-label={m.auditpage_list_label()}
    >
      {#each shown as entry (entry.id)}
        {@const rendered = renderEntry(entry, { workspaceId: data.workspaceId })}
        {@const open = expanded === entry.id}
        <li class="flex flex-col gap-2 px-4 py-3" data-testid="audit-row">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-sm font-medium">
                <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
                {#if rendered.href}<a
                    class="underline-offset-4 hover:underline"
                    href={rendered.href}>{rendered.summary}</a
                  >{:else}{rendered.summary}{/if}
              </p>
              <p class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-text-secondary">
                <ActorName actor={actorOf(entry, members.data ?? [])} />
                <Tooltip.Hint text={formatAbsolute(entry.created_at, undefined, getLocale())}>
                  <time datetime={entry.created_at}>
                    {formatRelative(entry.created_at, now, getLocale()) ?? entry.created_at}
                  </time>
                </Tooltip.Hint>
                <code class="font-mono">{entry.action}</code>
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={open}
              aria-controls="{id}-{entry.id}"
              onclick={() => (expanded = open ? null : entry.id)}
            >
              {open ? m.auditpage_hide() : m.auditpage_details()}
            </Button>
          </div>
          {#if open}
            <div id="{id}-{entry.id}" class="grid gap-3 md:grid-cols-2">
              {#if isLegacy(entry)}
                <p class="text-xs text-text-secondary md:col-span-2">{m.auditpage_legacy_note()}</p>
              {/if}
              <div class="min-w-0">
                <p class="mb-1 text-xs font-medium">{m.auditpage_diff()}</p>
                <CodeView code={pretty(entry.diff)} label={m.auditpage_diff()} />
              </div>
              <div class="min-w-0">
                <p class="mb-1 text-xs font-medium">{m.auditpage_meta()}</p>
                <CodeView code={pretty(entry.meta)} label={m.auditpage_meta()} />
              </div>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/snippet}
</AsyncView>

<div class="mt-4 flex items-center gap-3">
  {#if log.hasNextPage}
    <Button
      variant="outline"
      disabled={log.isFetchingNextPage}
      aria-busy={log.isFetchingNextPage}
      onclick={() => void log.fetchNextPage()}
    >
      {log.isFetchingNextPage ? m.auditpage_loading_more() : m.auditpage_more()}
    </Button>
  {:else if log.status === "success" && log.data && auditCapped(log.data.pages)}
    <p class="text-sm text-text-secondary" data-testid="audit-capped">
      {m.auditpage_capped({ count: AUDIT_MAX_ROWS })}
    </p>
  {:else if log.status === "success" && rows.length > 0}
    <p class="text-sm text-text-secondary" data-testid="audit-end">{m.auditpage_end()}</p>
  {/if}
  {#if log.isFetchNextPageError}
    <p role="alert" class="text-sm text-destructive">{m.auditpage_more_failed()}</p>
  {/if}
</div>
