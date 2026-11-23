<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import CircleIcon from "@lucide/svelte/icons/circle";
  import EyeIcon from "@lucide/svelte/icons/eye";
  import EyeOffIcon from "@lucide/svelte/icons/eye-off";
  import LockIcon from "@lucide/svelte/icons/lock";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { checksOf, PASSWORD_MAX, problemsOf } from "#lib/domain/password/policy.ts";
  import { strengthOf } from "#lib/domain/password/strength.ts";
  import { m } from "#paraglide/messages.js";
  import PasswordGenerator from "./PasswordGenerator.svelte";
  import StrengthMeter from "./StrengthMeter.svelte";

  // One password input for every auth form. `current` is a password being typed to sign in: no
  // checklist, no meter, no generator, and no hint about how passwords are built. `new` is a
  // password being chosen: the requirements, the strength bar and the generator.
  let {
    value = $bindable(""),
    name,
    label,
    mode,
    email,
    error = null,
    generator = false,
    autocomplete,
    onuse,
  }: {
    value?: string;
    name: string;
    label: string;
    mode: "current" | "new";
    /** The address being used, so a password that holds its name is refused. */
    email?: string;
    error?: string | null;
    /** Offer the generator beside the field (new passwords only). */
    generator?: boolean;
    autocomplete?: "current-password" | "new-password";
    /** Called with a password the generator filled in, so a confirm field can follow. */
    onuse?: (password: string) => void;
  } = $props();

  let revealed = $state(false);
  let focused = $state(false);
  const isNew = $derived(mode === "new");

  const checks = $derived(checksOf(value));
  const problems = $derived(problemsOf(value, email));
  const strength = $derived(strengthOf(value, email));

  const RULES = [
    ["length", m.auth_rule_length],
    ["lower", m.auth_rule_lower],
    ["upper", m.auth_rule_upper],
    ["digit", m.auth_rule_digit],
    ["symbol", m.auth_rule_symbol],
  ] as const;
  /** Rules that only appear once they are broken: they are not part of choosing a password. */
  const EXTRA = [
    ["whitespace", m.auth_rule_whitespace],
    ["common", m.auth_rule_common],
    ["repeats", m.auth_rule_repeats],
    ["contains_email", m.auth_rule_contains_email],
    ["too_long", m.auth_rule_too_long],
  ] as const;

  const showRules = $derived(isNew && (focused || value.length > 0 || error !== null));
  const id = $derived(`pw-${name}`);

  function use(password: string) {
    value = password;
    revealed = true;
    onuse?.(password);
  }
</script>

<div class="flex flex-col gap-2">
  <Label for={id} class="text-[13px] font-medium">{label}</Label>
  <div class="relative">
    <LockIcon
      class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-muted"
      aria-hidden="true"
    />
    <Input
      {id}
      {name}
      type={revealed ? "text" : "password"}
      bind:value
      {autocomplete}
      required
      maxlength={PASSWORD_MAX + 1}
      spellcheck={false}
      autocapitalize="off"
      autocorrect="off"
      aria-invalid={error ? true : undefined}
      aria-describedby={[error ? `${id}-error` : "", isNew ? `${id}-rules` : ""]
        .filter(Boolean)
        .join(" ") || undefined}
      class="h-10 pr-10 pl-9"
      onfocus={() => (focused = true)}
      onblur={() => (focused = false)}
    />
    <button
      type="button"
      onclick={() => (revealed = !revealed)}
      aria-label={revealed ? m.auth_hide_password() : m.auth_show_password()}
      aria-pressed={revealed}
      class="absolute top-1/2 right-1.5 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-text-muted outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {#if revealed}<EyeOffIcon class="size-4" aria-hidden="true" />{:else}<EyeIcon
          class="size-4"
          aria-hidden="true"
        />{/if}
    </button>
  </div>

  {#if error}
    <p id="{id}-error" class="text-[13px] text-destructive" data-testid="{name}-error">{error}</p>
  {/if}

  {#if isNew}
    {#if value.length > 0}
      <StrengthMeter level={strength.level} id="{id}-strength" />
    {/if}

    <div id="{id}-rules" class={showRules ? "block" : "sr-only"}>
      <p class="sr-only">{m.auth_rules_label()}</p>
      <ul class="grid gap-x-4 gap-y-1 sm:grid-cols-2">
        {#each RULES as [rule, text] (rule)}
          <li
            class={[
              "flex items-center gap-1.5 text-xs",
              checks[rule] ? "text-foreground" : "text-text-secondary",
            ]}
            data-rule={rule}
            data-met={checks[rule]}
          >
            {#if checks[rule]}
              <CheckIcon class="size-3.5 shrink-0 text-success" aria-hidden="true" />
            {:else}
              <CircleIcon class="size-3.5 shrink-0 text-text-muted" aria-hidden="true" />
            {/if}
            {text()}
            <span class="sr-only">{checks[rule] ? m.auth_rule_met() : m.auth_rule_unmet()}</span>
          </li>
        {/each}
        {#each EXTRA as [rule, text] (rule)}
          {#if problems.includes(rule)}
            <li class="flex items-center gap-1.5 text-xs text-destructive" data-rule={rule}>
              <CircleIcon class="size-3.5 shrink-0" aria-hidden="true" />
              {text()}
              <span class="sr-only">{m.auth_rule_unmet()}</span>
            </li>
          {/if}
        {/each}
      </ul>
    </div>

    {#if generator}
      <PasswordGenerator onuse={use} />
    {/if}
  {/if}
</div>
