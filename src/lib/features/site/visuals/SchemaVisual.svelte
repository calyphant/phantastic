<script lang="ts">
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import { m } from "#paraglide/messages.js";
  import MockFrame from "../mocks/MockFrame.svelte";
  import { AVATAR, BAR, BUTTON, PRIMARY } from "./parts.ts";

  // Schema: a safe change waiting with its SQL in view, and a destructive one that names its reach
  // and wants the column typed back before it will run.
</script>

<div class="grid gap-4 md:grid-cols-[1.2fr_1fr]">
  <MockFrame>
    <div class={BAR}>
      <span class="font-medium">{m.pv_schema_change()}</span>
      <span class="ml-auto"><RiskBadge level="safe" /></span>
    </div>
    <pre class="site-stagger overflow-hidden px-4 py-4 font-mono text-[12px] leading-6"><span
        class="block"
        style:--i={0}>ALTER TABLE users</span
      ><span class="block pl-4" style:--i={1}>ADD COLUMN email_verified boolean</span><span
        class="block pl-4"
        style:--i={2}>NOT NULL DEFAULT false;</span
      ></pre>
    <div class="flex flex-wrap items-center gap-2 border-t bg-surface-subtle px-4 py-3">
      <span class="text-[12px] text-text-secondary">{m.pv_schema_nothing()}</span>
      <span class="ml-auto {BUTTON}">{m.pv_apply_later()}</span>
      <span class={PRIMARY}>{m.pv_apply()}</span>
    </div>
  </MockFrame>

  <div class="space-y-4">
    <MockFrame>
      <div class={BAR}>
        <span class="font-medium">{m.home_demo_title()}</span>
        <span class="ml-auto"><RiskBadge level="destructive" /></span>
      </div>
      <div class="space-y-3 p-4">
        <p class="text-text-secondary">{m.home_demo_reach()}</p>
        <p class="rounded-md border bg-surface px-3 py-2 font-mono text-[12px]">
          legacy_email<span class="ml-px inline-block h-3.5 w-px translate-y-0.5 bg-foreground"
          ></span>
        </p>
      </div>
    </MockFrame>
    <MockFrame class="flex items-center gap-2 px-4 py-3">
      <span class={AVATAR}>AO</span>
      <span class="text-text-secondary">{m.pv_schema_teammate()}</span>
    </MockFrame>
  </div>
</div>
