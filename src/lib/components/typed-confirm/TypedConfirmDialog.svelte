<script lang="ts">
  import type { Snippet } from "svelte";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { m } from "#paraglide/messages.js";

  // For changes that destroy data or lower security: the person types the name of what goes.
  // The match is exact, with no trimming and no case folding, because `Users` and `users` are
  // different tables in PostgreSQL and a near miss must not pass.

  let {
    open = $bindable(false),
    title,
    target,
    consequence,
    confirmLabel,
    expected,
    confirmDisabled = false,
    cancellable = true,
    onConfirm,
    children,
  }: {
    open?: boolean;
    title: string;
    target: string;
    consequence: string;
    confirmLabel: string;
    /** What must be typed, character for character: usually `target`. */
    expected: string;
    /** Holds the action back for another reason too (an expired token). */
    confirmDisabled?: boolean;
    /** See `ConfirmDialog`: `false` holds the dialog open while work that cannot stop runs. */
    cancellable?: boolean;
    onConfirm: (signal: AbortSignal) => Promise<void> | void;
    children?: Snippet;
  } = $props();

  const id = $props.id();
  let typed = $state("");
  let field = $state<HTMLInputElement | null>(null);
  const matches = $derived(typed === expected);

  $effect(() => {
    // Every opening starts empty, so an earlier answer never confirms a new question.
    if (!open) typed = "";
  });
</script>

<ConfirmDialog
  bind:open
  {title}
  {target}
  {consequence}
  {confirmLabel}
  confirmDisabled={!matches || confirmDisabled}
  {cancellable}
  initialFocus={() => field}
  {onConfirm}
>
  <div class="grid gap-2">
    <Label for="{id}-typed">{m.confirm_type_to_confirm({ expected })}</Label>
    <Input
      bind:ref={field}
      bind:value={typed}
      id="{id}-typed"
      autocomplete="off"
      autocapitalize="off"
      spellcheck={false}
      class="font-mono"
      aria-describedby="{id}-hint"
    />
    <p id="{id}-hint" class="text-xs text-muted-foreground" aria-live="polite">
      {matches ? m.confirm_typed_matches() : m.confirm_typed_exact()}
    </p>
  </div>
  {@render children?.()}
</ConfirmDialog>
