<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { invalidateAll } from "$app/navigation";
  import { ACCOUNT, browserClient, updateMe, type UserResponse } from "#lib/api/index.ts";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import Section from "#lib/components/page/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { can } from "#lib/domain/access/can.ts";
  import { nameProblem } from "#lib/domain/validation/identity.ts";
  import AvatarPicker from "#lib/features/account/AvatarPicker.svelte";
  import { accountKeys } from "#lib/features/account/keys.ts";
  import { accountMessages } from "#lib/features/account/messages.ts";
  import FormNotice from "#lib/features/auth/FormNotice.svelte";
  import TextField from "#lib/features/auth/TextField.svelte";
  import { nameMessage } from "#lib/features/auth/schemas.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { createIntentMutation } from "#lib/features/query/intent-mutation.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The person's name and picture (account.md, "Profile"). A save refreshes the layout, so the
  // header and the account menu show the new name at once.

  let { data }: PageProps = $props();

  const queryClient = useQueryClient();
  const access = $derived(
    can("account.profile", { role: null, impersonating: !!data.impersonation })
  );

  // svelte-ignore state_referenced_locally
  let name = $state(data.user.full_name);
  let nameError = $state<string | null>(null);
  let notice = $state<{ tone: "success" | "error"; text: string } | null>(null);
  const unchanged = $derived(name.trim() === data.user.full_name);

  const save = createIntentMutation(
    (full_name: string) => updateMe(browserClient(ACCOUNT), { full_name }),
    { idempotent: false, onSuccess: (next) => refreshed(next) }
  );

  async function refreshed(next: UserResponse) {
    queryClient.setQueryData(accountKeys.me(), next);
    await invalidateAll();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const value = name.trim();
    nameError = nameProblem(value) ? nameMessage(value) : null;
    if (nameError || save.pending || unchanged) return;
    notice = null;
    try {
      await save.submit(value);
      name = value;
      notice = { tone: "success", text: m.account_saved() };
    } catch (error) {
      const presented = presentError(error, accountMessages, {
        operation: "mutation",
        fields: ["full_name"],
      });
      if (presented.kind === "fields" && presented.fields.full_name) {
        nameError = presented.fields.full_name.join(" ");
      } else {
        notice = { tone: "error", text: errorText(presented) };
      }
    }
  }
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-6">
  <PageHeader title={m.profile_title()} lead={m.profile_lead()} />

  {#if !access.allowed}<FormNotice tone="error">{access.blocker.label}</FormNotice>{/if}

  <Section title={m.profile_name_title()} description={m.profile_name_lead()}>
    <form class="flex flex-col gap-4" onsubmit={submit} novalidate data-testid="profile-form">
      {#if notice}<FormNotice tone={notice.tone}>{notice.text}</FormNotice>{/if}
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
      <TextField
        value={data.user.email}
        name="email"
        label={m.auth_email()}
        kind="email"
        readonly
      />
      <Button
        type="submit"
        class="self-start"
        disabled={!access.allowed || save.pending || unchanged}
      >
        {save.pending ? m.account_saving() : m.account_save()}
      </Button>
    </form>
  </Section>

  <Section title={m.profile_picture_title()} description={m.profile_picture_lead()}>
    <AvatarPicker user={data.user} {access} onchange={() => void invalidateAll()} />
  </Section>
</div>
