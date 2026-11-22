<script lang="ts">
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import CheckIcon from "@lucide/svelte/icons/check";
  import XIcon from "@lucide/svelte/icons/x";
  import * as Accordion from "#lib/components/ui/accordion/index.ts";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import {
    domainHref,
    SECURITY_DOMAIN,
    SIGN_IN,
    SIGN_UP,
    SITE_CHAPTERS,
    SITE_SECURITY,
  } from "#lib/features/site/domains.ts";
  import Figure from "#lib/features/site/Figure.svelte";
  import AnswersMock from "#lib/features/site/mocks/AnswersMock.svelte";
  import ChangesMock from "#lib/features/site/mocks/ChangesMock.svelte";
  import HeroMock from "#lib/features/site/mocks/HeroMock.svelte";
  import KeepingMock from "#lib/features/site/mocks/KeepingMock.svelte";
  import StructureMock from "#lib/features/site/mocks/StructureMock.svelte";
  import { reveal } from "#lib/features/site/reveal.ts";
  import { initials, SITE_REVIEWS } from "#lib/features/site/reviews.ts";
  import SiteMeta from "#lib/features/site/SiteMeta.svelte";
  import { m } from "#paraglide/messages.js";

  // A domain's "more" link and the sign-in calls appear once their pages exist (F1, no 404s).
  const link = (route: Parameters<typeof pageExists>[0]) =>
    pageExists(route) ? pathOf(route, {}) : null;
  const signIn = link(SIGN_IN);
  const signUp = link(SIGN_UP);
  const securityHref = domainHref(SECURITY_DOMAIN);

  const MOCKS = {
    structure: StructureMock,
    changes: ChangesMock,
    answers: AnswersMock,
    keeping: KeepingMock,
  } as const;

  // The hosts the connection test recognises by name (connections.md, "Cloud Providers").
  const PROVIDERS = [
    "Neon",
    "Supabase",
    "Railway",
    "Render",
    "Amazon RDS",
    "Google Cloud SQL",
    "Azure",
    "Aiven",
  ];

  const FIGURES = [
    { kind: "preview", title: m.home_fig_preview_title, body: m.home_fig_preview_body },
    { kind: "reverse", title: m.home_fig_reverse_title, body: m.home_fig_reverse_body },
    { kind: "private", title: m.home_fig_private_title, body: m.home_fig_private_body },
  ] as const;

  const PROBLEMS = [
    m.home_problem_1,
    m.home_problem_2,
    m.home_problem_3,
    m.home_problem_4,
    m.home_problem_5,
  ];
  const FIXES = [m.home_fix_1, m.home_fix_2, m.home_fix_3, m.home_fix_4, m.home_fix_5];

  const STEPS = [
    {
      title: m.home_step_1_title,
      body: m.home_step_1_body,
      example: "postgresql://user:pass@db.neon.tech/app",
    },
    { title: m.home_step_2_title, body: m.home_step_2_body, example: null },
    { title: m.home_step_3_title, body: m.home_step_3_body, example: null },
  ];

  const FAQ = [
    { id: "postgres", q: m.home_faq_postgres_q, a: m.home_faq_postgres_a },
    { id: "safe", q: m.home_faq_safe_q, a: m.home_faq_safe_a },
    { id: "hosts", q: m.home_faq_hosts_q, a: m.home_faq_hosts_a },
    { id: "limits", q: m.home_faq_limits_q, a: m.home_faq_limits_a },
    { id: "card", q: m.home_faq_card_q, a: m.home_faq_card_a },
    { id: "install", q: m.home_faq_install_q, a: m.home_faq_install_a },
  ];
</script>

<SiteMeta title={m.home_title()} description={m.home_description()} />

