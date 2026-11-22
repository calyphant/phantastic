<script lang="ts">
  import SparklesIcon from "@lucide/svelte/icons/sparkles";
  import { m } from "#paraglide/messages.js";
  import MockFrame from "../mocks/MockFrame.svelte";
  import { AVATAR, BAR, PRIMARY } from "./parts.ts";

  // AI: a question in plain words, SQL written against the real tables, and the answer handed
  // back as a change to review, marked as the AI's.
</script>

<MockFrame class="mx-auto max-w-3xl">
  <div class={BAR}>
    <SparklesIcon class="size-3.5 text-text-secondary" />
    <span class="font-medium">{m.home_mock_ask()}</span>
    <span class="text-text-secondary">production</span>
  </div>
  <div class="space-y-4 p-5">
    <div class="flex justify-end gap-2">
      <p class="max-w-md rounded-lg bg-surface-subtle px-3.5 py-2.5">{m.home_mock_prompt()}</p>
      <span class={AVATAR}>AO</span>
    </div>
    <div class="flex gap-2">
      <span class={AVATAR}><SparklesIcon class="size-3" /></span>
      <div class="min-w-0 flex-1 space-y-3">
        <p>{m.pv_ai_answer()}</p>
        <pre
          class="site-stagger overflow-hidden rounded-lg border bg-surface-subtle px-4 py-3 font-mono text-[12px] leading-6"><span
            class="block"
            style:--i={0}>SELECT u.email, u.created_at</span
          ><span class="block" style:--i={1}>FROM users u</span><span class="block" style:--i={2}
            >LEFT JOIN connections c ON c.created_by = u.id</span
          ><span class="block" style:--i={3}>WHERE u.created_at &gt; now() - interval '7 days'</span
          ><span class="block" style:--i={4}>  AND c.id IS NULL;</span></pre>
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] text-text-secondary"
            ><SparklesIcon class="size-3" />{m.pv_ai_made()}</span
          >
          <span class="text-[12px] text-text-secondary">{m.home_mock_ai_note()}</span>
          <span class="ml-auto {PRIMARY}">{m.pv_ai_review()}</span>
        </div>
      </div>
    </div>
  </div>
</MockFrame>
