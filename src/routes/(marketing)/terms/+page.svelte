<!-- src/routes/(marketing)/terms/+page.svelte -->
<svelte:head>
  <title>Terms of Service — Calyphant</title>
  <meta name="description" content="Calyphant's terms of service — what you can and can't do, and what we promise you." />
</svelte:head>

<section class="py-20 px-5 sm:px-8">
  <div class="max-w-2xl mx-auto">
    <div class="mb-12">
      <span class="text-[11px] font-semibold text-text-muted uppercase tracking-widest block mb-3">Legal</span>
      <h1 class="text-4xl font-bold text-text-primary tracking-tight mb-3" style="font-family: var(--font-mono)">Terms of Service</h1>
      <p class="text-text-muted text-sm">Last updated: January 2025</p>
    </div>

    <div class="flex flex-col gap-10">
      <div>
        <p class="text-text-secondary leading-relaxed mb-4">
          These terms cover your use of Calyphant. By creating an account, you agree to them. We try to keep this readable — if anything is unclear, email <a href="mailto:hello@calyphant.com" class="text-brand hover:underline">hello@calyphant.com</a>.
        </p>
      </div>

      {#each [
        {
          heading: "The service",
          items: [
            "Calyphant is a web-based PostgreSQL database management platform.",
            "We provide tools to browse, edit, and monitor your databases, manage schema migrations, and collaborate with your team.",
            "The service requires an active internet connection and a supported browser (Chrome, Firefox, Safari, Edge — all modern versions).",
            "We offer a free plan and paid plans as described on our pricing page.",
          ],
        },
        {
          heading: "Your account",
          items: [
            "You must be 16 or older to create an account.",
            "You're responsible for keeping your login credentials secure. Use a strong password and enable any 2FA we offer.",
            "You are responsible for everything that happens under your account. If you suspect unauthorized access, contact us immediately.",
            "You may not share accounts between multiple people — each person should have their own.",
          ],
        },
        {
          heading: "Acceptable use",
          items: [
            "Use Calyphant for lawful purposes only.",
            "Do not attempt to access databases you do not have permission to access.",
            "Do not use the service to store or process data that violates applicable laws (GDPR, NDPR, etc.).",
            "Do not attempt to reverse-engineer, scrape, or abuse the platform's API beyond normal usage.",
            "Do not use the AI features to generate content that violates our acceptable use policy.",
          ],
        },
        {
          heading: "Your data",
          items: [
            "You own your data. We do not claim any rights to the data in your databases or workspace.",
            "You grant us a limited license to process your data only as necessary to provide the service.",
            "You are responsible for ensuring you have the right to connect the databases you connect.",
            "You are responsible for compliance with data protection laws governing the data you store.",
          ],
        },
        {
          heading: "Payments and billing",
          items: [
            "Paid plans are billed monthly. Payments are processed by Flutterwave.",
            "All prices are displayed on our pricing page. We'll notify you of price changes at least 30 days in advance.",
            "Refunds are handled case by case — contact us within 7 days of a charge if you have an issue.",
            "If your payment fails, we'll notify you and give you 7 days to update your payment method before downgrading your account.",
          ],
        },
        {
          heading: "Service availability",
          items: [
            "We aim for 99.5% uptime but do not provide a formal SLA on non-enterprise plans.",
            "We perform maintenance occasionally, usually announced in advance. Emergency maintenance may happen without notice.",
            "We are not responsible for downtime caused by third-party services (your database provider, Flutterwave, etc.).",
          ],
        },
        {
          heading: "Termination",
          items: [
            "You can delete your account at any time from your settings. Your data will be deleted within 30 days.",
            "We reserve the right to suspend or terminate accounts that violate these terms, with notice where practical.",
            "If we shut down the service, we'll give at least 60 days notice and provide a data export.",
          ],
        },
        {
          heading: "Liability",
          items: [
            "Calyphant is provided 'as is'. We are not liable for any data loss, business interruption, or other damages arising from use of the service.",
            "Always maintain your own backups of critical databases, independent of Calyphant's backup feature.",
            "Our total liability to you is limited to the amount you paid us in the last 12 months.",
          ],
        },
        {
          heading: "Changes",
          items: [
            "We may update these terms from time to time. Material changes will be communicated by email at least 14 days in advance.",
            "Continued use of the service after that date means you accept the new terms.",
          ],
        },
      ] as section (section.heading)}
        <div>
          <h2 class="text-xl font-semibold text-text-primary mb-4" style="font-family: var(--font-mono)">{section.heading}</h2>
          <ul class="flex flex-col gap-3">
            {#each section.items as item (item)}
              <li class="flex items-start gap-3">
                <span class="w-1.5 h-1.5 rounded-full bg-brand mt-2 shrink-0"></span>
                <p class="text-sm text-text-secondary leading-relaxed">{item}</p>
              </li>
            {/each}
          </ul>
        </div>
      {/each}

      <div class="border-t border-border pt-8">
        <p class="text-sm text-text-muted">
          Questions? Email <a href="mailto:hello@calyphant.com" class="text-brand hover:underline">hello@calyphant.com</a>.
        </p>
      </div>
    </div>
  </div>
</section>