<script lang="ts">
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { can, type AccessContext } from "#lib/domain/access/can.ts";
  import ActivityCard from "#lib/features/workspace/board/ActivityCard.svelte";
  import MembersCard from "#lib/features/workspace/board/MembersCard.svelte";
  import PlanUsageCard from "#lib/features/workspace/board/PlanUsageCard.svelte";
  import SummaryCards from "#lib/features/workspace/board/SummaryCards.svelte";
  import { seedOf, type Settled } from "#lib/features/workspace/settled.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The workspace board (task 20). Every card loads, fails and retries on its own; the socket's
  // `migration_*`, `backup_progress`, `connection_lifecycle_changed` and member events refresh
  // them through the invalidation map, debounced, so nothing here listens itself.

  let { data }: PageProps = $props();

  const guest = $derived(data.access === "guest");
  const ctx = $derived<AccessContext>({ role: data.role, guest });
  const allowed = (action: Parameters<typeof can>[0]) => !guest && can(action, ctx).allowed;
  type Board = typeof data.board;
  type DataOf<K extends keyof Board> = Extract<Board[K], { ok: true }>["data"];
  const seed = <K extends keyof Board>(key: K) =>
    seedOf<DataOf<K>>(data.board[key] as Settled<DataOf<K>>, data.loadedAt);
</script>

<PageHeader
  title={data.name ?? m.board_title()}
  lead={guest ? m.board_guest_lead() : m.board_lead()}
/>

<div class="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="board">
  {#if !guest}
    <SummaryCards
      workspaceId={data.workspaceId}
      summarySeed={seed("summary")}
      connectionsSeed={seed("connections")}
    />
    <PlanUsageCard
      workspaceId={data.workspaceId}
      showStorage={allowed("backups.admin")}
      showAiCredits={allowed("billing.manage")}
      seeds={{
        limits: seed("limits"),
        connections: seed("connections"),
        members: seed("members"),
        storage: seed("storage"),
        aiCredits: seed("aiCredits"),
      }}
    />
  {/if}
  <MembersCard
    workspaceId={data.workspaceId}
    userId={data.user?.id ?? null}
    showInvites={allowed("invites.manage")}
    showLink={!guest}
    membersSeed={seed("members")}
    invitesSeed={seed("invites")}
  />
  {#if allowed("audit.read")}
    <ActivityCard
      workspaceId={data.workspaceId}
      seed={seed("activity")}
      membersSeed={seed("members")}
    />
  {/if}
</div>
