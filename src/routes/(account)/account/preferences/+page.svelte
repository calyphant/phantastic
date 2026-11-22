<script lang="ts">
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import {
    ACCOUNT,
    browserClient,
    updatePreferences,
    type PreferencesResponse,
  } from "#lib/api/index.ts";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { can } from "#lib/domain/access/can.ts";
  import { accountKeys } from "#lib/features/account/keys.ts";
  import { accountMessages } from "#lib/features/account/messages.ts";
  import {
    draftOf,
    NOTIFICATION_KEYS,
    preferencesPatch,
    schemaProblem,
    type NotificationKey,
  } from "#lib/features/account/preferences.ts";
  import { preferencesQuery } from "#lib/features/account/queries.ts";
  import { applyTheme, type Theme } from "#lib/features/account/theme.svelte.ts";
  import FormNotice from "#lib/features/auth/FormNotice.svelte";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // How the console behaves for this person (account.md, "Preferences"). Save sends only what
  // changed, and stays disabled until something did, so an empty patch is never sent.

  let { data }: PageProps = $props();

  const queryClient = useQueryClient();
  const prefs = createQuery(() =>
    preferencesQuery({ data: data.preferences, loadedAt: data.loadedAt })
  );
  const saved = $derived(prefs.data ?? data.preferences);
  // svelte-ignore state_referenced_locally
  let draft = $state(draftOf(data.preferences));
  const patch = $derived(preferencesPatch(saved, draft));
  const dirty = $derived(Object.keys(patch).length > 0);
  const access = $derived(
    can("account.preferences", { role: null, impersonating: !!data.impersonation })
  );

  let schemaError = $state<string | null>(null);
  let notice = $state<{ tone: "success" | "error"; text: string } | null>(null);
  const id = $props.id();

  const save = createIntentMutation(
    (updates: ReturnType<typeof preferencesPatch>) =>
      updatePreferences(browserClient(ACCOUNT), updates),
    {
      idempotent: false,
      onSuccess: (next: PreferencesResponse) => {
        queryClient.setQueryData(accountKeys.preferences(), next);
        draft = draftOf(next);
        applyTheme(next.theme);
      },
    }
  );

  const THEMES: { value: Theme; label: () => string }[] = [
    { value: "system", label: m.shell_theme_system },
    { value: "light", label: m.shell_theme_light },
    { value: "dark", label: m.shell_theme_dark },
  ];

  const NOTIFICATION_LABELS = {
    email: m.prefs_n_email,
    in_app: m.prefs_n_in_app,
    security_alerts: m.prefs_n_security,
    team_activity: m.prefs_n_team,
    schema_migrations: m.prefs_n_migrations,
    backup_alerts: m.prefs_n_backups,
    billing_alerts: m.prefs_n_billing,
    platform_updates: m.prefs_n_platform,
  } satisfies Record<NotificationKey, () => string>;

  function schemaMessage(value: string): string | null {
    switch (schemaProblem(value)) {
      case "empty":
        return m.prefs_schema_empty();
      case "too_long":
        return m.prefs_schema_long();
      case "characters":
        return m.prefs_schema_chars();
      default:
        return null;
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    schemaError = schemaMessage(draft.default_schema);
    if (schemaError || !dirty || save.pending) return;
    notice = null;
    try {
      await save.submit(patch);
      notice = { tone: "success", text: m.account_saved() };
    } catch (error) {
      notice = {
        tone: "error",
        text: errorText(presentError(error, accountMessages, { operation: "mutation" })),
      };
    }
  }
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-6">
  <PageHeader title={m.prefs_title()} lead={m.prefs_lead()} />
  {#if !access.allowed}<FormNotice tone="error">{access.blocker.label}</FormNotice>{/if}

  <form class="flex flex-col gap-6" onsubmit={submit} novalidate data-testid="preferences-form">
    <fieldset disabled={!access.allowed} class="contents">
      <Section title={m.prefs_appearance()}>
        <div class="flex flex-col gap-2">
          <span id="{id}-theme" class="text-sm font-medium">{m.prefs_theme()}</span>
          <RadioGroup.Root
            bind:value={draft.theme}
            aria-labelledby="{id}-theme"
            class="flex flex-wrap gap-4"
            disabled={!access.allowed}
          >
            {#each THEMES as theme (theme.value)}
              <div class="flex items-center gap-2">
                <RadioGroup.Item value={theme.value} id="{id}-theme-{theme.value}" />
                <Label for="{id}-theme-{theme.value}">{theme.label()}</Label>
              </div>
            {/each}
          </RadioGroup.Root>
        </div>
      </Section>

      <Section title={m.prefs_editor()}>
        <div class="flex flex-col gap-5">
          <div class="flex flex-col gap-1.5">
            <Label for="{id}-schema">{m.prefs_schema()}</Label>
            <Input
              id="{id}-schema"
              bind:value={draft.default_schema}
              maxlength={63}
              class="max-w-xs font-mono"
              autocomplete="off"
              spellcheck={false}
              aria-invalid={schemaError ? true : undefined}
              aria-describedby="{id}-schema-hint"
            />
            <p
              id="{id}-schema-hint"
              class={["text-xs", schemaError ? "text-destructive" : "text-text-secondary"]}
            >
              {schemaError ?? m.prefs_schema_hint()}
            </p>
          </div>
          <div class="flex items-center justify-between gap-4">
            <Label for="{id}-autosave" class="flex flex-col items-start gap-0.5">
              <span>{m.prefs_autosave()}</span>
              <span class="text-xs font-normal text-text-secondary">{m.prefs_autosave_hint()}</span>
            </Label>
            <Switch
              id="{id}-autosave"
              bind:checked={draft.auto_save_queries}
              disabled={!access.allowed}
            />
          </div>
          <div class="flex items-center justify-between gap-4">
            <Label for="{id}-rows" class="flex flex-col items-start gap-0.5">
              <span>{m.prefs_row_counts()}</span>
              <span class="text-xs font-normal text-text-secondary"
                >{m.prefs_row_counts_hint()}</span
              >
            </Label>
            <Switch
              id="{id}-rows"
              bind:checked={draft.show_row_counts}
              disabled={!access.allowed}
            />
          </div>
          <p class="text-xs text-text-secondary">
            {m.prefs_query_limit({ limit: saved.query_limit })}
          </p>
        </div>
      </Section>

      <Section title={m.prefs_notifications()} description={m.prefs_notifications_lead()}>
        <div class="flex flex-col gap-4">
          {#each NOTIFICATION_KEYS as key (key)}
            <div class="flex items-center justify-between gap-4">
              <Label for="{id}-n-{key}">{NOTIFICATION_LABELS[key]()}</Label>
              <Switch
                id="{id}-n-{key}"
                bind:checked={draft.notifications[key]}
                disabled={!access.allowed}
                data-testid="pref-{key}"
              />
            </div>
          {/each}
        </div>
      </Section>
    </fieldset>

    <div
      class="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6"
    >
      {#if notice}
        <div class="mr-auto"><FormNotice tone={notice.tone}>{notice.text}</FormNotice></div>
      {/if}
      <Button
        type="button"
        variant="ghost"
        disabled={!dirty || save.pending}
        onclick={() => {
          draft = draftOf(saved);
          schemaError = null;
        }}
      >
        {m.prefs_discard()}
      </Button>
      <Button type="submit" disabled={!access.allowed || !dirty || save.pending}>
        {save.pending ? m.account_saving() : m.prefs_save()}
      </Button>
    </div>
  </form>
</div>
