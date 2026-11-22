<script lang="ts">
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import UndoIcon from "@lucide/svelte/icons/undo-2";
  import RiskBadge from "#lib/components/badges/RiskBadge.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { SIGN_UP, SITE_DOMAINS, SITE_SECURITY } from "#lib/features/site/domains.ts";
  import { reveal } from "#lib/features/site/reveal.ts";
  import { m } from "#paraglide/messages.js";

  // A domain's "more" link and the sign-up calls appear once their pages exist (F1, no 404s).
  const signUp = pageExists(SIGN_UP) ? pathOf(SIGN_UP, {}) : null;
  const domains = SITE_DOMAINS.map((domain, index) => ({
    ...domain,
    step: String(index + 1).padStart(2, "0"),
    href: pageExists(domain.route) ? pathOf(domain.route, {}) : null,
  }));
</script>

<svelte:head>
  <title>{m.home_title()}</title>
  <meta name="description" content={m.home_description()} />
</svelte:head>

<!-- Hero: the promise, then a still of the moment it is about. -->
<section class="relative overflow-hidden border-b">
  <div
    class="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,var(--brand-subtle),transparent)]"
    aria-hidden="true"
  ></div>
  <div
    class="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] [mask-image:linear-gradient(to_bottom,black,transparent_75%)] bg-[size:56px_56px] opacity-60"
    aria-hidden="true"
  ></div>

  <div class="relative mx-auto max-w-6xl px-4 pt-20 pb-16 sm:px-6 sm:pt-28">
    <div class="mx-auto max-w-3xl text-center">
      <p
        class="inline-flex items-center gap-2 rounded-full border bg-surface px-3 py-1 text-xs font-medium text-text-secondary shadow-xs"
      >
        <span class="size-1.5 rounded-full bg-brand" aria-hidden="true"></span>
        {m.home_eyebrow()}
      </p>
      <h1
        class="mt-6 text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl"
      >
        {m.home_heading()}
      </h1>
      <p class="mx-auto mt-6 max-w-2xl text-base text-pretty text-text-secondary sm:text-lg">
        {m.home_lead()}
      </p>
      <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
        {#if signUp}
          <Button href={signUp} size="lg">{m.site_get_started()}</Button>
        {/if}
        <Button href="#product" variant="outline" size="lg">
          {m.home_cta_tour()}
          <ArrowRightIcon aria-hidden="true" />
        </Button>
      </div>
    </div>

    <figure
      class="mx-auto mt-16 max-w-2xl rounded-xl border bg-surface p-1.5 shadow-[var(--elevation-xl)]"
      aria-label={m.home_demo_label()}
    >
      <div class="rounded-lg border bg-background" aria-hidden="true">
        <div class="flex items-center gap-1.5 border-b px-3 py-2.5">
          <span class="size-2.5 rounded-full bg-border-strong"></span>
          <span class="size-2.5 rounded-full bg-border-strong"></span>
          <span class="size-2.5 rounded-full bg-border-strong"></span>
        </div>
        <div class="space-y-4 p-5 text-left">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <p class="font-medium">{m.home_demo_title()}</p>
            <RiskBadge level="destructive" />
          </div>
          <pre
            class="overflow-x-auto rounded-md border bg-surface-subtle px-3 py-2.5 font-mono text-[13px] leading-relaxed"><span
              class="text-text-secondary">ALTER TABLE</span
            > users
  <span class="text-text-secondary">DROP COLUMN</span> legacy_email;</pre>
          <p class="text-sm text-text-secondary">{m.home_demo_reach()}</p>
          <div class="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
            {m.home_demo_note()}
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <UndoIcon class="size-3.5" />
              {m.home_demo_tracked()}
            </span>
            <span class="flex gap-2">
              <span class="rounded-md border px-3 py-1.5 text-sm font-medium">
                {m.home_demo_cancel()}
              </span>
              <!-- Still waiting on the typed name, so tinted rather than filled. -->
              <span
                class="rounded-md border border-error-border bg-error-subtle px-3 py-1.5 text-sm font-medium text-foreground"
              >
                {m.home_demo_confirm()}
              </span>
            </span>
          </div>
        </div>
      </div>
    </figure>
  </div>
</section>

<!-- The product, one domain after another, in the order a database meets them. -->
<section id="product" class="scroll-mt-14 border-b">
  <div class="mx-auto grid max-w-6xl gap-12 px-4 py-24 sm:px-6 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
    <div class="lg:sticky lg:top-28 lg:self-start">
      <p class="text-sm font-medium text-primary">{m.home_product_eyebrow()}</p>
      <h2 class="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
        {m.home_product_heading()}
      </h2>
      <p class="mt-4 text-text-secondary">{m.home_product_lead()}</p>
    </div>

    <ol class="divide-y border-y">
      {#each domains as domain (domain.id)}
        <li {@attach reveal()} class="group grid grid-cols-[auto_1fr] gap-x-5 py-8">
          <span class="pt-0.5 font-mono text-xs text-muted-foreground tabular-nums"
            >{domain.step}</span
          >
          <div>
            <p class="flex items-center gap-2 text-sm font-medium text-text-secondary">
              <domain.icon class="size-4 text-brand" aria-hidden="true" />
              {domain.name()}
            </p>
            <h3 class="mt-2 text-xl font-semibold tracking-tight">{domain.headline()}</h3>
            <p class="mt-2 max-w-prose text-text-secondary">{domain.body()}</p>
            {#if domain.href}
              <a
                href={domain.href}
                class="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                {m.home_learn_more({ domain: domain.name() })}
                <ArrowRightIcon
                  class="size-3.5 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </a>
            {/if}
          </div>
        </li>
      {/each}
    </ol>
  </div>
</section>

<!-- Security runs through every domain, so it closes the tour rather than joining it. -->
<section id="security" class="scroll-mt-14 border-b bg-surface-subtle">
  <div class="mx-auto max-w-6xl px-4 py-24 sm:px-6">
    <div class="max-w-2xl" {@attach reveal()}>
      <p class="text-sm font-medium text-primary">{m.home_security_eyebrow()}</p>
      <h2 class="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
        {m.home_security_heading()}
      </h2>
      <p class="mt-4 text-text-secondary">{m.home_security_lead()}</p>
    </div>
    <ul class="mt-12 grid gap-4 sm:grid-cols-2">
      {#each SITE_SECURITY as point, index (point.id)}
        <li {@attach reveal(index * 80)} class="rounded-xl border bg-surface p-6 shadow-xs">
          <point.icon class="size-5 text-brand" aria-hidden="true" />
          <h3 class="mt-4 font-semibold tracking-tight">{point.title()}</h3>
          <p class="mt-2 text-sm text-text-secondary">{point.body()}</p>
        </li>
      {/each}
    </ul>
  </div>
</section>

<section>
  <div class="mx-auto max-w-6xl px-4 py-24 text-center sm:px-6" {@attach reveal()}>
    <h2 class="text-3xl font-semibold tracking-tight sm:text-4xl">{m.home_close_heading()}</h2>
    <p class="mx-auto mt-4 max-w-xl text-text-secondary">{m.home_close_lead()}</p>
    {#if signUp}
      <div class="mt-8">
        <Button href={signUp} size="lg">{m.site_get_started()}</Button>
      </div>
    {/if}
  </div>
</section>
