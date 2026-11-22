<script lang="ts">
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import {
    chapterOf,
    domainHref,
    findDomain,
    PRICING_PAGE,
    PRODUCT_PAGE,
    SITE_DOMAINS,
    type SiteUsp,
  } from "#lib/features/site/domains.ts";
  import AnswersMock from "#lib/features/site/mocks/AnswersMock.svelte";
  import ChangesMock from "#lib/features/site/mocks/ChangesMock.svelte";
  import KeepingMock from "#lib/features/site/mocks/KeepingMock.svelte";
  import StructureMock from "#lib/features/site/mocks/StructureMock.svelte";
  import { reveal } from "#lib/features/site/reveal.ts";
  import SiteMeta from "#lib/features/site/SiteMeta.svelte";
  import { spotlight } from "#lib/features/site/spotlight.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // A domain's discovery page: the promise, the product itself, then its points one screen at a
  // time while a rail keeps the reader's place. The load has already turned an unknown domain
  // into a 404, so the lookup here always finds one.
  let { data }: PageProps = $props();

  const MOCKS = {
    structure: StructureMock,
    changes: ChangesMock,
    answers: AnswersMock,
    keeping: KeepingMock,
  } as const;
  const PLANS: Record<NonNullable<SiteUsp["plan"]>, () => string> = {
    team: m.product_plan_team,
    business: m.product_plan_business,
  };

  const domain = $derived(findDomain(data.domain) ?? SITE_DOMAINS[0]);
  const chapter = $derived(chapterOf(domain));
  const Mock = $derived(MOCKS[chapter.id]);
  const next = $derived(SITE_DOMAINS[(SITE_DOMAINS.indexOf(domain) + 1) % SITE_DOMAINS.length]);
  const nextHref = $derived(domainHref(next));
  const all = pageExists(PRODUCT_PAGE) ? pathOf(PRODUCT_PAGE, {}) : null;
  const pricing = pageExists(PRICING_PAGE) ? pathOf(PRICING_PAGE, {}) : null;

  // The point the reader is on. Client navigation between domains keeps this component, so the
  // mark is held against its domain and reads as the first point on any other.
  let seen = $state({ domain: "", index: 0 });
  const current = $derived(seen.domain === domain.id ? seen.index : 0);

  const number = (index: number) => String(index + 1).padStart(2, "0");
</script>

<SiteMeta title={m.product_meta_title({ domain: domain.name() })} description={domain.lead()} />

<section class="relative overflow-hidden">
  <div class="mx-auto max-w-6xl px-4 pt-24 sm:px-6 sm:pt-36">
    <p class="flex items-center gap-2 text-[13px] text-text-secondary">
      <span class="grid size-6 place-items-center rounded-md border bg-surface">
        <domain.icon class="size-3.5" aria-hidden="true" />
      </span>
      {domain.name()}
    </p>
    <h1
      class="mt-6 max-w-4xl text-[40px] leading-[1.04] font-medium tracking-[-0.035em] text-balance sm:text-[64px]"
    >
      {domain.heading()}
    </h1>
    <p class="mt-6 max-w-xl text-[17px] text-text-secondary">{domain.lead()}</p>
  </div>

  <div class="relative mt-16 sm:mt-20">
    <div
      class="pointer-events-none absolute inset-x-0 top-1/3 bottom-0 bg-[linear-gradient(to_bottom,transparent,var(--surface-subtle)_60%,var(--surface-subtle))]"
      aria-hidden="true"
    ></div>
    <figure
      class="relative mx-auto max-w-6xl px-4 pb-20 sm:px-6"
      aria-label={chapter.label()}
      {@attach reveal()}
    >
      <Mock />
    </figure>
  </div>
</section>

<section class="border-t" aria-labelledby="points-heading">
  <div
    class="mx-auto grid max-w-6xl gap-10 px-4 py-24 sm:px-6 sm:py-32 md:grid-cols-[240px_1fr] md:gap-16"
  >
    <div>
      <h2
        id="points-heading"
        class="font-mono text-[11px] tracking-wider text-text-secondary uppercase"
      >
        {m.product_points_label()}
      </h2>
      <!-- The rail: where the reader is among the points, and a way to jump to any of them. -->
      <nav aria-label={m.product_points_nav()} class="sticky top-28 mt-6 hidden md:block">
        <ol class="relative space-y-1 border-l">
          {#each domain.points as point, index (point.id)}
            <li>
              <a
                href="#{point.id}"
                aria-current={current === index ? "location" : undefined}
                class="-ml-px flex gap-3 border-l py-1.5 pl-4 text-[13px] transition-colors {current ===
                index
                  ? 'border-foreground text-foreground'
                  : 'border-transparent text-text-secondary hover:text-foreground'}"
              >
                <span class="font-mono text-[11px] leading-5">{number(index)}</span>
                {point.title()}
              </a>
            </li>
          {/each}
        </ol>
      </nav>
    </div>

    <ol>
      {#each domain.points as point, index (point.id)}
        <li
          id={point.id}
          class="scroll-mt-28 border-t py-16 first:border-t-0 first:pt-0 sm:py-24"
          {@attach spotlight(() => (seen = { domain: domain.id, index }))}
        >
          <div {@attach reveal()}>
            <p class="font-mono text-[11px] tracking-wider text-text-secondary">
              {number(index)}
            </p>
            <h3
              class="mt-5 max-w-2xl text-[28px] leading-[1.1] font-medium tracking-[-0.025em] sm:text-[40px]"
            >
              {point.title()}
            </h3>
            <p class="mt-5 max-w-xl text-[17px] leading-relaxed text-text-secondary">
              {point.body()}
            </p>
            {#if point.plan}
              {@const plan = PLANS[point.plan]()}
              <p class="mt-6">
                {#if pricing}
                  <a href={pricing}><Badge variant="outline">{plan}</Badge></a>
                {:else}
                  <Badge variant="outline">{plan}</Badge>
                {/if}
              </p>
            {/if}
          </div>
        </li>
      {/each}
    </ol>
  </div>
</section>

<section class="border-t">
  <div class="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-8 px-4 py-20 sm:px-6">
    {#if nextHref}
      <a href={nextHref} class="group block" {@attach reveal()}>
        <span class="font-mono text-[11px] tracking-wider text-text-secondary uppercase"
          >{m.product_next()}</span
        >
        <span
          class="mt-3 flex items-center gap-3 text-[28px] font-medium tracking-[-0.025em] sm:text-[40px]"
        >
          <next.icon class="size-6 text-text-secondary" aria-hidden="true" />
          {next.name()}
          <ArrowRightIcon
            class="size-6 text-text-secondary transition-transform group-hover:translate-x-1"
            aria-hidden="true"
          />
        </span>
        <span class="mt-2 block text-[15px] text-text-secondary">{next.headline()}</span>
      </a>
    {/if}
    {#if all}
      <a href={all} class="text-[13px] text-text-secondary hover:text-foreground"
        >{m.product_all()}</a
      >
    {/if}
  </div>
</section>
