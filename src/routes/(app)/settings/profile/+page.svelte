<!-- src/routes/(app)/settings/profile/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import type { UserPlatformAvatarOption, UserProfile } from "$lib/api/types";
  import { toast } from "$lib/stores/toast.svelte";
  import PasswordGenerator from "$lib/components/ui/PasswordGenerator.svelte";
  import PasswordInput from "$lib/components/ui/PasswordInput.svelte";
  import BackLink from "$lib/components/ui/BackLink.svelte";
  import { setupUnsavedChangesGuard } from "$lib/utils/unsaved-changes";
  import {
    persistAuthTokens,
    readAccessToken,
    readAccountAccessToken,
    readAuthRememberPreference,
  } from "$lib/utils/auth-cookies";
  import { refreshAccountSession } from "$lib/utils/auth-session";

  const user = $derived($page.data?.user);
  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onUnauthorized: async () => {
      const result = await refreshAccountSession();
      return result.ok ? result.accessToken : null;
    },
  });

  let fullName = $state($page.data?.user?.full_name ?? "");
  let loading = $state(false);
  let profileLoading = $state(true);
  let errors = $state({ fullName: "", form: "" });

  // Avatar — SoT is users.md: platform picker (GET /avatar-options),
  // file upload (POST /me/avatar), slug select (PATCH /me). There is no
  // avatar-URL field on PATCH; the old URL input is dropped.
  let profile = $state<UserProfile | null>(null);
  let avatarOptions = $state<UserPlatformAvatarOption[]>([]);
  let selectedSlug = $state("");
  let initialSlug = $state("");
  let uploadingAvatar = $state(false);
  let removingAvatar = $state(false);
  let avatarFileInput: HTMLInputElement | undefined = $state();

  const displayAvatarUrl = $derived(profile?.avatar?.url ?? profile?.avatar_url ?? "");
  const avatarSource = $derived(profile?.avatar?.source ?? null);

  // A stored avatar URL can 404 (e.g. a removed custom object). Fall back
  // to initials instead of rendering a broken image.
  let avatarImgBroken = $state(false);
  $effect(() => {
    displayAvatarUrl;
    avatarImgBroken = false;
  });

  // The user has no display name yet and should be prompted to set one.
  const nameMissing = $derived(!fullName.trim());

  // Suggested name derived from the email local-part (e.g. "ada.l" -> "Ada L"),
  // matching how the workspace name is derived from full_name on account creation.
  const suggestedName = $derived.by(() => {
    const local = (user?.email ?? "").split("@")[0] ?? "";
    if (!local) return "";
    return local
      .split(/[._\-+]+/)
      .filter(Boolean)
      .map((p: string) => p.charAt(0).toUpperCase() + p.slice(1))
      .join(" ");
  });

  function useSuggestedName() {
    fullName = suggestedName;
  }

  const trimmed = $derived(fullName.trim());
  const currentFullName = $derived((profile?.full_name ?? user?.full_name ?? "").trim());
  const slugDirty = $derived(selectedSlug !== initialSlug);
  const isDirty = $derived(trimmed !== currentFullName || slugDirty);

  // Form visibility flags live above the dirtiness deriveds that read them.
  let showDeleteConfirm = $state(false);
  let showEmailForm = $state(false);
  let showPasswordSection = $state(false);
  // Email change — POST /change-email/request proves the current password
  // and sends a confirmation link to the NEW inbox. The stored email only
  // changes after POST /change-email/confirm (see
  // (auth)/change-email/confirm), so the displayed email stays put here.
  let newEmail = $state($page.data?.user?.email ?? "");
  let emailCurrentPwd = $state("");
  let requestingEmailChange = $state(false);
  let emailChangeSent = $state(false);
  let emailErrors = $state({ email: "", current: "", form: "" });

  const currentEmail = $derived(profile?.email ?? user?.email ?? "");
  const isVerified = $derived(profile?.is_verified ?? user?.is_verified ?? false);
  const joinedLabel = $derived.by(() => {
    const iso = profile?.created_at ?? user?.created_at;
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  });
  const emailDirty = $derived(newEmail.trim().toLowerCase() !== currentEmail.trim().toLowerCase());

  async function requestEmailChange() {
    emailErrors = { email: "", current: "", form: "" };
    const emailCheck = api.iam.auth.validateEmail(newEmail.trim());
    if (!emailCheck.valid) {
      emailErrors.email =
        newEmail.trim().length > 255
          ? "Email must be 255 characters or fewer."
          : "Enter a valid email address.";
      return;
    }
    const pwdCheck = api.iam.auth.validatePassword(emailCurrentPwd);
    if (!pwdCheck.valid) {
      emailErrors.current = "Enter your current password (8–128 characters).";
      return;
    }
    if (!emailDirty) return;
    const token = readAccountAccessToken();
    if (!token) {
      emailErrors.form = "Session expired — log in again to change your email.";
      return;
    }
    requestingEmailChange = true;
    try {
      const result = await api.iam.auth.requestEmailChange(
        { current_password: emailCurrentPwd, new_email: newEmail.trim() },
        token
      );
      if (!result.ok) {
        const failureType = api.iam.auth.classifyChangeEmailRequestFailure(result);
        if (failureType === "invalid_current_password") {
          emailErrors.current = "That current password isn't right.";
        } else if (failureType === "validation") {
          emailErrors.email = result.error.error ?? "Check the new email address.";
        } else if (failureType === "rate_limited") {
          emailErrors.form = "Too many attempts — wait a bit and try again.";
        } else {
          emailErrors.form = result.error.error ?? "Couldn't start the change. Try again.";
        }
        return;
      }
      emailChangeSent = true;
      emailCurrentPwd = "";
      toast.success(
        "Confirmation sent",
        "If that email can be used, a confirmation link is on its way."
      );
    } catch {
      emailErrors.form = "Network error. Check your connection.";
    } finally {
      requestingEmailChange = false;
    }
  }
  let deleteConfirmText = $state("");
  let deleting = $state(false);

  // Change password
  let currentPwd = $state("");
  let newPwd = $state("");
  let confirmPwd = $state("");
  let changingPwd = $state(false);
  let pwdErrors = $state({ current: "", new: "", confirm: "", form: "" });

  const emailFormDirty = $derived(
    showEmailForm && !emailChangeSent && (emailDirty || emailCurrentPwd.length > 0)
  );
  const pwdFormDirty = $derived(
    showPasswordSection && (currentPwd.length > 0 || newPwd.length > 0 || confirmPwd.length > 0)
  );

  // Leave / reload guard covers the profile form, the email flow, and the
  // password form — all three hold unsaved user input.
  const stopUnsavedGuard = setupUnsavedChangesGuard(
    () => isDirty || slugDirty || emailFormDirty || pwdFormDirty
  );
  $effect(() => stopUnsavedGuard);

  function resetPwdForm() {
    currentPwd = "";
    newPwd = "";
    confirmPwd = "";
    pwdErrors = { current: "", new: "", confirm: "", form: "" };
  }

  async function changePassword() {
    pwdErrors = { current: "", new: "", confirm: "", form: "" };
    const currentCheck = api.iam.auth.validatePassword(currentPwd);
    if (!currentCheck.valid) {
      pwdErrors.current = "Enter your current password (8–128 characters).";
      return;
    }
    const newCheck = api.iam.auth.validatePassword(newPwd);
    if (!newCheck.valid) {
      pwdErrors.new =
        newPwd.length < 8 || newPwd.length > 128
          ? "New password must be 8–128 characters."
          : (newCheck.errors[0] ?? "That password doesn't meet the requirements.");
      return;
    }
    if (newPwd === currentPwd) {
      pwdErrors.new = "New password must be different from the current one.";
      return;
    }
    if (confirmPwd !== newPwd) {
      pwdErrors.confirm = "Passwords don't match.";
      return;
    }
    const token = readAccountAccessToken();
    if (!token) {
      pwdErrors.form = "Session expired — log in again to change your password.";
      return;
    }
    changingPwd = true;
    try {
      const result = await api.iam.auth.changePassword(
        { old_password: currentPwd, new_password: newPwd },
        token
      );
      if (!result.ok) {
        const failureType = api.iam.auth.classifyChangePasswordFailure(result);
        if (failureType === "invalid_current_password") {
          pwdErrors.current = "That current password isn't right.";
        } else if (failureType === "password_reused") {
          pwdErrors.new = "New password must be different from the current one.";
        } else if (failureType === "rate_limited") {
          pwdErrors.form = "Too many attempts — wait a bit and try again.";
        } else if (failureType === "validation") {
          pwdErrors.form = result.error.error ?? "Check the highlighted fields.";
        } else {
          pwdErrors.form = result.error.error ?? "Couldn't change password. Try again.";
        }
        return;
      }
      // Fresh token pair — the old tokens are dead (auth version bumped).
      persistAuthTokens(result.data, {
        remember: readAuthRememberPreference(),
        accessScope: "account",
      });
      resetPwdForm();
      showPasswordSection = false;
      toast.success("Password changed", "Use your new password next time you log in.");
    } catch {
      pwdErrors.form = "Network error. Check your connection.";
    } finally {
      changingPwd = false;
    }
  }

  // Load profile data on mount
  $effect(() => {
    profileLoading = true;
    api.iam.users
      .getMe()
      .then((result) => {
        if (!result.ok) {
          errors.form = result.error.error ?? "Couldn't load profile.";
          return;
        }
        profile = result.data;
        fullName = result.data.full_name ?? "";
        newEmail = result.data.email ?? "";
        const slug = result.data.avatar?.platform_avatar_slug ?? "";
        selectedSlug = slug;
        initialSlug = slug;
      })
      .catch(() => {
        errors.form = "Couldn't load profile. Check your connection.";
      })
      .finally(() => {
        profileLoading = false;
      });

    api.iam.users
      .getAvatarOptions()
      .then((result) => {
        if (result.ok) avatarOptions = result.data.avatars ?? [];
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
    errors = { fullName: "", form: "" };

    if (fullName.trim() && fullName.trim().length > 120) {
      errors.fullName = "Name must be 120 characters or fewer.";
      return;
    }

    // PATCH /me accepts full_name and platform_avatar_slug only — at
    // least one field, never null. Custom uploads go through
    // POST /me/avatar immediately (see uploadAvatarFile).
    const nameChanged = trimmed.length > 0 && trimmed !== currentFullName;
    const body =
      nameChanged && slugDirty
        ? { full_name: trimmed, platform_avatar_slug: selectedSlug }
        : nameChanged
          ? { full_name: trimmed }
          : slugDirty
            ? { platform_avatar_slug: selectedSlug }
            : null;
    if (!body) return;

    loading = true;
    try {
      const result = await api.iam.users.patchMe(body);
      if (!result.ok) {
        errors.form = result.error.error ?? "Couldn't save. Try again.";
        return;
      }
      profile = result.data;
      fullName = result.data.full_name ?? "";
      const slug = result.data.avatar?.platform_avatar_slug ?? "";
      selectedSlug = slug;
      initialSlug = slug;

      toast.success("Profile updated", "Your changes are saved.");
    } catch {
      errors.form = "Network error. Check your connection.";
    } finally {
      loading = false;
    }
  }

  async function uploadAvatarFile(file: File) {
    uploadingAvatar = true;
    try {
      const result = await api.iam.users.uploadAvatar({ file });
      if (!result.ok) {
        toast.error(
          "Couldn't upload avatar",
          result.error.error ?? "Try a JPEG, PNG, or WebP under 5 MB."
        );
        return;
      }
      profile = result.data;
      const slug = result.data.avatar?.platform_avatar_slug ?? "";
      selectedSlug = slug;
      initialSlug = slug;
      toast.success("Avatar updated");
    } catch {
      toast.error("Couldn't upload avatar", "Check your connection.");
    } finally {
      uploadingAvatar = false;
      if (avatarFileInput) avatarFileInput.value = "";
    }
  }

  async function removeCustomAvatar() {
    removingAvatar = true;
    try {
      const result = await api.iam.users.deleteAvatar();
      if (!result.ok) {
        toast.error("Couldn't remove avatar", result.error.error ?? "Please try again.");
        return;
      }
      profile = result.data;
      const slug = result.data.avatar?.platform_avatar_slug ?? "";
      selectedSlug = slug;
      initialSlug = slug;
      toast.success("Avatar removed");
    } catch {
      toast.error("Couldn't remove avatar", "Check your connection.");
    } finally {
      removingAvatar = false;
    }
  }

  async function deleteAccount() {
    if (deleteConfirmText !== "delete my account") return;
    // DELETE /me requires an interactive account JWT — API keys and
    // workspace tokens are rejected, so pass the account token explicitly.
    const interactiveToken = readAccountAccessToken();
    if (!interactiveToken) {
      toast.error("Session expired", "Log in again to delete your account.");
      return;
    }
    deleting = true;
    try {
      const result = await api.iam.users.deleteMe(interactiveToken);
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
  <BackLink href="/settings" label="Settings" />
  <div class="profile-hero">
    <div class="profile-hero__avatar">
      {#if displayAvatarUrl && !avatarImgBroken}
        <img
          src={displayAvatarUrl}
          alt="Your avatar"
          class="avatar-img avatar-img--lg"
          onerror={() => (avatarImgBroken = true)}
        />
      {:else}
        <div class="avatar-initials avatar-initials--lg" style="background: {avatarColor()}">
          {initials()}
        </div>
      {/if}
      {#if profileLoading}<span class="avatar-loading" aria-hidden="true"></span>{/if}
    </div>
    <div class="profile-hero__meta">
      <h1 class="settings-title">{fullName || currentEmail.split("@")[0] || "Your profile"}</h1>
      <p class="settings-subtitle">
        {currentEmail}
        {#if currentEmail}
          · <span class={isVerified ? "verified verified--yes" : "verified"}>
            {isVerified ? "Verified" : "Unverified"}
          </span>
        {/if}
        {#if joinedLabel}· Member since {joinedLabel}{/if}
      </p>
    </div>
  </div>

  <!-- Profile: name + avatar share one Save -->
  <section class="settings-section">
    <div class="section-label">
      <span>Profile</span>
    </div>
    <div class="section-body">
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

      <div class="profile-group">
        <div class="form-field">
          <span id="avatar-picker-label" class="field-label">Platform avatar</span>
          {#if avatarOptions.length > 0}
            <div class="avatar-grid" role="radiogroup" aria-labelledby="avatar-picker-label">
              {#each avatarOptions as opt (opt.slug)}
                <button
                  type="button"
                  class="avatar-option {selectedSlug === opt.slug && avatarSource !== 'custom'
                    ? 'avatar-option--selected'
                    : ''}"
                  role="radio"
                  aria-checked={selectedSlug === opt.slug && avatarSource !== "custom"}
                  title={opt.display_name}
                  aria-label={opt.display_name}
                  onclick={() => {
                    selectedSlug = opt.slug;
                  }}
                >
                  <img src={opt.avatar_url} alt="" class="avatar-option__img" />
                </button>
              {/each}
            </div>
          {:else}
            <p class="field-hint">Platform avatars couldn't be loaded — upload still works.</p>
          {/if}
        </div>

        <div class="form-field">
          <span class="field-label">Custom upload</span>
          <div class="avatar-actions">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              class="avatar-file"
              bind:this={avatarFileInput}
              aria-label="Upload a custom avatar"
              onchange={(e) => {
                const file = e.currentTarget.files?.[0];
                if (file) uploadAvatarFile(file);
              }}
            />
            {#if avatarSource === "custom"}
              <button
                type="button"
                class="btn-outline-sm"
                onclick={removeCustomAvatar}
                disabled={removingAvatar}
              >
                {removingAvatar ? "Removing…" : "Remove"}
              </button>
            {/if}
            {#if uploadingAvatar}<span class="spinner"></span>{/if}
          </div>
          <p class="field-hint">
            JPEG, PNG, or WebP under 5 MB — uploads apply immediately. A picked platform avatar
            applies when you save below.
          </p>
        </div>
      </div>

      {#if errors.form}
        <div class="form-error-banner">{errors.form}</div>
      {/if}

      <div class="section-footer section-footer--grouped">
        <div class="save-hint">
          {#if slugDirty}
            <p class="field-hint">New avatar selected — save to apply it.</p>
          {/if}
        </div>
        <button
          class="btn-save"
          onclick={saveProfile}
          disabled={loading || uploadingAvatar || (!isDirty && !slugDirty)}
        >
          {#if loading}<span class="spinner"></span>{/if}
          {loading ? "Saving…" : "Save profile"}
        </button>
      </div>
    </div>
  </section>

  <!-- Login email -->
  <section class="settings-section">
    <div class="section-label">
      <span>Login email</span>
    </div>
    <div class="section-body">
      <div class="email-row">
        <div>
          <p class="email-current">{currentEmail || "—"}</p>
          <p class="field-hint">
            {#if isVerified}
              Verified — this is what you log in with.
            {:else}
              Not verified yet — check your inbox for the verification link.
            {/if}
          </p>
        </div>
        {#if !showEmailForm && !emailChangeSent}
          <button
            type="button"
            class="btn-outline-sm"
            onclick={() => {
              newEmail = currentEmail;
              showEmailForm = true;
            }}
          >
            Change
          </button>
        {/if}
      </div>

      {#if emailChangeSent}
        <div class="notice notice--success" role="status">
          <p class="notice__title">Check {newEmail.trim()}</p>
          <p class="notice__body">
            If that address can be used, a confirmation link is on its way (valid for an hour). Your
            login stays as <strong>{currentEmail}</strong> until you click it — then you'll log in again
            with the new address.
          </p>
          <button
            type="button"
            class="btn-outline-sm"
            onclick={() => {
              emailChangeSent = false;
              showEmailForm = false;
            }}
          >
            Done
          </button>
        </div>
      {:else if showEmailForm}
        <div class="email-change animate-fade-in">
          <div class="form-field">
            <label for="new-email" class="field-label">New email address</label>
            <input
              id="new-email"
              type="email"
              bind:value={newEmail}
              placeholder="you@new-address.com"
              maxlength="255"
              autocomplete="email"
              class="field-input {emailErrors.email ? 'field-input--error' : ''}"
            />
            {#if emailErrors.email}<p class="field-error">{emailErrors.email}</p>{/if}
          </div>
          <PasswordInput
            bind:value={emailCurrentPwd}
            error={emailErrors.current}
            label="Current password"
            name="email-current-pwd"
            autocomplete="current-password"
          />
          {#if emailErrors.form}<p class="field-error">{emailErrors.form}</p>{/if}
          <div class="section-footer">
            <button
              type="button"
              class="btn-ghost-sm"
              onclick={() => {
                showEmailForm = false;
                newEmail = currentEmail;
                emailErrors = { email: "", current: "", form: "" };
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              class="btn-save"
              onclick={requestEmailChange}
              disabled={requestingEmailChange || !emailDirty}
            >
              {#if requestingEmailChange}<span class="spinner"></span>{/if}
              {requestingEmailChange ? "Sending…" : "Send confirmation link"}
            </button>
          </div>
        </div>
      {/if}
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
          <PasswordInput
            bind:value={currentPwd}
            error={pwdErrors.current}
            label="Current password"
            name="current-pwd"
            autocomplete="current-password"
          />
          <div class="form-row">
            <PasswordInput
              bind:value={newPwd}
              error={pwdErrors.new}
              label="New password"
              name="new-pwd"
              autocomplete="new-password"
              showStrength={true}
            />
            <PasswordInput
              bind:value={confirmPwd}
              error={pwdErrors.confirm}
              label="Confirm new password"
              name="confirm-pwd"
              autocomplete="new-password"
            />
          </div>
          <PasswordGenerator
            onapply={(pwd: string) => {
              newPwd = pwd;
              confirmPwd = pwd;
            }}
          />
          <p class="field-hint">
            Locked out instead? Use the <a href="/forgot-password" class="link-inline"
              >forgot password</a
            > flow.
          </p>
          {#if pwdErrors.form}<p class="field-error">{pwdErrors.form}</p>{/if}
          <div class="section-footer">
            <button class="btn-save" onclick={changePassword} disabled={changingPwd}>
              {#if changingPwd}<span class="spinner"></span>{/if}
              {changingPwd ? "Changing…" : "Change password"}
            </button>
          </div>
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

  /* Hero */
  .profile-hero {
    display: flex;
    align-items: center;
    gap: 1.25rem;
    margin-bottom: 0.5rem;
    padding: 1.5rem 0;
    border-bottom: 1px solid var(--border);
  }

  .profile-hero__avatar {
    position: relative;
    flex-shrink: 0;
  }

  .avatar-loading {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: var(--surface-subtle);
    opacity: 0.5;
  }

  .verified {
    color: var(--warning);
    font-weight: 600;
  }

  .verified--yes {
    color: var(--success);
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

  .section-footer--grouped {
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-top: 0.25rem;
    padding-top: 1.25rem;
    border-top: 1px dashed var(--border);
  }

  .save-hint {
    min-height: 1.25rem;
  }

  .profile-group {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    padding: 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  /* Avatar */
  .avatar-img,
  .avatar-initials {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .avatar-img--lg,
  .avatar-initials--lg {
    width: 68px;
    height: 68px;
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

  .avatar-initials--lg {
    font-size: 1.375rem;
  }

  .avatar-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .avatar-option {
    padding: 2px;
    border: 2px solid transparent;
    border-radius: 50%;
    background: none;
    cursor: pointer;
    line-height: 0;
    transition: border-color var(--duration-fast);
  }

  .avatar-option:hover {
    border-color: var(--border-strong);
  }

  .avatar-option--selected {
    border-color: var(--brand);
  }

  .avatar-option__img {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    object-fit: cover;
    display: block;
  }

  .avatar-actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-top: 0.5rem;
  }

  .avatar-file {
    font-size: 0.8125rem;
    color: var(--text-secondary);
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

  .email-change {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    margin-top: 0.5rem;
    padding: 0.875rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .email-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .email-current {
    font-size: 0.9375rem;
    font-weight: 600;
    font-family: var(--font-mono);
    color: var(--text-primary);
    margin: 0 0 4px;
    word-break: break-all;
  }

  .notice {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.875rem 1rem;
    border-radius: var(--radius-lg);
    border: 1px solid var(--success-border, var(--border));
    background: var(--success-subtle);
  }

  .notice__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--success);
    margin: 0;
  }

  .notice__body {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .btn-ghost-sm {
    padding: 0.375rem 0.75rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    white-space: nowrap;
  }

  .btn-ghost-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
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
