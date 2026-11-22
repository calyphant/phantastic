<script lang="ts">
  import GitBranchIcon from "@lucide/svelte/icons/git-branch";
  import Undo2Icon from "@lucide/svelte/icons/undo-2";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import { m } from "#paraglide/messages.js";
  import MockFrame from "../mocks/MockFrame.svelte";
  import { BAR, BUTTON } from "./parts.ts";

  // Migrations: the history as a line of steps, a branch beside it, one step that collides with
  // another, and a way back from any applied step.
  const steps = [
    { n: 44, name: "rename column total to amount", status: "blocked_conflict", branch: true },
    { n: 43, name: "create table invoices", status: "pending", branch: true },
    { n: 42, name: "add index on orders (created_at)", status: "applied", branch: false },
    { n: 41, name: "add column discount_code", status: "applied", branch: false },
  ] as const;
</script>

<div class="grid gap-4 md:grid-cols-[1.5fr_1fr]">
  <MockFrame>
    <div class={BAR}>
      <span class="font-medium">{m.home_mock_migrations()}</span>
      <span class="rounded border px-1.5 py-0.5 font-mono text-[11px] text-text-secondary"
        >main</span
      >
    </div>
    <ol class="site-stagger">
      {#each steps as step, index (step.n)}
        <li
          style:--i={index}
          class="relative flex items-center gap-3 border-b px-4 py-3 last:border-b-0 {step.branch
            ? 'pl-10'
            : ''}"
        >
          {#if step.branch}
            <GitBranchIcon class="absolute left-4 size-3.5 text-text-secondary" />
          {/if}
          <span class="font-mono text-[11px] text-text-secondary">#{step.n}</span>
          <span class="truncate font-mono text-[12px]">{step.name}</span>
          <span class="ml-auto shrink-0"><StatusBadge kind="migration" value={step.status} /></span>
        </li>
      {/each}
    </ol>
  </MockFrame>

  <div class="space-y-4">
    <MockFrame class="p-4">
      <p class="flex items-center gap-1.5 font-mono text-[12px] text-text-secondary">
        <GitBranchIcon class="size-3.5" />feature/invoices
      </p>
      <p class="mt-2">{m.pv_mig_conflict()}</p>
      <p class="mt-1 text-[12px] text-text-secondary">{m.home_mock_approval()}</p>
    </MockFrame>
    <MockFrame class="flex items-center gap-2 p-4">
      <span class="font-mono text-[11px] text-text-secondary">#41</span>
      <span class="ml-auto {BUTTON}"><Undo2Icon class="size-3.5" />{m.pv_mig_rollback()}</span>
    </MockFrame>
  </div>
</div>
