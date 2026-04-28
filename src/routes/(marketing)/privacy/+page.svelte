<svelte:head>
  <title>Privacy Policy — Calyphant</title>
  <meta name="description" content="How Calyphant handles your personal information and database connection data. We believe in transparency about what we collect and why." />
</svelte:head>

<div class="legal-page">
  <div class="mkt-container mkt-container-narrow">
    <h1>Privacy Policy</h1>
    <p class="legal-meta">Last updated: April 1, 2026</p>

    <div class="legal-body">
      <h2>1. What We Collect</h2>
      <p>We collect only what's needed to provide the Service:</p>
      <ul>
        <li><strong>Account information:</strong> Your email address, name (optional), and a hashed version of your password. We never store your password in readable form.</li>
        <li><strong>Database connection strings:</strong> Encrypted at rest using application-level encryption. The encryption key is stored separately from the database, so neither alone is sufficient to recover credentials.</li>
        <li><strong>Usage data:</strong> Query history, saved queries, migration records, and backup metadata — all tied to your workspace.</li>
        <li><strong>Payment information:</strong> Processed entirely by Flutterwave. We store your billing tier, currency preference, and transaction references — never your card details.</li>
      </ul>

      <h2>2. What We Don't Collect</h2>
      <ul>
        <li>We do not store the contents of your databases. We read and display data in real time; nothing is cached on our servers after your session ends.</li>
        <li>We do not sell, rent, or share your personal information with third parties for marketing purposes.</li>
        <li>We do not use tracking pixels, invasive analytics, or fingerprinting.</li>
      </ul>

      <h2>3. How We Use Your Information</h2>
      <p>Your information is used to:</p>
      <ul>
        <li>Authenticate your identity and manage your session.</li>
        <li>Connect to your databases using the credentials you provide.</li>
        <li>Deliver workspace features: queries, migrations, backups, monitoring.</li>
        <li>Send transactional emails: verification, password resets, billing confirmations, backup status notifications.</li>
        <li>Enforce usage limits and prevent abuse.</li>
      </ul>

      <h2>4. How We Protect Your Information</h2>
      <ul>
        <li><strong>Passwords</strong> are hashed using Argon2id, a memory-hard algorithm designed to resist brute-force attacks.</li>
        <li><strong>Connection strings</strong> are encrypted with application-level encryption. The keys are rotated periodically, and old connections are re-encrypted in the background.</li>
        <li><strong>API keys</strong> are hashed with SHA-256. The raw key is shown once at creation and never stored.</li>
        <li><strong>Sessions</strong> use short-lived access tokens (60 minutes) and longer-lived refresh tokens (30 days), both transmitted over HTTPS only.</li>
        <li><strong>Backups</strong> are stored in encrypted cloud storage (Cloudflare R2) and are accessible only to your workspace.</li>
      </ul>

      <h2>5. Data Retention</h2>
      <ul>
        <li><strong>Unverified accounts</strong> are stored temporarily (up to 24 hours) and automatically purged if not verified.</li>
        <li><strong>Notification history</strong> is retained for 30 days after being marked as read or deleted, then permanently removed.</li>
        <li><strong>Backups</strong> are retained according to your plan's retention period. You can delete them at any time.</li>
        <li><strong>Audit logs</strong> are append-only and retained for the lifetime of the workspace for security and compliance.</li>
      </ul>

      <h2>6. Third-Party Services</h2>
      <p>We use a limited number of third-party services:</p>
      <ul>
        <li><strong>Flutterwave</strong> — Payment processing. Subject to <a href="https://flutterwave.com/privacy-policy" target="_blank" rel="noopener">Flutterwave's Privacy Policy</a>.</li>
        <li><strong>SendPulse</strong> — Transactional email delivery. Receives only the email addresses and content necessary for each message.</li>
        <li><strong>Cloudflare R2</strong> — Backup file storage. Files are encrypted and access-controlled.</li>
        <li><strong>Google Gemini</strong> — AI features. Schema metadata (structure only, not row data) is shared to provide AI-powered query generation.</li>
        <li><strong>Sentry</strong> — Error monitoring. Collects technical error data to help us fix bugs. No personal database content is included.</li>
      </ul>

      <h2>7. Your Rights</h2>
      <p>You can:</p>
      <ul>
        <li><strong>Access</strong> your personal data through your account settings.</li>
        <li><strong>Update</strong> your profile information at any time.</li>
        <li><strong>Delete</strong> your account by contacting us. This removes your personal data, workspaces, and associated records. Backups in cloud storage are purged within 30 days.</li>
        <li><strong>Export</strong> your data (queries, migrations, backups) at any time through the workspace interface.</li>
      </ul>

      <h2>8. Cookies</h2>
      <p>
        We use essential cookies only — session tokens and theme preferences. We do not use advertising 
        cookies, tracking cookies, or third-party analytics cookies.
      </p>

      <h2>9. Changes to This Policy</h2>
      <p>
        If we make material changes to this policy, we'll notify you via email or through the Service 
        at least 14 days before the changes take effect.
      </p>

      <h2>10. Contact</h2>
      <p>
        Questions about your privacy? Reach us at 
        <a href="mailto:privacy@calyphant.com">privacy@calyphant.com</a>.
      </p>
    </div>
  </div>
</div>
