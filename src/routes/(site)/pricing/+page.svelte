<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { SIGN_UP } from "#lib/features/site/domains.ts";
  import {
    CURRENCIES,
    formatPrice,
    SITE_PLANS,
    type Currency,
    type SitePlan,
  } from "#lib/features/site/pricing.ts";
  import { reveal } from "#lib/features/site/reveal.ts";
  import SiteMeta from "#lib/features/site/SiteMeta.svelte";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  // The price list as the site publishes it (`#lib/features/site/pricing.ts`): one card per plan,
  // each saying what it adds to the plan below it.
  const CONTACT = "hello@calyphant.com";
  const locale = getLocale();
  const signUp = pageExists(SIGN_UP) ? pathOf(SIGN_UP, {}) : null;

  let currency = $state<Currency>("USD");

  const nameOf = (code: SitePlan["builds"]) =>
    SITE_PLANS.find((plan) => plan.code === code)?.name() ?? "";
</script>

<SiteMeta title={m.pricing_title()} description={m.pricing_description()} />

{#snippet price(plan: SitePlan)}
  {#if plan.price === null}
    <p class="text-[36px] leading-none font-medium tracking-[-0.03em]">{m.pricing_free()}</p>
    <p class="mt-2 text-[13px] text-text-secondary">&nbsp;</p>
  {:else if plan.price === "contact"}
    <p class="text-[36px] leading-none font-medium tracking-[-0.03em]">{m.pricing_contact()}</p>
    <p class="mt-2 text-[13px] text-text-secondary">{m.pricing_contact_body()}</p>
  {:else}
    <p class="text-[36px] leading-none font-medium tracking-[-0.03em] tabular-nums">
      {formatPrice(plan.price[currency], currency, locale)}
    </p>
    <p class="mt-2 text-[13px] text-text-secondary">{m.pricing_per_month()}</p>
  {/if}
{/snippet}

<section class="mx-auto max-w-6xl px-4 pt-24 pb-14 sm:px-6 sm:pt-36">
  <p class="font-mono text-[11px] tracking-wider text-text-secondary uppercase">
    {m.pricing_eyebrow()}
  </p>
  <h1
    class="mt-4 max-w-3xl text-[40px] leading-[1.04] font-medium tracking-[-0.035em] text-balance sm:text-[64px]"
  >
    {m.pricing_heading()}
  </h1>
  <div class="mt-6 flex flex-wrap items-end justify-between gap-6">
    <p class="max-w-xl text-[17px] text-text-secondary">{m.pricing_lead()}</p>
    <ToggleGroup.Root
      type="single"
      variant="outline"
      size="sm"
      aria-label={m.pricing_currency()}
      bind:value={() => currency, (next) => next && (currency = next as Currency)}
    >
      {#each CURRENCIES as code (code)}
        <ToggleGroup.Item value={code} class="px-3 font-mono text-[12px]">{code}</ToggleGroup.Item>
      {/each}
    </ToggleGroup.Root>
  </div>
</section>

<!-- The plans, side by side. The featured one sits forward on its own surface. -->
<section class="mx-auto max-w-6xl px-4 sm:px-6">
  <ul class="grid gap-4 md:grid-cols-2 lg:grid-cols-4 lg:gap-0">
    {#each SITE_PLANS as plan, index (plan.code)}
      <li
        class="flex flex-col rounded-xl border p-6 lg:rounded-none lg:border-r-0 lg:first:rounded-l-xl lg:last:rounded-r-xl lg:last:border-r {plan.featured
          ? 'bg-surface shadow-md lg:relative lg:z-10 lg:-my-3 lg:rounded-xl lg:border-r lg:py-9'
          : 'bg-surface-subtle'}"
        {@attach reveal(index * 80)}
      >
        <h2 class="text-[15px] font-medium">{plan.name()}</h2>
        <p class="mt-1 min-h-10 text-[13px] text-text-secondary">{plan.audience()}</p>
        <div class="mt-8">{@render price(plan)}</div>
        <div class="mt-8 min-h-8">
          {#if plan.price === "contact"}
            <Button href="mailto:{CONTACT}" variant="outline" class="w-full rounded-full"
              >{m.pricing_contact_action()}</Button
            >
          {:else if signUp}
            <Button
              href={signUp}
              variant={plan.featured ? "default" : "outline"}
              class="w-full rounded-full">{m.site_get_started()}</Button
            >
          {/if}
        </div>
        <div class="mt-8 border-t pt-6">
          {#if plan.builds}
            <p class="text-[12px] font-medium text-text-secondary">
              {m.pricing_everything({ plan: nameOf(plan.builds) })}
            </p>
          {/if}
          <ul class="mt-3 space-y-2.5 text-[13px] {plan.builds ? '' : 'pt-[1.375rem]'}">
            {#each plan.highlights as highlight, at (at)}
              <li class="flex gap-2">
                <CheckIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {highlight()}
              </li>
            {/each}
          </ul>
        </div>
      </li>
    {/each}
  </ul>
  <p class="mt-6 text-[13px] text-text-secondary">
    {m.pricing_billed()}
    {m.pricing_upgrade_note()}
  </p>
</section>

<section class="mt-24 border-t sm:mt-32">
  <div
    class="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-6 px-4 py-20 sm:px-6"
    {@attach reveal()}
  >
    <div>
      <h2 class="text-[28px] leading-[1.1] font-medium tracking-[-0.025em]">
        {m.pricing_questions_heading()}
      </h2>
      <p class="mt-3 text-[15px] text-text-secondary">{m.pricing_questions_body()}</p>
    </div>
    <Button href="mailto:{CONTACT}" variant="outline" class="rounded-full px-4"
      >{m.pricing_contact_action()}</Button
    >
  </div>
</section>
