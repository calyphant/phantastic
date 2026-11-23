<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { goto, invalidateAll } from "$app/navigation";
  import {
    ACCOUNT,
    browserClient,
    completeOnboarding,
    isApiError,
    updateMe,
  } from "#lib/api/index.ts";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { can } from "#lib/domain/access/can.ts";
  import { nameProblem } from "#lib/domain/validation/identity.ts";
  import AvatarPicker from "#lib/features/account/AvatarPicker.svelte";
  import { accountKeys } from "#lib/features/account/keys.ts";
  import { accountMessages } from "#lib/features/account/messages.ts";
  import { onboardingQuery } from "#lib/features/account/queries.ts";
  import TextField from "#lib/features/auth/TextField.svelte";
  import FormNotice from "#lib/features/auth/FormNotice.svelte";
  import { nameMessage } from "#lib/features/auth/schemas.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import type { PageProps } from "./$types";

  // The first run: a name (with a picture beside it), then a first connection. Done asks the API,
  // which re-derives the steps and answers 409 with the step still open; Later leaves without
  // asking, so the next sign-in comes back here (account.md, "First run").

  let { data }: PageProps = $props();

  const queryClient = useQueryClient();
  const onboarding = createQuery(() =>
    onboardingQuery({ data: data.onboarding, loadedAt: data.loadedAt })
  );
  const current = $derived(onboarding.data ?? data.onboarding);
  const done = (key: "name" | "connection") => current.steps.some((s) => s.key === key && s.done);

  const access = $derived(
    can("account.profile", { role: null, impersonating: !!data.impersonation })
  );

  // svelte-ignore state_referenced_locally
  let name = $state(data.user.full_name);
  let nameError = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let focusStep = $state<"name" | "connection" | null>(null);

  // The step a 409 names takes focus, so the person sees what is still to do.
  $effect(() => {
    if (!focusStep) return;
    document.getElementById(`step-${focusStep}`)?.focus();
    focusStep = null;
  });

  const save = createIntentMutation(
    (full_name: string) => updateMe(browserClient(ACCOUNT), { full_name }),
    {
      idempotent: false,
      onSuccess: async (next) => {
        queryClient.setQueryData(accountKeys.me(), next);
        // The header names the person from the layout's `load`; it is read again, not copied (C3).
        await Promise.all([
          invalidateAll(),
          queryClient.invalidateQueries({ queryKey: accountKeys.onboarding() }),
        ]);
      },
    }
  );

  async function submitName(event: SubmitEvent) {
    event.preventDefault();
    const value = name.trim();
    const problem = nameProblem(value);
    nameError = problem ? nameMessage(value) : null;
    if (problem || save.pending) return;
    notice = null;
    try {
      await save.submit(value);
      name = value;
    } catch (error) {
      const presented = presentError(error, accountMessages, {
        operation: "mutation",
        fields: ["full_name"],
      });
      if (presented.kind === "fields") {
        nameError = presented.fields.full_name?.join(" ") ?? null;
        notice = presented.form.join(" ") || null;
      } else {
        notice = errorText(presented);
      }
    }
  }

  const finish = createIntentMutation(() => completeOnboarding(browserClient(ACCOUNT)), {
    idempotent: false,
  });

  async function complete() {
    if (finish.pending) return;
    notice = null;
    try {
      await finish.submit();
      // The guard reads the profile again on the way, and lets the person through.
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- localizeHref resolves it
      await goto(localizeHref("/workspaces"), { invalidateAll: true });
    } catch (error) {
      const next = nextStepOf(error);
      if (next) {
        notice = m.welcome_step_open({ step: stepName(next) });
        await queryClient.invalidateQueries({ queryKey: accountKeys.onboarding() });
        focusStep = next;
        return;
      }
      notice = errorText(presentError(error, accountMessages, { operation: "mutation" }));
    }
  }

  /** `409 ONBOARDING_INCOMPLETE` carries `next_step` in `detail` (users.md). */
  function nextStepOf(error: unknown): "name" | "connection" | null {
    if (!isApiError(error) || error.status !== 409) return null;
    const detail = error.detail as { next_step?: unknown } | null;
    return detail?.next_step === "name" || detail?.next_step === "connection"
      ? detail.next_step
      : null;
  }

  const stepName = (key: "name" | "connection") =>
    key === "name" ? m.welcome_step_name() : m.welcome_step_connection();

  async function later() {
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- localizeHref resolves it
    await goto(localizeHref("/workspaces"));
  }

  // The new-connection form is Phase 3's; until it exists the step explains itself (D6).
  const connectionHref = $derived(
    pageExists("/w/[workspaceId]/connections/new") && data.firstWorkspace
      ? pathOf("/w/[workspaceId]/connections/new", { workspaceId: data.firstWorkspace })
      : null
  );
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-6">
  <PageHeader title={m.welcome_title()} lead={m.welcome_lead()} />

  <ol class="flex gap-2 text-sm" aria-label={m.welcome_progress()}>
    {#each current.steps as step, index (step.key)}
      <li
        class="flex items-center gap-2 rounded-full border px-3 py-1"
        data-step={step.key}
        data-done={step.done}
      >
        <span
          class={[
            "grid size-5 place-items-center rounded-full text-[11px]",
            step.done ? "bg-success text-black" : "bg-muted text-muted-foreground",
          ]}
          aria-hidden="true"
        >
          {#if step.done}<CheckIcon class="size-3" />{:else}{index + 1}{/if}
        </span>
        <span>{stepName(step.key)}</span>
        <span class="sr-only">{step.done ? m.welcome_step_done() : m.welcome_step_todo()}</span>
      </li>
    {/each}
  </ol>

  {#if notice}<FormNotice tone="error">{notice}</FormNotice>{/if}

  <div id="step-name" tabindex="-1" class="outline-none">
    <Section title={m.welcome_name_title()} description={m.welcome_name_lead()}>
      <div class="grid gap-6 sm:grid-cols-[1fr_auto]">
        <form class="flex flex-col gap-4" onsubmit={submitName} novalidate>
          <TextField
            bind:value={name}
            name="full_name"
            label={m.auth_name()}
            kind="name"
            autocomplete="name"
            maxlength={120}
            error={nameError}
            readonly={!access.allowed}
          />
          <div class="flex items-center gap-3">
            <Button type="submit" disabled={!access.allowed || save.pending}>
              {save.pending ? m.account_saving() : m.account_save()}
            </Button>
            {#if done("name")}
              <span class="inline-flex items-center gap-1 text-sm" data-testid="name-done">
                <CheckIcon class="size-4 text-success" aria-hidden="true" />{m.welcome_saved()}
              </span>
            {/if}
          </div>
        </form>
        <AvatarPicker user={data.user} {access} onchange={() => void invalidateAll()} />
      </div>
    </Section>
  </div>

  <div id="step-connection" tabindex="-1" class="outline-none">
    <Section title={m.welcome_connection_title()} description={m.welcome_connection_lead()}>
      {#if done("connection")}
        <p class="inline-flex items-center gap-1 text-sm">
          <CheckIcon class="size-4 text-success" aria-hidden="true" />{m.welcome_connection_done()}
        </p>
      {:else if connectionHref}
        <Button href={connectionHref}>{m.welcome_connection_add()}</Button>
      {:else}
        <p class="text-sm text-text-secondary">{m.welcome_connection_later()}</p>
      {/if}
    </Section>
  </div>

  <div class="flex flex-wrap items-center justify-end gap-3">
    <Button variant="ghost" onclick={later}>{m.welcome_later()}</Button>
    <Button onclick={complete} disabled={finish.pending || !access.allowed}>
      {finish.pending ? m.welcome_finishing() : m.welcome_done()}
    </Button>
  </div>
</div>
