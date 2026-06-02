<!-- src/routes/(app)/settings/profile/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import EmailInput from "$lib/components/ui/EmailInput.svelte";
  import PasswordGenerator from "$lib/components/ui/PasswordGenerator.svelte";
  import PasswordInput from "$lib/components/ui/PasswordInput.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import { clearAuthTokens, persistAuthTokens, readAccessToken } from "$lib/utils/auth-cookies";

  const user = $derived($page.data?.user);
  const api = createCalyphantApi();

  let fullName = $state($page.data?.user?.full_name ?? "");
  let avatarUrl = $state("");
  let loading = $state(false);
  let errors = $state({ fullName: "", avatarUrl: "", form: "" });

  // Change email
  let showEmailSection = $state(false);
  let newEmail = $state("");
  let emailChangePwd = $state("");
  let emailChangeErrors = $state({ email: "", password: "", form: "" });
  let requestingEmailChange = $state(false);
  let emailChangeRequested = $state(false);
  let emailChangeConfirmState = $state<
    "idle" | "confirming" | "success" | "invalid" | "rate_limited" | "unavailable" | "error"
  >("idle");
  let emailChangeConfirmMessage = $state("");
  let handledEmailChangeToken = "";

  // Delete account
  let showDeleteConfirm = $state(false);
  let deleteConfirmText = $state("");
  let deleting = $state(false);

  // Change password
  let showPasswordSection = $state(false);
  let currentPwd = $state("");
  let newPwd = $state("");
  let confirmPwd = $state("");
  let pwdErrors = $state({ current: "", new: "", confirm: "", form: "" });
  let changingPassword = $state(false);
  let passwordChanged = $state(false);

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
      })
      .catch(() => {});
  });

  const emailChangeToken = $derived.by(() => $page.url.searchParams.get("token")?.trim() ?? "");

  $effect(() => {
    const token = emailChangeToken;
    if (!token || token === handledEmailChangeToken) return;

    handledEmailChangeToken = token;
    showEmailSection = true;
    emailChangeRequested = false;
    emailChangeErrors = { email: "", password: "", form: "" };
    emailChangeConfirmState = "confirming";
    emailChangeConfirmMessage = "";

    let active = true;
    confirmEmailChange(token, () => active);

    return () => {
      active = false;
    };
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
      const body: Record<string, string | null> = {};
      if (fullName.trim() !== (user?.full_name ?? "")) body.full_name = fullName.trim() || null;
      if (avatarUrl.trim()) body.avatar_url = avatarUrl.trim();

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

  async function confirmEmailChange(token: string, isActive: () => boolean) {
    const validation = api.iam.auth.validateChangeEmailConfirmInput({ token });
    if (!validation.valid) {
      emailChangeConfirmState = "invalid";
      emailChangeConfirmMessage = "This email-change link is missing or malformed.";
      return;
    }

    try {
      const result = await api.iam.auth.confirmEmailChange({ token });
      if (!isActive()) return;

      if (result.ok) {
        clearAuthTokens();
        emailChangeConfirmState = "success";
        emailChangeConfirmMessage =
          "Your email was changed. Existing sessions were invalidated, so sign in again when you leave this page.";
        newEmail = "";
        emailChangePwd = "";
        toast.success(
          "Email changed",
          "Sign in again with your new email address when you're ready."
        );
        return;
      }

      const failureType = api.iam.auth.classifyChangeEmailConfirmFailure(result);
      if (failureType === "token_invalid_or_expired" || failureType === "validation") {
        emailChangeConfirmState = "invalid";
        emailChangeConfirmMessage =
          "This email-change link is expired, already used, stale, or no longer available.";
      } else if (failureType === "rate_limited") {
        emailChangeConfirmState = "rate_limited";
        emailChangeConfirmMessage = "Too many confirmation attempts. Wait a moment and try again.";
      } else if (failureType === "temporarily_unavailable") {
        emailChangeConfirmState = "unavailable";
        emailChangeConfirmMessage = "Email-change confirmation is temporarily unavailable.";
      } else {
        emailChangeConfirmState = "error";
        emailChangeConfirmMessage = result.error.error ?? "Could not confirm the email change.";
      }
    } catch {
      if (!isActive()) return;
      emailChangeConfirmState = "error";
      emailChangeConfirmMessage = "Network error. Check your connection and try again.";
    }
  }

  async function requestEmailChange() {
    emailChangeErrors = { email: "", password: "", form: "" };
    emailChangeRequested = false;

    const normalizedEmail = newEmail.trim();
    const validation = api.iam.auth.validateChangeEmailRequestInput({
      current_password: emailChangePwd,
      new_email: normalizedEmail,
    });
    if (!validation.valid) {
      if (validation.errors.some((entry) => entry.includes("new_email"))) {
        emailChangeErrors.email = "Enter a valid email address under 255 characters.";
      }
      if (validation.errors.some((entry) => entry.includes("current_password"))) {
        emailChangeErrors.password = "Current password must be 8–128 characters.";
      }
      return;
    }

    requestingEmailChange = true;
    try {
      const result = await api.iam.auth.requestEmailChange(
        { current_password: emailChangePwd, new_email: normalizedEmail },
        readAccessToken()
      );
      if (!result.ok) {
        const failureType = api.iam.auth.classifyChangeEmailRequestFailure(result);
        if (failureType === "invalid_current_password") {
          emailChangeErrors.password = "Current password is incorrect.";
        } else if (failureType === "auth_invalid") {
          emailChangeErrors.form =
            "Your session expired. Sign in again before changing your email.";
        } else if (failureType === "forbidden") {
          emailChangeErrors.form = "This session cannot change the account email.";
        } else if (failureType === "rate_limited") {
          emailChangeErrors.form = "Too many email-change attempts. Please wait and try again.";
        } else if (failureType === "temporarily_unavailable") {
          emailChangeErrors.form =
            "Email change is temporarily unavailable. Please try again shortly.";
        } else {
          emailChangeErrors.form = result.error.error ?? "Could not request an email change.";
        }
        return;
      }

      emailChangeRequested = true;
      emailChangePwd = "";
      toast.success(
        "Check your new email",
        "If that email can be used, a confirmation link was sent."
      );
    } catch {
      emailChangeErrors.form = "Network error. Check your connection.";
    } finally {
      requestingEmailChange = false;
    }
  }

  function applyGeneratedPassword(password: string) {
    newPwd = password;
    confirmPwd = password;
    pwdErrors = { ...pwdErrors, new: "", confirm: "", form: "" };
    passwordChanged = false;
  }

  async function changePassword() {
    if (changingPassword) return;

    pwdErrors = { current: "", new: "", confirm: "", form: "" };
    passwordChanged = false;

    const validation = api.iam.auth.validateChangePasswordInput({
      old_password: currentPwd,
      new_password: newPwd,
    });
    if (!validation.valid) {
      if (validation.errors.some((entry) => entry.includes("old_password"))) {
        pwdErrors.current = "Current password must be 8–128 characters.";
      }
      if (validation.errors.some((entry) => entry.includes("new_password"))) {
        pwdErrors.new = validation.errors.some((entry) => entry.includes("different"))
          ? "New password must be different from your current password."
          : "New password must be 8–128 characters.";
      }
      return;
    }

    if (newPwd !== confirmPwd) {
      pwdErrors.confirm = "Passwords do not match.";
      return;
    }

    changingPassword = true;
    try {
      const result = await api.iam.auth.changePassword(
        { old_password: currentPwd, new_password: newPwd },
        readAccessToken()
      );
      if (!result.ok) {
        const failureType = api.iam.auth.classifyChangePasswordFailure(result);
        if (failureType === "invalid_current_password") {
          pwdErrors.current = "Current password is incorrect.";
        } else if (failureType === "password_reused") {
          pwdErrors.new = "New password must be different from your current password.";
        } else if (failureType === "rate_limited") {
          pwdErrors.form = "Too many password-change attempts. Please wait and try again.";
        } else if (failureType === "temporarily_unavailable") {
          pwdErrors.form = "Password change is temporarily unavailable. Please try again shortly.";
        } else if (failureType === "auth_invalid") {
          pwdErrors.form = "Your session expired. Sign in again before changing your password.";
        } else if (failureType === "forbidden") {
          pwdErrors.form = "This session cannot change the account password.";
        } else {
          pwdErrors.form = result.error.error ?? "Could not change your password.";
        }
        return;
      }

      persistAuthTokens(result.data);
      currentPwd = "";
      newPwd = "";
      confirmPwd = "";
      passwordChanged = true;
      toast.success("Password changed", "Use the new password next time you sign in.");
    } catch {
      pwdErrors.form = "Network error. Check your connection.";
    } finally {
      changingPassword = false;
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

  const tierLabels: Record<string, string> = {
    explorer: "Explorer",
    builder: "Builder",
    team: "Team",
    mega_team: "Mega Team",
    enterprise: "Enterprise",
  };

  const tierColors: Record<string, string> = {
    explorer: "neutral",
    builder: "success",
    team: "brand",
    mega_team: "pulse",
    enterprise: "warning",
  };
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
            <div class="tier-tag tier-tag--{tierColors[user?.tier ?? 'explorer']}">
              {tierLabels[user?.tier ?? "explorer"]}
            </div>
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
          {#if errors.fullName}<p class="field-error">{errors.fullName}</p>{/if}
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
          <p class="field-hint">
            Your displayed email changes only after you confirm the link sent to the new address.
          </p>
          <button
            type="button"
            class="btn-outline-sm btn-outline-sm--inline"
            onclick={() => {
              showEmailSection = !showEmailSection;
              emailChangeRequested = false;
              emailChangeErrors = { email: "", password: "", form: "" };
              emailChangeConfirmState = "idle";
              emailChangeConfirmMessage = "";
            }}
          >
            {showEmailSection ? "Cancel email change" : "Change email"}
          </button>
        </div>
      </div>

      {#if showEmailSection}
        <div class="email-change-form animate-fade-in">
          {#if emailChangeConfirmState !== "idle"}
            <div
              class:form-success-banner={emailChangeConfirmState === "success"}
              class:form-error-banner={emailChangeConfirmState !== "success"}
              role={emailChangeConfirmState === "success" ? "status" : "alert"}
            >
              {#if emailChangeConfirmState === "confirming"}
                <span class="spinner spinner--inline"></span>
                Confirming your email change…
              {:else}
                {emailChangeConfirmMessage}
              {/if}
            </div>
            {#if emailChangeConfirmState === "success"}
              <a href="/login" class="btn-outline-sm btn-outline-sm--inline"
                >Sign in with new email</a
              >
            {/if}
          {/if}

          <div class="form-row">
            <EmailInput
              bind:value={newEmail}
              error={emailChangeErrors.email}
              label="New email address"
              name="new-email"
              autocomplete="email"
              disabled={requestingEmailChange || emailChangeConfirmState === "confirming"}
            />
            <div class="form-field">
              <label for="email-change-password" class="field-label">Current password</label>
              <input
                id="email-change-password"
                type="password"
                bind:value={emailChangePwd}
                class="field-input {emailChangeErrors.password ? 'field-input--error' : ''}"
                autocomplete="current-password"
                disabled={requestingEmailChange || emailChangeConfirmState === "confirming"}
              />
              {#if emailChangeErrors.password}<p class="field-error">
                  {emailChangeErrors.password}
                </p>{/if}
            </div>
          </div>
          {#if emailChangeErrors.form}
            <div class="form-error-banner">{emailChangeErrors.form}</div>
          {/if}
          {#if emailChangeRequested}
            <div class="form-success-banner" role="status">
              Check the new inbox for a confirmation link. We will keep showing your current email
              until that link is confirmed.
            </div>
          {/if}
          <p class="field-hint">
            The response is intentionally generic and does not reveal whether another account owns
            the new email.
          </p>
          <button
            class="btn-save"
            onclick={requestEmailChange}
            disabled={requestingEmailChange || emailChangeConfirmState === "confirming"}
          >
            {#if requestingEmailChange}<span class="spinner"></span>{/if}
            {requestingEmailChange ? "Sending…" : "Send confirmation link"}
          </button>
        </div>
      {/if}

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
        <button class="btn-save" onclick={saveProfile} disabled={loading}>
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
        <button
          class="btn-outline-sm"
          onclick={() => (showPasswordSection = !showPasswordSection)}
          disabled={changingPassword}
        >
          {showPasswordSection ? "Cancel" : "Change password"}
        </button>
      </div>

      {#if showPasswordSection}
        <div class="pwd-form animate-fade-in">
          <PasswordInput
            bind:value={currentPwd}
            name="current-pwd"
            label="Current password"
            autocomplete="current-password"
            error={pwdErrors.current}
            disabled={changingPassword}
          />
          <div class="form-row">
            <div class="password-field-stack">
              <PasswordInput
                bind:value={newPwd}
                name="new-pwd"
                label="New password"
                autocomplete="new-password"
                showStrength
                error={pwdErrors.new}
                disabled={changingPassword}
              />
              {#if !changingPassword}
                <PasswordGenerator onapply={applyGeneratedPassword} />
              {/if}
            </div>
            <PasswordInput
              bind:value={confirmPwd}
              name="confirm-pwd"
              label="Confirm new password"
              autocomplete="new-password"
              error={pwdErrors.confirm}
              disabled={changingPassword}
            />
          </div>
          {#if pwdErrors.form}
            <div class="form-error-banner">{pwdErrors.form}</div>
          {/if}
          {#if passwordChanged}
            <div class="form-success-banner" role="status">
              Password changed. We replaced your stored tokens; a security email may arrive shortly.
            </div>
          {/if}
          <p class="field-hint">
            Successful password changes replace your stored tokens immediately. The security email
            is best-effort, so this page does not wait for it before showing success.
          </p>
          <button class="btn-save" onclick={changePassword} disabled={changingPassword}>
            {#if changingPassword}<span class="spinner"></span>{/if}
            {changingPassword ? "Changing…" : "Change password"}
          </button>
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

  .tier-tag {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 999px;
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    border: 1px solid;
    width: fit-content;
  }

  .tier-tag--neutral {
    background: var(--surface-subtle);
    color: var(--text-muted);
    border-color: var(--border);
  }
  .tier-tag--success {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }
  .tier-tag--brand {
    background: var(--brand-subtle);
    color: var(--brand);
    border-color: var(--brand-border);
  }
  .tier-tag--pulse {
    background: var(--pulse-subtle);
    color: var(--pulse);
    border-color: var(--pulse-border);
  }
  .tier-tag--warning {
    background: var(--warning-subtle);
    color: var(--warning);
    border-color: var(--warning-border);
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

  .link-inline {
    color: var(--brand);
    text-decoration: none;
  }

  .link-inline:hover {
    text-decoration: underline;
  }

  .form-success-banner {
    padding: 0.625rem 0.875rem;
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--success);
  }

  .form-success-banner,
  .form-error-banner {
    display: flex;
    align-items: center;
    gap: 8px;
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

  .btn-outline-sm--inline {
    width: fit-content;
  }

  .email-change-form,
  .pwd-form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .password-field-stack {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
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

  .btn-outline-sm:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-outline-sm:disabled {
    opacity: 0.55;
    cursor: not-allowed;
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

  .spinner--inline {
    border-color: color-mix(in srgb, var(--error) 25%, transparent);
    border-top-color: var(--error);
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
