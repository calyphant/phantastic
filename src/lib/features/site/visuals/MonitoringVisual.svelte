<script lang="ts">
  import HourglassIcon from "@lucide/svelte/icons/hourglass";
  import { m } from "#paraglide/messages.js";
  import MockFrame from "../mocks/MockFrame.svelte";
  import { BAR, BUTTON } from "./parts.ts";

  // Monitoring: one score split by area, the findings that pull it down, each with a fix to
  // preview, and how long before the disk runs out.
  const SCORE = 86;
  const areas = [
    { label: m.home_mock_cat_performance, value: 92 },
    { label: m.home_mock_cat_storage, value: 71 },
    { label: m.home_mock_cat_maintenance, value: 88 },
    { label: m.home_mock_connections, value: 95 },
  ];
  const ring = 2 * Math.PI * 36;
</script>

<div class="grid gap-4 md:grid-cols-[1fr_1.2fr]">
  <MockFrame>
    <div class={BAR}><span class="font-medium">{m.home_mock_health()}</span></div>
    <div class="flex items-center gap-6 p-5">
      <svg viewBox="0 0 88 88" class="size-24 shrink-0 -rotate-90">
        <circle cx="44" cy="44" r="36" fill="none" stroke="var(--border)" stroke-width="8" />
        <circle
          cx="44"
          cy="44"
          r="36"
          fill="none"
          stroke="var(--foreground)"
          stroke-width="8"
          stroke-linecap="round"
          stroke-dasharray={ring}
          stroke-dashoffset={ring * (1 - SCORE / 100)}
        />
        <text
          x="44"
          y="44"
          dy="0.35em"
          text-anchor="middle"
          transform="rotate(90 44 44)"
          class="fill-foreground text-[22px] font-medium">{SCORE}</text
        >
      </svg>
      <ul class="w-full space-y-2.5">
        {#each areas as area (area.label)}
          <li class="text-[12px]">
            <span class="flex justify-between"
              ><span>{area.label()}</span><span class="tabular-nums">{area.value}</span></span
            >
            <span class="mt-1 block h-1.5 rounded-full bg-muted">
              <span
                class="site-grow block h-full rounded-full bg-foreground"
                style:width="{area.value}%"
              ></span>
            </span>
          </li>
        {/each}
      </ul>
    </div>
  </MockFrame>

  <div class="space-y-4">
    <MockFrame>
      <ul class="divide-y">
        <li class="flex items-center gap-3 px-4 py-3">
          <span>{m.home_mock_finding()}</span>
          <span class="ml-auto {BUTTON}">{m.home_mock_preview_fix()}</span>
        </li>
        <li class="flex items-center gap-3 px-4 py-3">
          <span>{m.pv_mon_bloat()}</span>
          <span class="ml-auto {BUTTON}">{m.home_mock_preview_fix()}</span>
        </li>
      </ul>
    </MockFrame>
    <MockFrame class="flex items-center gap-2 border-l-2 border-l-warning p-4">
      <HourglassIcon class="size-4 text-warning" />
      <span>{m.pv_mon_runway()}</span>
    </MockFrame>
  </div>
</div>
