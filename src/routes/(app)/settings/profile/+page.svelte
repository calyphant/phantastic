<!-- src/routes/(app)/settings/profile/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";

  const user = $derived($page.data?.user);
  const api = createCalyphantApi();

  let fullName = $state($page.data?.user?.full_name ?? "");
  let avatarUrl = $state($page.data?.user?.avatar_url ?? "");
  let loading = $state(false);
  let errors = $state({ fullName: "", avatarUrl: "", form: "" });

  // The user has no display name yet and should be prompted to set one.
  const nameMissing = $derived(!fullName.trim());

  // Suggested name derived from the email local-part (e.g. "ada.l" -> "Ada L"),
  // matching how the workspace name is derived from full_name on account creation.
  const suggestedName = $derived.by(() => {
    const local = (user?.email ?? "").split("@")[0];
    if (!local) return "";
    return local
      .split(/[._\-+]+/)
      .filter(Boolean)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join(" ");
  });

  function useSuggestedName() {
    fullName = suggestedName;
  }

  const trimmed = $derived(fullName.trim());
  const currentFullName = $derived((user?.full_name ?? "").trim());
  let initialAvatarUrl = $state("");
  const isDirty = $derived(
    trimmed !== currentFullName || avatarUrl.trim() !== initialAvatarUrl.trim()
  );

  // Delete account
  let showDeleteConfirm = $state(false);
  let deleteConfirmText = $state("");
  let deleting = $state(false);

  // Change password
  let showPasswordSection = $state(false);
  let currentPwd = $state("");
  let newPwd = $state("");
  let confirmPwd = $state("");
  let pwdErrors = $state({ current: "", new: "", confirm: "" });

  // Load profile data on mount
  $effect(() => {
    api.iam.users
      .me()
      .then((result) => {
        if (!result.ok) {
          errors.form = result.error.error ?? "Couldn't load profile.";
          return;
        }
        fullName = result.data.full_name ?? "";
        avatarUrl = result.data.avatar_url ?? "";
        initialAvatarUrl = result.data.avatar_url ?? "";
      })
      .catch(() => {});
  });

  const initials = $derived(() => {
    const name = fullName || user?.email || "";
    return (
      name
        .split(" ")
        .map((n: string) => n[0])
        .slice(0, 2)
        .join("")
        .toUpperCase() || (user?.email?.[0] ?? "?").toUpperCase()
    );
  });

  const avatarColors = ["#4f7cff", "#22c55e", "#a855f7", "#f59e0b", "#ef4444", "#0ea5e9"];
  const avatarColor = $derived(() => {
    const email = user?.email ?? "";
    return avatarColors[email.length % avatarColors.length];
  });

  async function saveProfile() {
    errors = { fullName: "", avatarUrl: "", form: "" };

    if (fullName.trim() && fullName.trim().length > 120) {
      errors.fullName = "Name must be 120 characters or fewer.";
      return;
    }

    if (avatarUrl.trim()) {
      try {
        new URL(avatarUrl.trim());
      } catch {
        errors.avatarUrl = "Must be a valid URL.";
        return;
      }
    }

    loading = true;
    try {
      const body: Record<string, string> = {};
      // Never send an empty/null full_name: the updateMe validator rejects null/empty,
      // and the backend backfills a name server-side when one is genuinely absent.
      if (trimmed.length > 0 && trimmed !== currentFullName) body.full_name = trimmed;
      if (avatarUrl.trim() && avatarUrl.trim() !== initialAvatarUrl.trim())
        body.avatar_url = avatarUrl.trim();

      const result = await api.iam.users.updateMe(body);
      if (!result.ok) {
        errors.form = result.error.error ?? "Couldn't save. Try again.";
        return;
      }

      toast.success("Profile updated", "Your changes are saved.");
    } catch {
      errors.form = "Network error. Check your connection.";
    } finally {
      loading = false;
    }
  }

  async function deleteAccount() {
    if (deleteConfirmText !== "delete my account") return;
    deleting = true;
    try {
      const result = await api.iam.users.deleteMe();
      if (result.ok) {
        window.location.href = "/login";
      } else {
        toast.error(
          "Couldn't delete account",
          result.error.error ?? "Contact support if this persists."
        );
      }
    } catch {
      toast.error("Couldn't delete account", "Contact support if this persists.");
    } finally {
      deleting = false;
    }
  }

</script>

<svelte:head>
  <title>Profile — Calyphant Settings</title>
</svelte:head>

