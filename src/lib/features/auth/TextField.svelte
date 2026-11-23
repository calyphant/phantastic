<script lang="ts">
  import MailIcon from "@lucide/svelte/icons/mail";
  import UserIcon from "@lucide/svelte/icons/user";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";

  // A text input for the auth forms: an icon, a label above and its error below, wired together
  // (`aria-invalid`, `aria-describedby`). An email is trimmed when the field loses focus, so
  // autofill and paste do not leave a space that fails an otherwise good address.
  let {
    value = $bindable(""),
    name,
    label,
    kind,
    placeholder,
    autocomplete,
    maxlength,
    error = null,
    readonly = false,
  }: {
    value?: string;
    name: string;
    label: string;
    kind: "email" | "name";
    placeholder?: string;
    autocomplete?: "email" | "name" | "username";
    maxlength?: number;
    error?: string | null;
    readonly?: boolean;
  } = $props();

  const id = $derived(`f-${name}`);
</script>

<div class="flex flex-col gap-2">
  <Label for={id} class="text-[13px] font-medium">{label}</Label>
  <div class="relative">
    {#if kind === "email"}
      <MailIcon
        class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-muted"
        aria-hidden="true"
      />
    {:else}
      <UserIcon
        class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-muted"
        aria-hidden="true"
      />
    {/if}
    <Input
      {id}
      {name}
      type={kind === "email" ? "email" : "text"}
      inputmode={kind === "email" ? "email" : undefined}
      bind:value
      {placeholder}
      {autocomplete}
      {maxlength}
      {readonly}
      required
      spellcheck={false}
      autocapitalize={kind === "email" ? "off" : "words"}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
      class="h-10 pl-9"
      onblur={() => {
        if (kind === "email") value = value.trim();
      }}
    />
  </div>
  {#if error}
    <p id="{id}-error" class="text-[13px] text-destructive" data-testid="{name}-error">{error}</p>
  {/if}
</div>
