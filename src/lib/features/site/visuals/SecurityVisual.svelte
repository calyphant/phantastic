<script lang="ts">
  import EyeOffIcon from "@lucide/svelte/icons/eye-off";
  import ScrollTextIcon from "@lucide/svelte/icons/scroll-text";
  import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
  import { m } from "#paraglide/messages.js";
  import MockFrame from "../mocks/MockFrame.svelte";
  import { AVATAR, BAR, BUTTON } from "./parts.ts";

  // Security: support let in by a one-time code for a limited time, a sensitive column masked in
  // place, and the audit trail that records both.
  const people = [
    { name: "Adaeze Okafor", email: "a••••@fintrac.co" },
    { name: "Kelechi Musa", email: "k••••@wovestack.io" },
    { name: "Temi Ade", email: "t••••@payvise.ng" },
  ];
  const audit = [
    { who: "AO", what: m.pv_sec_audit_1 },
    { who: "KM", what: m.pv_sec_audit_2 },
  ];
</script>

<div class="grid gap-4 md:grid-cols-[1fr_1.2fr]">
  <MockFrame class="self-start">
    <div class={BAR}>
      <ShieldCheckIcon class="size-3.5 text-text-secondary" />
      <span class="font-medium">{m.pv_sec_request()}</span>
    </div>
    <div class="space-y-4 p-4">
      <p class="flex gap-1.5 font-mono text-[18px]">
        {#each "482913".split("") as digit, index (index)}
          <span class="grid h-9 w-7 place-items-center rounded-md border bg-surface-subtle"
            >{digit}</span
          >
        {/each}
      </p>
      <p class="flex items-center gap-2">
        <span class="text-[12px] text-text-secondary">{m.pv_sec_expires()}</span>
        <span class="ml-auto {BUTTON}">{m.pv_sec_revoke()}</span>
      </p>
    </div>
  </MockFrame>

  <div class="space-y-4">
    <MockFrame>
      <div class="grid grid-cols-2 text-[12px]">
        <span class="border-b bg-surface-subtle px-4 py-2 font-mono text-text-secondary">name</span>
        <span
          class="flex items-center gap-1.5 border-b bg-surface-subtle px-4 py-2 font-mono text-text-secondary"
          >email <EyeOffIcon class="size-3" /></span
        >
        {#each people as person (person.name)}
          <span class="border-b px-4 py-2.5">{person.name}</span>
          <span class="border-b px-4 py-2.5 font-mono text-text-secondary">{person.email}</span>
        {/each}
      </div>
    </MockFrame>
    <MockFrame>
      <div class={BAR}>
        <ScrollTextIcon class="size-3.5 text-text-secondary" />
        <span class="font-medium">{m.pv_sec_audit()}</span>
      </div>
      <ul class="divide-y">
        {#each audit as entry (entry.who)}
          <li class="flex items-center gap-2.5 px-4 py-2.5">
            <span class={AVATAR}>{entry.who}</span>{entry.what()}
          </li>
        {/each}
      </ul>
    </MockFrame>
  </div>
</div>
