<script lang="ts">
  import { page } from "$app/state";
  import ogHomeDe from "#lib/assets/og-home-de.png";
  import ogHomeEn from "#lib/assets/og-home-en.png";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  // Title, description and the share tags for a public page. Without Open Graph tags a link
  // preview falls back to scraping the page, and the first text in the head is the theme
  // script, so its code showed up as the preview text. These tags give every preview surface
  // (chat apps, social sites, search) the words and the image to use instead.
  let { title, description }: { title: string; description: string } = $props();

  const IMAGES: Record<string, string> = { en: ogHomeEn, de: ogHomeDe };
  // Open Graph names a locale as language_TERRITORY.
  const OG_LOCALES: Record<string, string> = { en: "en_US", de: "de_DE" };
  const locale = $derived(getLocale());
  // Share surfaces fetch the image themselves, so every URL here is absolute.
  const url = $derived(`${page.url.origin}${page.url.pathname}`);
  const image = $derived(`${page.url.origin}${IMAGES[locale] ?? ogHomeEn}`);
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={description} />
  <link rel="canonical" href={url} />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content={m.app_name()} />
  <meta property="og:title" content={title} />
  <meta property="og:description" content={description} />
  <meta property="og:url" content={url} />
  <meta property="og:locale" content={OG_LOCALES[locale] ?? "en_US"} />
  <meta property="og:image" content={image} />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content={title} />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content={title} />
  <meta name="twitter:description" content={description} />
  <meta name="twitter:image" content={image} />
</svelte:head>
