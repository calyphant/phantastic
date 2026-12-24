<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";
  import {
    ACCOUNT,
    browserClient,
    removeAvatar,
    updateMe,
    uploadAvatar,
    type UserResponse,
  } from "#lib/api/index.ts";
  import * as Avatar from "#lib/components/ui/avatar/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import type { Access } from "#lib/domain/access/can.ts";
  import { errorText, presentError } from "#lib/features/errors/present.ts";
  import { m } from "#paraglide/messages.js";
  import { avatarFileProblem, initialsOf } from "./avatar.ts";
  import { accountKeys } from "./keys.ts";
  import { accountMessages } from "./messages.ts";
  import { avatarOptionsQuery } from "./queries.ts";

  // The person's picture: one of the platform set, or their own file (users.md). One change at a
  // time; leaving the page aborts an upload in flight so its answer never lands on another page.

  let {
    user,
    access,
    onchange,
  }: {
    user: UserResponse;
    /** `can("account.profile")`: impersonation sees the picker but cannot change it (D7). */
    access: Access;
    onchange?: (user: UserResponse) => void;
  } = $props();

  const queryClient = useQueryClient();
  const options = createQuery(() => avatarOptionsQuery());

  let busy = $state<"choose" | "upload" | "remove" | null>(null);
  let problem = $state<string | null>(null);
  let input = $state<HTMLInputElement | null>(null);
  let controller: AbortController | null = null;
  const id = $props.id();

  const locked = $derived(!access.allowed || busy !== null);
  const current = $derived(user.avatar?.url ?? user.avatar_url ?? null);
  const chosen = $derived(
    user.avatar?.source === "platform" ? (user.avatar.platform_avatar_slug ?? null) : null
  );
  const custom = $derived(user.avatar?.source === "custom");

  onDestroy(() => controller?.abort());

  async function run(
    kind: NonNullable<typeof busy>,
    work: (signal: AbortSignal) => Promise<UserResponse>
  ) {
    if (locked) return;
    busy = kind;
    problem = null;
    controller = new AbortController();
    try {
      const next = await work(controller.signal);
      queryClient.setQueryData(accountKeys.me(), next);
      onchange?.(next);
    } catch (error) {
      if (controller.signal.aborted) return;
      const presented = presentError(error, accountMessages, { operation: "mutation" });
      problem =
        presented.kind === "too-large"
          ? m.account_avatar_too_large()
          : unsupported(error)
            ? m.account_avatar_wrong_type()
            : errorText(presented);
    } finally {
      busy = null;
      controller = null;
    }
  }

  /** A 415 has no row of its own in the error table; it means the type was refused. */
  const unsupported = (error: unknown) =>
    typeof error === "object" && error !== null && "status" in error && error.status === 415;

  function choose(slug: string) {
    if (slug === chosen) return;
    void run("choose", () => updateMe(browserClient(ACCOUNT), { platform_avatar_slug: slug }));
  }

  function picked(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    // The same file picked again must fire `change` again.
    event.currentTarget.value = "";
    if (!file) return;
    const refused = avatarFileProblem(file);
    if (refused) {
      problem = refused === "type" ? m.account_avatar_wrong_type() : m.account_avatar_too_large();
      return;
    }
    void run("upload", (signal) => uploadAvatar(browserClient(ACCOUNT), file, signal));
  }
</script>

<div class="flex flex-col gap-4" aria-busy={busy !== null}>
  <div class="flex items-center gap-4">
    <Avatar.Root class="size-16 text-lg">
      {#if current}<Avatar.Image src={current} alt="" />{/if}
      <Avatar.Fallback>{initialsOf(user.full_name, user.email)}</Avatar.Fallback>
    </Avatar.Root>
    <div class="flex flex-wrap gap-2">
      <input
        bind:this={input}
        id="{id}-file"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        class="sr-only"
        tabindex="-1"
        aria-hidden="true"
        disabled={locked}
        onchange={picked}
        data-testid="avatar-file"
      />
      <Button
        variant="outline"
        size="sm"
        disabled={locked}
        onclick={() => input?.click()}
        aria-describedby="{id}-limits"
      >
        <UploadIcon aria-hidden="true" />
        {busy === "upload" ? m.account_avatar_uploading() : m.account_avatar_upload()}
      </Button>
      {#if custom}
        <Button
          variant="ghost"
          size="sm"
          disabled={locked}
          onclick={() => void run("remove", () => removeAvatar(browserClient(ACCOUNT)))}
        >
          {m.account_avatar_remove()}
        </Button>
      {/if}
    </div>
  </div>
  <p id="{id}-limits" class="text-xs text-muted-foreground">{m.account_avatar_limits()}</p>

  <fieldset class="flex flex-col gap-2">
    <legend class="mb-2 text-sm font-medium">{m.account_avatar_platform()}</legend>
    {#if options.status === "pending"}
      <div class="flex gap-2" aria-hidden="true">
        {#each [0, 1, 2, 3] as index (index)}
          <Skeleton class="size-11 rounded-full" />
        {/each}
      </div>
    {:else if options.status === "error"}
      <p class="text-sm text-muted-foreground">
        {m.account_avatar_options_failed()}
        <Button variant="link" size="sm" onclick={() => void options.refetch()}>
          {m.state_retry()}
        </Button>
      </p>
    {:else}
      <div class="flex flex-wrap gap-2">
        {#each options.data as option (option.slug)}
          {@const selected = option.slug === chosen}
          <button
            type="button"
            class="relative size-11 rounded-full ring-offset-2 ring-offset-background transition outline-none focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-50 aria-pressed:ring-2 aria-pressed:ring-primary"
            aria-pressed={selected}
            aria-label={option.display_name}
            disabled={locked}
            onclick={() => choose(option.slug)}
          >
            <img src={option.avatar_url} alt="" class="size-full rounded-full object-cover" />
            {#if selected}
              <span
                class="absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center rounded-full bg-primary text-primary-foreground"
                aria-hidden="true"
              >
                <CheckIcon class="size-3" />
              </span>
            {/if}
          </button>
        {/each}
      </div>
    {/if}
  </fieldset>

  {#if !access.allowed && access.presentation === "disabled"}
    <p class="text-sm text-muted-foreground">{access.blocker.label}</p>
  {/if}
  {#if problem}
    <p role="alert" class="text-sm text-destructive" data-testid="avatar-error">{problem}</p>
  {/if}
</div>
