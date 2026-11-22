<script lang="ts">
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import SiteMeta from "../SiteMeta.svelte";
  import type { LegalDoc } from "./legal.ts";

  let {
    docs,
    title,
    description,
  }: { docs: Record<"en" | "de", LegalDoc>; title: string; description: string } = $props();

  const locale = getLocale();
  const doc = $derived(docs[locale]);
  const updated = $derived(
    new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
      new Date(`${doc.updated}-01T00:00:00Z`)
    )
  );
</script>

<SiteMeta title={m.legal_meta_title({ page: title })} {description} />

<div class="mx-auto max-w-6xl px-4 pt-20 pb-28 sm:px-6 sm:pt-28">
  <p class="font-mono text-[11px] tracking-wider text-text-secondary uppercase">
    {m.legal_eyebrow()}
  </p>
  <h1 class="mt-4 text-[40px] leading-[1.05] font-medium tracking-[-0.035em] sm:text-[56px]">
    {title}
  </h1>
  <p class="mt-4 text-[13px] text-text-secondary">{m.legal_updated({ date: updated })}</p>

  <div class="mt-14 grid gap-12 border-t pt-12 md:grid-cols-[200px_1fr] md:gap-16">
    <!-- The contents stay in view while the reader scrolls a long document. -->
    <nav aria-label={m.legal_contents()} class="hidden md:block">
      <ol class="sticky top-24 space-y-2.5 text-[13px]">
        {#each doc.sections as section (section.id)}
          <li>
            <a href="#{section.id}" class="text-text-secondary hover:text-foreground"
              >{section.heading}</a
            >
          </li>
        {/each}
      </ol>
    </nav>

    <div class="max-w-2xl">
      <p class="text-[17px] leading-relaxed">{doc.intro}</p>
      <p class="mt-4 text-[15px] text-text-secondary">
        {m.legal_questions()}
        <a href="mailto:{doc.email}" class="text-foreground underline underline-offset-4"
          >{doc.email}</a
        >
      </p>

      {#each doc.sections as section (section.id)}
        <section id={section.id} class="mt-14 scroll-mt-24">
          <h2 class="text-[20px] font-medium tracking-[-0.015em]">{section.heading}</h2>
          <ul class="mt-5 space-y-3 text-[15px] leading-relaxed text-text-secondary">
            {#each section.items as item, index (index)}
              <li class="flex gap-3">
                <span
                  class="mt-2.5 size-1 shrink-0 rounded-full bg-text-secondary"
                  aria-hidden="true"
                ></span>
                <span>
                  {#if typeof item === "string"}
                    {item}
                  {:else}
                    <strong class="font-medium text-foreground">{item.term}:</strong>
                    {item.text}
                  {/if}
                </span>
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>
  </div>
</div>
