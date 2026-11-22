<script lang="ts">
  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import ArchiveRestoreIcon from "@lucide/svelte/icons/archive-restore";
  import MailIcon from "@lucide/svelte/icons/mail";
  import MailOpenIcon from "@lucide/svelte/icons/mail-open";
  import PinIcon from "@lucide/svelte/icons/pin";
  import PinOffIcon from "@lucide/svelte/icons/pin-off";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import { goto } from "$app/navigation";
  import type { NotificationResponse } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import type { NotificationActions } from "./actions.svelte.ts";
  import { lookOf, safeHref, TONE_CLASS } from "./kinds.ts";

  // One notification. Opening it marks it read and follows its link when the link stays on this
  // site; a row whose link does not is shown without one (task 43).

  let {
    row,
    actions,
    canWrite,
    compact = false,
    now,
    onopen,
    onremove,
  }: {
    row: NotificationResponse;
    actions: NotificationActions;
    /** `can("notifications.write")`: a staff member viewing as this person only reads (D7). */
    canWrite: boolean;
    /** The bell's short form: no per-row controls but read. */
    compact?: boolean;
    now: number;
    /** Called after the row is opened, so the bell can close. */
    onopen?: () => void;
    /** Ask before deleting for good (the inbox's confirmation). */
    onremove?: (row: NotificationResponse) => void;
  } = $props();

  const look = $derived(lookOf(row.kind));
  const href = $derived(safeHref(row.action_url));
  const archived = $derived(row.deleted_at !== null);
  const when = $derived(formatRelative(row.created_at, now, getLocale()) ?? row.created_at);
  const busy = (action: string) => actions.busy.has(`${row.id}:${action}`);

  async function open(event: MouseEvent) {
    if (!href) return;
    event.preventDefault();
    if (!row.read && canWrite && !archived) void actions.read(row);
    onopen?.();
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- safeHref keeps it on this site
    await goto(href);
  }
</script>

<li
  class={["group relative flex gap-3 px-3 py-3", !row.read && !archived && "bg-info-subtle/60"]}
  data-testid="notification"
  data-id={row.id}
  data-read={row.read}
  data-pinned={row.is_pinned}
>
  <look.icon class={["mt-0.5 size-4 shrink-0", TONE_CLASS[look.tone]]} aria-hidden="true" />
  <div class="min-w-0 flex-1">
    <p class="flex items-center gap-2 text-sm">
      {#if !row.read && !archived}
        <span class="size-2 shrink-0 rounded-full bg-info" aria-hidden="true"></span>
        <span class="sr-only">{m.notif_unread()}</span>
      {/if}
      {#if href}
        <a {href} class="truncate font-medium hover:underline" onclick={open}>{row.title}</a>
      {:else}
        <span class="truncate font-medium">{row.title}</span>
      {/if}
      {#if row.is_pinned}
        <PinIcon class="size-3 shrink-0 text-text-secondary" aria-hidden="true" />
        <span class="sr-only">{m.notif_pinned()}</span>
      {/if}
    </p>
    {#if row.body && !compact}
      <p class="mt-0.5 line-clamp-2 text-sm text-text-secondary">{row.body}</p>
    {/if}
    <p class="mt-0.5 text-xs text-text-secondary">
      <time datetime={row.created_at}>{when}</time>
    </p>
  </div>

  {#if canWrite}
    <div class="flex shrink-0 items-start gap-0.5">
      {#if archived}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.notif_restore_named({ title: row.title })}
          disabled={busy("restore")}
          onclick={() => void actions.restore(row)}
        >
          <ArchiveRestoreIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.notif_delete_named({ title: row.title })}
          disabled={busy("remove")}
          onclick={() => onremove?.(row)}
        >
          <Trash2Icon />
        </Button>
      {:else}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={row.read
            ? m.notif_mark_unread_named({ title: row.title })
            : m.notif_mark_read_named({ title: row.title })}
          disabled={busy("read")}
          onclick={() => void (row.read ? actions.unread(row) : actions.read(row))}
        >
          {#if row.read}<MailIcon />{:else}<MailOpenIcon />{/if}
        </Button>
        {#if !compact}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={row.is_pinned
              ? m.notif_unpin_named({ title: row.title })
              : m.notif_pin_named({ title: row.title })}
            aria-pressed={row.is_pinned}
            disabled={busy("pin")}
            onclick={() => void actions.pin(row, !row.is_pinned)}
          >
            {#if row.is_pinned}<PinOffIcon />{:else}<PinIcon />{/if}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.notif_archive_named({ title: row.title })}
            disabled={busy("archive")}
            onclick={() => void actions.archive(row)}
          >
            <ArchiveIcon />
          </Button>
        {/if}
      {/if}
    </div>
  {/if}
</li>
