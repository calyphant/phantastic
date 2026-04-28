<svelte:head>
  <title>Calyphant — The Workspace for PostgreSQL</title>
  <meta name="description" content="Stop juggling terminals, admin panels, and spreadsheets. Calyphant is the workspace where your team manages schemas, queries data, tracks migrations, and ships with confidence — all from one place." />
</svelte:head>

<!-- ═══════════════════════════════════════════════════════════════
     HERO — Why this exists
     ═══════════════════════════════════════════════════════════════ -->
<section class="hero">
  <div class="mkt-container">
    <div class="hero-grid">
      <div class="hero-content">
        <p class="mkt-eyebrow">The workspace for PostgreSQL</p>
        <h1 class="mkt-h1">One place for your entire database workflow</h1>
        <p class="mkt-lead">
          You shouldn't need six different tools to manage one database.
          Calyphant replaces the mess of terminals, admin panels, and shared spreadsheets
          with a single workspace your whole team can use.
        </p>
        <div class="hero-ctas">
          <a href="/register" class="btn btn-primary btn-lg">Start for free</a>
          <a href="#how-it-works" class="btn btn-secondary btn-lg">See how it works</a>
        </div>
      </div>

      <div class="hero-visual">
        <div class="mock-window">
          <div class="mock-titlebar">
            <span class="mock-dot mock-dot-r"></span>
            <span class="mock-dot mock-dot-y"></span>
            <span class="mock-dot mock-dot-g"></span>
          </div>
          <div class="mock-body">
            <div class="mock-sidebar">
              <div class="mock-sidebar-item active">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
                Overview
              </div>
              <div class="mock-sidebar-item">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v18M3 12h18"/></svg>
                Schema
              </div>
              <div class="mock-sidebar-item">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="9" x2="9" y2="21"/></svg>
                Data
              </div>
              <div class="mock-sidebar-item">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>
                Migrations
              </div>
              <div class="mock-sidebar-item">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                Monitoring
              </div>
              <div class="mock-sidebar-item">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
                Backups
              </div>
            </div>
            <div class="mock-main">
              <table class="mock-table">
                <thead>
                  <tr>
                    <th>id</th>
                    <th>name</th>
                    <th>email</th>
                    <th>status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>1</td>
                    <td>Ada Lovelace</td>
                    <td>ada@example.com</td>
                    <td><span class="mock-badge mock-badge-green">active</span></td>
                  </tr>
                  <tr>
                    <td>2</td>
                    <td>Grace Hopper</td>
                    <td>grace@example.com</td>
                    <td><span class="mock-badge mock-badge-green">active</span></td>
                  </tr>
                  <tr>
                    <td>3</td>
                    <td>Alan Turing</td>
                    <td>alan@example.com</td>
                    <td><span class="mock-badge mock-badge-blue">invited</span></td>
                  </tr>
                  <tr>
                    <td>4</td>
                    <td>Linus Torvalds</td>
                    <td>linus@example.com</td>
                    <td><span class="mock-badge mock-badge-green">active</span></td>
                  </tr>
                  <tr>
                    <td>5</td>
                    <td>Margaret Hamilton</td>
                    <td>margaret@example.com</td>
                    <td><span class="mock-badge mock-badge-green">active</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════════════════════════
     TRUST BAR — Works with PostgreSQL anywhere
     ═══════════════════════════════════════════════════════════════ -->
<section class="mkt-section-sm">
  <div class="mkt-container mkt-center">
    <p class="mkt-eyebrow">Works with PostgreSQL anywhere</p>
    <div class="providers-bar">
      <span class="provider-chip">Neon</span>
      <span class="provider-chip">Supabase</span>
      <span class="provider-chip">Railway</span>
      <span class="provider-chip">Render</span>
      <span class="provider-chip">AWS RDS</span>
      <span class="provider-chip">Google Cloud SQL</span>
      <span class="provider-chip">Azure</span>
      <span class="provider-chip">Self-hosted</span>
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════════════════════════
     FEATURES — How we solve it
     ═══════════════════════════════════════════════════════════════ -->
