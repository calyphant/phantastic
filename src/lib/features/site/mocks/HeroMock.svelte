<script lang="ts">
  import DatabaseIcon from "@lucide/svelte/icons/database";
  import ListFilterIcon from "@lucide/svelte/icons/list-filter";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import Table2Icon from "@lucide/svelte/icons/table-2";
  import UndoIcon from "@lucide/svelte/icons/undo-2";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import { m } from "#paraglide/messages.js";
  import { count } from "./format.ts";
  import MockFrame from "./MockFrame.svelte";

  // The console as a person first meets it: a workspace, a table of live rows with a teammate in
  // one of them, and a destructive change docked at the side, waiting for its second yes.
  const rows = [
    { id: 1, email: "ada@fintrac.ng", name: "Ada Okonkwo", plan: "team", at: "2026-06-12" },
    {
      id: 2,
      email: "kelechi@wov.io",
      name: "Kelechi Menakaya",
      plan: "business",
      at: "2026-06-18",
    },
    { id: 3, email: "temi@payvise.co", name: "Temi Adeyemi", plan: "explorer", at: "2026-06-22" },
    { id: 4, email: "zainab@lumen.dev", name: "Zainab Bello", plan: "team", at: "2026-07-02" },
    { id: 5, email: "obi@harbor.app", name: "Obinna Eze", plan: "business", at: "2026-07-09" },
    { id: 6, email: "funke@arcade.so", name: "Funke Ade", plan: "explorer", at: "2026-07-15" },
    { id: 7, email: "seyi@northwind.io", name: "Seyi Lawal", plan: "team", at: "2026-07-21" },
  ];
  const tables = ["users", "orders", "products", "payments", "sessions"];
</script>

<MockFrame class="grid grid-cols-1 md:grid-cols-[200px_1fr] lg:grid-cols-[200px_1fr_340px]">
  <aside class="hidden border-r bg-surface-subtle/60 p-3 md:block">
    <div class="flex items-center gap-2 rounded-md px-2 py-1.5 font-medium">
      <span
        class="grid size-5 place-items-center rounded bg-primary text-[10px] font-bold text-primary-foreground"
        >A</span
      >
      acme
    </div>
    <p class="mt-4 px-2 text-[11px] font-medium text-muted-foreground">
      {m.home_mock_connections()}
    </p>
    <ul class="mt-1 space-y-0.5">
      <li class="flex items-center gap-2 rounded-md bg-muted px-2 py-1.5">
        <DatabaseIcon class="size-3.5 text-text-secondary" />production
        <span class="ml-auto size-1.5 rounded-full bg-success"></span>
      </li>
      <li class="flex items-center gap-2 px-2 py-1.5 text-text-secondary">
        <DatabaseIcon class="size-3.5" />staging
      </li>
    </ul>
    <p class="mt-4 px-2 text-[11px] font-medium text-muted-foreground">{m.home_mock_tables()}</p>
    <ul class="mt-1 space-y-0.5">
      {#each tables as table, index (table)}
        <li
          class={[
            "flex items-center gap-2 rounded-md px-2 py-1.5",
            index === 0 ? "bg-muted font-medium" : "text-text-secondary",
          ]}
        >
          <Table2Icon class="size-3.5" />{table}
        </li>
      {/each}
    </ul>
  </aside>

  <section class="min-w-0 p-4">
    <div class="flex items-center gap-2">
      <span class="font-medium">users</span>
      <span class="text-muted-foreground">{m.home_mock_rows({ count: count(14203) })}</span>
      <span class="ml-auto inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs">
        <ListFilterIcon class="size-3" />{m.home_mock_filter()}
      </span>
      <span
        class="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-xs text-primary-foreground"
      >
        <PlusIcon class="size-3" />{m.home_mock_new_row()}
      </span>
    </div>
    <div class="mt-3 overflow-hidden rounded-lg border">
      <table class="w-full text-left text-[12px] whitespace-nowrap">
        <thead class="bg-surface-subtle font-mono text-[11px] text-muted-foreground">
          <tr>
            <th class="px-3 py-2 font-normal">id</th>
            <th class="px-3 py-2 font-normal">email</th>
            <th class="hidden px-3 py-2 font-normal xl:table-cell">full_name</th>
            <th class="px-3 py-2 font-normal">plan</th>
            <th class="hidden px-3 py-2 font-normal sm:table-cell">created_at</th>
          </tr>
        </thead>
        <tbody class="divide-y">
          {#each rows as row (row.id)}
            <tr class={row.id === 2 ? "bg-primary/5" : ""}>
              <td class="px-3 py-2 font-mono text-muted-foreground tabular-nums"
                >{String(row.id).padStart(3, "0")}</td
              >
              <td class="px-3 py-2">
                <span class="relative">
                  {row.email}
                  {#if row.id === 2}
                    <span
                      class="absolute -top-5 left-0 rounded bg-dv-relation px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-black motion-safe:animate-pulse"
                      >{m.home_mock_editing({ name: "Kelechi" })}</span
                    >
                  {/if}
                </span>
              </td>
              <td class="hidden px-3 py-2 xl:table-cell">{row.name}</td>
              <td class="px-3 py-2">
                <span class="rounded border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]"
                  >{row.plan}</span
                >
              </td>
              <td class="hidden px-3 py-2 font-mono text-text-secondary sm:table-cell">{row.at}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  <section class="hidden border-l bg-surface-subtle/40 p-4 lg:block">
    <div class="flex items-start justify-between gap-2">
      <p class="font-medium">{m.home_demo_title()}</p>
    </div>
    <div class="mt-2"><RiskBadge level="destructive" /></div>
    <pre
      class="mt-3 rounded-md border bg-surface px-3 py-2.5 font-mono text-[12px] leading-relaxed"><span
        class="text-text-secondary">ALTER TABLE</span
      > users
  <span class="text-text-secondary">DROP COLUMN</span> legacy_email;</pre>
    <p class="mt-3 text-text-secondary">{m.home_demo_reach()}</p>
    <p class="mt-3 rounded-md border border-dashed px-3 py-2 text-xs text-text-secondary">
      {m.home_demo_note()}
    </p>
    <p class="mt-4 inline-flex items-center gap-1.5 text-xs text-text-secondary">
      <UndoIcon class="size-3.5" />{m.home_demo_tracked()}
    </p>
    <div class="mt-3 flex gap-2">
      <span class="rounded-md border bg-surface px-3 py-1.5 font-medium"
        >{m.home_demo_cancel()}</span
      >
      <span class="rounded-md border border-error-border bg-error-subtle px-3 py-1.5 font-medium"
        >{m.home_demo_confirm()}</span
      >
    </div>
  </section>
</MockFrame>