<!-- Hero: the promise on the left, then the console itself. -->
<section class="relative overflow-hidden">
  <div class="mx-auto max-w-6xl px-4 pt-24 sm:px-6 sm:pt-36">
    <h1
      class="max-w-4xl text-[40px] leading-[1.04] font-medium tracking-[-0.035em] text-balance sm:text-[64px]"
    >
      {m.home_heading()}
    </h1>
    <div class="mt-6 flex flex-wrap items-end justify-between gap-6">
      <p class="max-w-xl text-[17px] text-text-secondary">{m.home_lead()}</p>
      <a
        href="#security"
        class="group inline-flex items-center gap-1.5 text-[13px] text-text-secondary hover:text-foreground"
      >
        {m.home_hero_aside()}
        <ArrowRightIcon
          class="size-3.5 transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </a>
    </div>
    {#if signUp || signIn}
      <div class="mt-8 flex flex-wrap gap-3">
        {#if signUp}<Button href={signUp} class="rounded-full px-4">{m.site_get_started()}</Button
          >{/if}
        {#if signIn}
          <Button href={signIn} variant="outline" class="rounded-full px-4"
            >{m.site_sign_in()}</Button
          >
        {/if}
      </div>
    {/if}
  </div>

  <div class="relative mt-16 sm:mt-20">
    <!-- A band of light behind the lower half of the window, as if it sat on a lit surface. -->
    <div
      class="pointer-events-none absolute inset-x-0 top-1/3 bottom-0 bg-[linear-gradient(to_bottom,transparent,var(--surface-subtle)_60%,var(--surface-subtle))]"
      aria-hidden="true"
    ></div>
    <figure
      class="relative mx-auto max-w-[1280px] px-4 pb-20 sm:px-6"
      aria-label={m.home_hero_label()}
      {@attach reveal()}
    >
      <HeroMock />
    </figure>
  </div>
</section>

<!-- The hosts it works with, as plain names. -->
<section class="border-y">
  <div class="mx-auto max-w-6xl px-4 py-12 sm:px-6">
    <ul class="flex flex-wrap items-center justify-between gap-x-10 gap-y-6">
      {#each PROVIDERS as provider (provider)}
        <li class="text-[15px] font-semibold tracking-tight whitespace-nowrap text-text-secondary">
          {provider}
        </li>
      {/each}
    </ul>
    <p class="mt-8 font-mono text-[11px] tracking-wider text-text-secondary uppercase">
      {m.home_providers()}
    </p>
  </div>
</section>

<!-- The statement, then three figures for the ideas under every part. -->
<section>
  <div class="mx-auto max-w-6xl px-4 py-28 sm:px-6">
    <h2
      class="max-w-4xl text-[28px] leading-[1.15] font-medium tracking-[-0.025em] sm:text-[40px]"
      {@attach reveal()}
    >
      {m.home_statement_lead()}
      <span class="text-text-secondary">{m.home_statement_rest()}</span>
    </h2>
    <ol class="mt-20 grid sm:grid-cols-3 sm:divide-x">
      {#each FIGURES as figure, index (figure.kind)}
        <li class="py-6 sm:px-8 sm:first:pl-0 sm:last:pr-0" {@attach reveal(index * 100)}>
          <p class="font-mono text-[11px] tracking-wider text-text-secondary uppercase">
            {m.home_fig({ n: `0.${index + 1}` })}
          </p>
          <Figure kind={figure.kind} />
          <h3 class="mt-6 text-[15px] font-medium">{figure.title()}</h3>
          <p class="mt-2 text-[14px] text-text-secondary">{figure.body()}</p>
        </li>
      {/each}
    </ol>
  </div>
</section>

<!-- Before and after: the week without a system, then the same week with one. -->
<section class="border-t">
  <div class="mx-auto grid max-w-6xl gap-16 px-4 py-24 sm:px-6 sm:py-32 md:grid-cols-2">
    <div {@attach reveal()}>
      <p class="font-mono text-[11px] tracking-wider text-text-secondary uppercase">
        {m.home_problem_eyebrow()}
      </p>
      <h2 class="mt-4 text-[28px] leading-[1.1] font-medium tracking-[-0.025em] sm:text-[32px]">
        {m.home_problem_heading()}
      </h2>
      <ul class="site-stagger mt-10 space-y-5">
        {#each PROBLEMS as problem, index (index)}
          <li class="flex gap-3 text-[15px] text-text-secondary" style:--i={index}>
            <XIcon class="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            {problem()}
          </li>
        {/each}
      </ul>
    </div>
    <div {@attach reveal(120)}>
      <p class="font-mono text-[11px] tracking-wider text-text-secondary uppercase">
        {m.home_fix_eyebrow()}
      </p>
      <h2 class="mt-4 text-[28px] leading-[1.1] font-medium tracking-[-0.025em] sm:text-[32px]">
        {m.home_fix_heading()}
      </h2>
      <ul class="site-stagger mt-10 space-y-5">
        {#each FIXES as fix, index (index)}
          <li class="flex gap-3 text-[15px]" style:--i={index}>
            <CheckIcon class="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            {fix()}
          </li>
        {/each}
      </ul>
    </div>
  </div>
</section>

<!-- The product, two domains to a chapter, in the agreed sequence. -->
{#each SITE_CHAPTERS as chapter (chapter.id)}
  {@const Mock = MOCKS[chapter.id]}
  <section id={chapter.id} class="scroll-mt-16 border-t">
    <div class="mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32">
      <div class="grid gap-6 md:grid-cols-2 md:gap-16" {@attach reveal()}>
        <h2
          class="max-w-md text-[36px] leading-[1.05] font-medium tracking-[-0.03em] sm:text-[48px]"
        >
          {chapter.title()}
        </h2>
        <p class="text-[18px] leading-relaxed text-text-secondary sm:text-[20px]">
          {chapter.body()}
        </p>
      </div>

      <!-- The mock sits on a lit stage that fades out at its edges, so it reads as a window
           into the product rather than a card on the page. -->
      <figure
        class="relative mt-16 rounded-2xl border bg-[radial-gradient(ellipse_80%_70%_at_50%_0%,var(--surface-subtle),transparent)] p-4 sm:p-10"
        aria-label={chapter.label()}
        {@attach reveal(80)}
      >
        <Mock />
      </figure>

      <div class="mt-14 grid gap-6 border-t pt-8 md:grid-cols-2 md:gap-16">
        <p class="text-[13px] text-text-secondary">{m.home_features()}</p>
        <ul class="grid gap-8 sm:grid-cols-2 sm:divide-x">
          {#each chapter.domains as domain (domain.id)}
            {@const href = domainHref(domain)}
            <li class="sm:px-6 sm:first:pl-0" {@attach reveal(120)}>
              <h3 class="flex items-center gap-1.5 text-[14px] font-medium">
                <domain.icon class="size-3.5 text-text-secondary" aria-hidden="true" />
                {#if href}
                  <a
                    {href}
                    aria-label={m.home_learn_more({ domain: domain.name() })}
                    class="group inline-flex items-center gap-1 hover:underline"
                  >
                    {domain.name()}
                    <PlusIcon class="size-3 text-text-secondary" aria-hidden="true" />
                  </a>
                {:else}
                  {domain.name()}
                {/if}
              </h3>
              <p class="mt-2 text-[14px] font-medium">{domain.headline()}</p>
              <p class="mt-1 text-[13px] text-text-secondary">{domain.body()}</p>
            </li>
          {/each}
        </ul>
      </div>
    </div>
  </section>
{/each}

<!-- Three steps from nothing to working. -->
<section class="border-t">
  <div class="mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32">
    <div class="grid gap-6 md:grid-cols-2 md:gap-16" {@attach reveal()}>
      <div>
        <p class="font-mono text-[11px] tracking-wider text-text-secondary uppercase">
          {m.home_steps_eyebrow()}
        </p>
        <h2
          class="mt-4 max-w-md text-[36px] leading-[1.05] font-medium tracking-[-0.03em] sm:text-[48px]"
        >
          {m.home_steps_heading()}
        </h2>
      </div>
    </div>
    <ol class="site-stagger mt-16 grid gap-4 md:grid-cols-3" {@attach reveal(80)}>
      {#each STEPS as step, index (index)}
        <li class="flex flex-col rounded-xl border bg-surface p-6" style:--i={index * 2}>
          <span
            class="grid size-7 place-items-center rounded-full border font-mono text-[12px] text-text-secondary"
            >{index + 1}</span
          >
          <h3 class="mt-6 text-[15px] font-medium">{step.title()}</h3>
          <p class="mt-2 text-[13px] leading-relaxed text-text-secondary">{step.body()}</p>
          {#if step.example}
            <code
              class="mt-5 block truncate rounded-md border bg-surface-subtle px-3 py-2 font-mono text-[12px]"
              >{step.example}</code
            >
          {/if}
        </li>
      {/each}
    </ol>
  </div>
</section>

<!-- Security runs through every chapter, so it closes the tour rather than joining it. -->
<section id="security" class="scroll-mt-16 border-t">
  <div class="mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32">
    <div class="grid gap-6 md:grid-cols-2 md:gap-16" {@attach reveal()}>
      <h2 class="max-w-md text-[36px] leading-[1.05] font-medium tracking-[-0.03em] sm:text-[48px]">
        {m.home_security_heading()}
      </h2>
      <div>
        <p class="text-[18px] leading-relaxed text-text-secondary sm:text-[20px]">
          {m.home_security_lead()}
        </p>
        {#if securityHref}
          <a
            href={securityHref}
            class="group mt-6 inline-flex items-center gap-1.5 text-[13px] text-text-secondary hover:text-foreground"
          >
            {m.home_security_more()}
            <ArrowRightIcon
              class="size-3.5 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </a>
        {/if}
      </div>
    </div>
    <ul
      class="mt-16 grid overflow-hidden rounded-xl border bg-surface sm:grid-cols-2 lg:grid-cols-4"
    >
      {#each SITE_SECURITY as point, index (point.id)}
        <li
          class="border-b p-6 last:border-b-0 lg:border-r lg:border-b-0 lg:last:border-r-0 sm:[&:nth-child(odd)]:border-r"
          {@attach reveal(index * 80)}
        >
          <point.icon class="size-5 text-text-secondary" aria-hidden="true" />
          <h3 class="mt-8 text-[15px] font-medium">{point.title()}</h3>
          <p class="mt-2 text-[13px] leading-relaxed text-text-secondary">{point.body()}</p>
        </li>
      {/each}
    </ul>
  </div>
</section>

<!-- What customers said, in their own words. -->
<section class="border-t bg-surface-subtle">
  <div class="mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32">
    <div {@attach reveal()}>
      <p class="font-mono text-[11px] tracking-wider text-text-secondary uppercase">
        {m.home_reviews_eyebrow()}
      </p>
      <h2
        class="mt-4 max-w-xl text-[36px] leading-[1.05] font-medium tracking-[-0.03em] sm:text-[48px]"
      >
        {m.home_reviews_heading()}
      </h2>
    </div>
    <ul class="mt-16 grid gap-4 md:grid-cols-3">
      {#each SITE_REVIEWS as review, index (review.name)}
        <li {@attach reveal(index * 100)}>
          <figure lang="en" class="flex h-full flex-col rounded-xl border bg-surface p-6">
            <blockquote class="flex-1 text-[15px] leading-relaxed">
              <p>&ldquo;{review.quote}&rdquo;</p>
            </blockquote>
            <figcaption class="mt-8 flex items-center gap-3 border-t pt-5">
              <span
                class="grid size-9 shrink-0 place-items-center rounded-full border bg-surface-subtle font-mono text-[12px] font-medium"
                aria-hidden="true">{initials(review.name)}</span
              >
              <span>
                <span class="block text-[13px] font-medium">{review.name}</span>
                <span class="block text-[12px] text-text-secondary"
                  >{review.role}, {review.company}</span
                >
              </span>
            </figcaption>
          </figure>
        </li>
      {/each}
    </ul>
  </div>
</section>

<!-- The questions people ask before they connect anything. -->
<section id="faq" class="scroll-mt-16 border-t">
  <div
    class="mx-auto grid max-w-6xl gap-10 px-4 py-24 sm:px-6 sm:py-32 md:grid-cols-[1fr_1.4fr] md:gap-16"
  >
    <h2
      class="max-w-sm text-[36px] leading-[1.05] font-medium tracking-[-0.03em] sm:text-[48px]"
      {@attach reveal()}
    >
      {m.home_faq_heading()}
    </h2>
    <div {@attach reveal(80)}>
      <Accordion.Root type="single" class="border-t">
        {#each FAQ as item (item.id)}
          <Accordion.Item value={item.id} class="border-b">
            <Accordion.Trigger class="py-5 text-[15px] font-medium hover:no-underline">
              {item.q()}
            </Accordion.Trigger>
            <Accordion.Content class="pb-5 text-[14px] leading-relaxed text-text-secondary">
              {item.a()}
            </Accordion.Content>
          </Accordion.Item>
        {/each}
      </Accordion.Root>
    </div>
  </div>
</section>

<section class="border-t">
  <div class="mx-auto max-w-6xl px-4 py-32 text-center sm:px-6 sm:py-40" {@attach reveal()}>
    <h2
      class="mx-auto max-w-3xl text-[40px] leading-[1.05] font-medium tracking-[-0.035em] text-balance sm:text-[64px]"
    >
      {m.home_close_heading()}
    </h2>
    <p class="mx-auto mt-5 max-w-xl text-[17px] text-text-secondary">{m.home_close_lead()}</p>
    {#if signUp || signIn}
      <div class="mt-10 flex justify-center gap-3">
        {#if signUp}<Button href={signUp} class="rounded-full px-4">{m.site_get_started()}</Button
          >{/if}
        {#if signIn}
          <Button href={signIn} variant="outline" class="rounded-full px-4"
            >{m.site_sign_in()}</Button
          >
        {/if}
      </div>
    {/if}
  </div>
</section>