<div class="settings-page">
  <div class="settings-header">
    <h1 class="settings-title">Profile</h1>
    <p class="settings-subtitle">Your name, avatar, and account details.</p>
  </div>

  <!-- Avatar + identity -->
  <section class="settings-section">
    <div class="section-label">
      <span>Identity</span>
    </div>
    <div class="section-body">
      <div class="identity-row">
        <!-- Avatar preview -->
        <div class="avatar-preview">
          {#if avatarUrl}
            <img
              src={avatarUrl}
              alt="Avatar preview"
              class="avatar-img"
              onerror={() => (avatarUrl = "")}
            />
          {:else}
            <div class="avatar-initials" style="background: {avatarColor()}">
              {initials()}
            </div>
          {/if}
          <div class="avatar-meta">
            <p class="avatar-name">{fullName || user?.email?.split("@")[0] || "You"}</p>
            <p class="avatar-email">{user?.email ?? ""}</p>
          </div>
        </div>
      </div>

      <div class="form-row">
        <div class="form-field">
          <label for="full-name" class="field-label">Full name</label>
          <input
            id="full-name"
            type="text"
            bind:value={fullName}
            placeholder="Your name"
            class="field-input {errors.fullName ? 'field-input--error' : ''}"
            maxlength="120"
          />
          {#if errors.fullName}
            <p class="field-error">{errors.fullName}</p>
          {:else if nameMissing}
            <p class="field-hint name-prompt">
              Add your name so teammates see who you are.
              {#if suggestedName}
                <button type="button" class="link-inline" onclick={useSuggestedName}
                  >Use “{suggestedName}”</button
                >
              {/if}
            </p>
          {/if}
        </div>

        <div class="form-field">
          <label for="email-display" class="field-label">Email address</label>
          <input
            id="email-display"
            type="email"
            value={user?.email ?? ""}
            disabled
            class="field-input field-input--disabled"
          />
          <p class="field-hint">Email can't be changed right now. Contact support if needed.</p>
        </div>
      </div>

      <div class="form-field">
        <label for="avatar-url" class="field-label"
          >Avatar URL <span class="label-opt">(optional)</span></label
        >
        <input
          id="avatar-url"
          type="url"
          bind:value={avatarUrl}
          placeholder="https://example.com/photo.jpg"
          class="field-input {errors.avatarUrl ? 'field-input--error' : ''}"
        />
        {#if errors.avatarUrl}<p class="field-error">{errors.avatarUrl}</p>{/if}
        <p class="field-hint">Link to a publicly accessible image. Square images work best.</p>
      </div>

      {#if errors.form}
        <div class="form-error-banner">{errors.form}</div>
      {/if}

      <div class="section-footer">
        <button class="btn-save" onclick={saveProfile} disabled={loading || !isDirty}>
          {#if loading}<span class="spinner"></span>{/if}
          {loading ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  </section>

  <!-- Password change -->
  <section class="settings-section">
    <div class="section-label">
      <span>Security</span>
    </div>
    <div class="section-body">
      <div class="security-row">
        <div>
          <p class="security-heading">Password</p>
          <p class="security-desc">
            Change your login password. Use something strong — 12+ characters with a mix of letters,
            numbers, and symbols.
          </p>
        </div>
        <button class="btn-outline-sm" onclick={() => (showPasswordSection = !showPasswordSection)}>
          {showPasswordSection ? "Cancel" : "Change password"}
        </button>
      </div>

      {#if showPasswordSection}
        <div class="pwd-form animate-fade-in">
          <div class="form-field">
            <label for="current-pwd" class="field-label">Current password</label>
            <input
              id="current-pwd"
              type="password"
              bind:value={currentPwd}
              class="field-input"
              autocomplete="current-password"
            />
            {#if pwdErrors.current}<p class="field-error">{pwdErrors.current}</p>{/if}
          </div>
          <div class="form-row">
            <div class="form-field">
              <label for="new-pwd" class="field-label">New password</label>
              <input
                id="new-pwd"
                type="password"
                bind:value={newPwd}
                class="field-input"
                autocomplete="new-password"
              />
              {#if pwdErrors.new}<p class="field-error">{pwdErrors.new}</p>{/if}
            </div>
            <div class="form-field">
              <label for="confirm-pwd" class="field-label">Confirm new password</label>
              <input
                id="confirm-pwd"
                type="password"
                bind:value={confirmPwd}
                class="field-input"
                autocomplete="new-password"
              />
              {#if pwdErrors.confirm}<p class="field-error">{pwdErrors.confirm}</p>{/if}
            </div>
          </div>
          <p class="field-hint">
            To change your password, use the <a href="/forgot-password" class="link-inline"
              >forgot password</a
            > flow — it's the safest way.
          </p>
        </div>
      {/if}
    </div>
  </section>

  <!-- Danger zone -->
  <section class="settings-section settings-section--danger">
    <div class="section-label">
      <span>Danger zone</span>
    </div>
    <div class="section-body">
      <div class="danger-row">
        <div>
          <p class="danger-heading">Delete account</p>
          <p class="danger-desc">
            Permanently deletes your account, all your workspaces, connections, and data. This
            cannot be undone — there's no recovery.
          </p>
        </div>
        <button class="btn-danger-outline" onclick={() => (showDeleteConfirm = !showDeleteConfirm)}>
          Delete account
        </button>
      </div>

      {#if showDeleteConfirm}
        <div class="delete-confirm animate-fade-in">
          <div class="delete-warning">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 2L1.5 13h13L8 2z"
                stroke="var(--error)"
                stroke-width="1.2"
                stroke-linejoin="round"
              />
              <path
                d="M8 6v4M8 11.5v.5"
                stroke="var(--error)"
                stroke-width="1.2"
                stroke-linecap="round"
              />
            </svg>
            <span
              >This will delete everything. Type <strong>delete my account</strong> to confirm.</span
            >
          </div>
          <div class="form-field">
            <input
              type="text"
              bind:value={deleteConfirmText}
              placeholder="delete my account"
              class="field-input field-input--danger"
            />
          </div>
          <button
            class="btn-danger"
            onclick={deleteAccount}
            disabled={deleteConfirmText !== "delete my account" || deleting}
          >
            {#if deleting}<span class="spinner spinner--light"></span>{/if}
            {deleting ? "Deleting…" : "Yes, delete my account"}
          </button>
        </div>
      {/if}
    </div>
  </section>
</div>
<style>
  .settings-page {
    max-width: 680px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
  }

  .settings-header {
    margin-bottom: 2rem;
    padding-bottom: 1.5rem;
    border-bottom: 1px solid var(--border);
  }

  .settings-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0 0 0.25rem;
  }

  .settings-subtitle {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }

  /* Section */
  .settings-section {
    display: grid;
    grid-template-columns: 180px 1fr;
    gap: 1.5rem;
    padding: 1.75rem 0;
    border-bottom: 1px solid var(--border);
  }

  .settings-section--danger .section-label span {
    color: var(--error);
  }

  .section-label {
    padding-top: 2px;
  }

  .section-label span {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .section-body {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .section-footer {
    display: flex;
    justify-content: flex-end;
  }

  /* Identity */
  .identity-row {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .avatar-preview {
    display: flex;
    align-items: center;
    gap: 1rem;
    width: 100%;
  }

  .avatar-img,
  .avatar-initials {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .avatar-img {
    object-fit: cover;
  }

  .avatar-initials {
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 1rem;
    font-weight: 700;
    color: #fff;
  }

  .avatar-meta {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .avatar-name {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .avatar-email {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* Form */
  .form-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  .form-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field-label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .label-opt {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 400;
  }

  .field-input {
    padding: 0.5625rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition:
      border-color var(--duration-fast),
      box-shadow var(--duration-fast);
    box-sizing: border-box;
    width: 100%;
  }

  .field-input::placeholder {
    color: var(--text-muted);
  }
  .field-input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .field-input--error {
    border-color: var(--error);
  }
  .field-input--disabled {
    opacity: 0.5;
    cursor: not-allowed;
    background: var(--surface-subtle);
  }
  .field-input--danger {
    border-color: var(--error);
  }

  .field-error {
    font-size: 0.75rem;
    color: var(--error);
    margin: 0;
  }

  .field-hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .name-prompt {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }

  .link-inline {
    color: var(--brand);
    text-decoration: none;
  }

  .link-inline:hover {
    text-decoration: underline;
  }

  .form-error-banner {
    padding: 0.625rem 0.875rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--error);
  }

  /* Security */
  .security-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1.5rem;
  }

  .security-heading {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 4px;
  }

  .security-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
    max-width: 36ch;
  }

  .pwd-form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  /* Danger */
  .danger-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1.5rem;
  }

  .danger-heading {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--error);
    margin: 0 0 4px;
  }

  .danger-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
    max-width: 36ch;
  }

  .delete-confirm {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1rem;
    background: color-mix(in oklab, var(--error) 5%, transparent);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
  }

  .delete-warning {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .delete-warning svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .delete-warning strong {
    color: var(--text-primary);
    font-weight: 600;
  }

  /* Buttons */
  .btn-save {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.5625rem 1.25rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background var(--duration-fast);
  }

  .btn-save:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-save:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .btn-outline-sm {
    padding: 0.4375rem 0.875rem;
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    color: var(--text-secondary);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    font-family: var(--font-sans);
    transition:
      border-color var(--duration-fast),
      color var(--duration-fast);
    flex-shrink: 0;
  }

  .btn-outline-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-danger-outline {
    padding: 0.4375rem 0.875rem;
    background: transparent;
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    color: var(--error);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    font-family: var(--font-sans);
    transition: background var(--duration-fast);
    flex-shrink: 0;
  }

  .btn-danger-outline:hover {
    background: var(--error-subtle);
  }

  .btn-danger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 0.5625rem 1.25rem;
    background: var(--error);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    width: 100%;
    transition: opacity var(--duration-fast);
  }

  .btn-danger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* Responsive */
  @media (max-width: 640px) {
    .settings-section {
      grid-template-columns: 1fr;
      gap: 1rem;
    }

    .form-row {
      grid-template-columns: 1fr;
    }

    .security-row,
    .danger-row {
      flex-direction: column;
    }
  }
</style>