<section class="mkt-section" id="features">
  <div class="mkt-container mkt-center">
    <p class="mkt-eyebrow">Everything your database needs</p>
    <h2 class="mkt-h2">Built for how teams actually work</h2>
    <p class="mkt-lead">
      Every feature exists because a real workflow demanded it — not because a feature list needed padding.
    </p>

    <div class="feature-grid">
      <!-- Schema Editor -->
      <div class="feature-card">
        <div class="feature-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="9" x2="9" y2="21"/></svg>
        </div>
        <h3 class="mkt-h3">Schema editor</h3>
        <p>Design your database visually. See the exact SQL before it runs. Dangerous operations like dropping a table require confirmation — not just a button click.</p>
      </div>

      <!-- Data Browser -->
      <div class="feature-card">
        <div class="feature-icon green">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h18v18H3z"/><path d="M21 9H3"/><path d="M21 15H3"/><path d="M12 3v18"/></svg>
        </div>
        <h3 class="mkt-h3">Data browser</h3>
        <p>Browse and edit rows like a spreadsheet. If two people edit the same row, the second person sees exactly what changed before deciding how to proceed.</p>
      </div>

      <!-- Migrations -->
      <div class="feature-card">
        <div class="feature-icon purple">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>
        </div>
        <h3 class="mkt-h3">Migrations</h3>
        <p>Version-controlled schema changes with conflict detection. If two developers touch the same table in different migrations, you'll know before anything breaks.</p>
      </div>

      <!-- Backups -->
      <div class="feature-card">
        <div class="feature-icon amber">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        </div>
        <h3 class="mkt-h3">Backups that actually restore</h3>
        <p>Automated backups you can schedule. Before a restore touches your data, you see exactly which rows would conflict and choose what happens to each one.</p>
      </div>

      <!-- Monitoring -->
      <div class="feature-card">
        <div class="feature-icon info">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
        </div>
        <h3 class="mkt-h3">Monitoring</h3>
        <p>See what's slow before your users do. Slow queries, unused indexes, connection usage — with AI-powered recommendations for what to fix next.</p>
      </div>

      <!-- AI -->
      <div class="feature-card">
        <div class="feature-icon purple">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
        </div>
        <h3 class="mkt-h3">AI assistant</h3>
        <p>Describe what you want in plain English and get SQL you can review and run immediately. The AI already knows your schema — no context-setting required.</p>
      </div>
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════════════════════════
     HOW IT WORKS — Three steps
     ═══════════════════════════════════════════════════════════════ -->
<section class="mkt-section" id="how-it-works" style="background: var(--surface-subtle);">
  <div class="mkt-container mkt-center">
    <p class="mkt-eyebrow">How it works</p>
    <h2 class="mkt-h2">Up and running in minutes</h2>
    <p class="mkt-lead">No agents to install. No infrastructure to configure. Just connect and start.</p>

    <div class="steps-grid">
      <div class="step-card">
        <h3 class="mkt-h3">Connect your database</h3>
        <p>Paste your connection string. Calyphant detects your provider, tests the connection, and checks what permissions are available — all in seconds.</p>
      </div>
      <div class="step-card">
        <h3 class="mkt-h3">Start working immediately</h3>
        <p>Your schema, data, and performance stats are ready the moment you connect. Invite your team and everyone sees the same workspace.</p>
      </div>
      <div class="step-card">
        <h3 class="mkt-h3">Ship with confidence</h3>
        <p>Migrations are versioned, backups are automated, and every change is tracked. When something goes wrong, you'll know what happened and who did it.</p>
      </div>
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════════════════════════
     COLLABORATION — Why teams choose this
     ═══════════════════════════════════════════════════════════════ -->
<section class="mkt-section">
  <div class="mkt-container mkt-center">
    <p class="mkt-eyebrow">Built for teams</p>
    <h2 class="mkt-h2">Everyone on the same page — literally</h2>
    <p class="mkt-lead">
      When one person applies a migration, everyone sees it. When someone is editing a row,
      others know before they try. No more "who changed the schema?" in Slack.
    </p>

    <div class="feature-grid" style="margin-top: var(--space-10);">
      <div class="feature-card">
        <h3 class="mkt-h3">Real-time presence</h3>
        <p>See who's working on what right now. Row-level editing indicators prevent two people from overwriting each other's work.</p>
      </div>
      <div class="feature-card">
        <h3 class="mkt-h3">Role-based access</h3>
        <p>Owners, admins, editors, viewers — each role sees only what they should. Read-only connections disable write buttons before anything is attempted.</p>
      </div>
      <div class="feature-card">
        <h3 class="mkt-h3">Share links</h3>
        <p>Need to show a stakeholder the current state of a database? Generate a read-only share link. No account required. Revoke it anytime.</p>
      </div>
    </div>
  </div>
</section>

<!-- ═══════════════════════════════════════════════════════════════
     CTA — Close
     ═══════════════════════════════════════════════════════════════ -->
<section class="mkt-section">
  <div class="mkt-container">
    <div class="cta-section">
      <p class="mkt-eyebrow">Ready to start?</p>
      <h2 class="mkt-h2">Your database workflow starts here</h2>
      <p class="mkt-lead" style="margin: 0 auto var(--space-8);">
        Join developers who stopped juggling tools and started shipping.
        Free to start — no credit card required.
      </p>
      <div style="display: flex; gap: var(--space-3); justify-content: center; flex-wrap: wrap;">
        <a href="/register" class="btn btn-primary btn-lg">Create your workspace</a>
        <a href="/pricing" class="btn btn-secondary btn-lg">See pricing</a>
      </div>
    </div>
  </div>
</section>
