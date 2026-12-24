<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import KeyRoundIcon from "@lucide/svelte/icons/key-round";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import XIcon from "@lucide/svelte/icons/x";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { suggestPassword } from "#lib/domain/password/suggest.ts";
  import { m } from "#paraglide/messages.js";

  // Offers a generated password beside the field. Nothing is generated until it is asked for, so
  // the server never renders one. The password is shown, copied on request, and handed to the
  // form only when the person chooses "Use this password".
  let { onuse }: { onuse: (password: string) => void } = $props();

  let suggested = $state("");
  let copied = $state(false);
  let used = $state(false);
  /** Whether the last "Use" also reached the clipboard; false when the browser refused it. */
  let usedCopied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flash = (set: (value: boolean) => void) => {
    set(true);
    clearTimeout(timer);
    timer = setTimeout(() => set(false), 1800);
  };

  async function copy(value: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // No clipboard (an insecure page, a denied permission): the password is still on screen.
      return false;
    }
  }

  function generate() {
    suggested = suggestPassword();
    copied = false;
    used = false;
  }

  async function copyIt() {
    if (await copy(suggested)) flash((v) => (copied = v));
  }

  // The password is in the field now, so the panel steps aside a moment after it says so.
  async function use() {
    const value = suggested;
    onuse(value);
    // Called straight from the click, so the browser still counts it as the person's action.
    usedCopied = await copy(value);
    used = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      suggested = "";
      used = false;
      usedCopied = false;
      copied = false;
    }, 1800);
  }

  $effect(() => () => clearTimeout(timer));
</script>

<div class="flex flex-col gap-2">
  {#if !suggested}
    <button
      type="button"
      onclick={generate}
      class="inline-flex w-fit items-center gap-1.5 rounded-md text-[13px] font-medium text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <KeyRoundIcon class="size-3.5" aria-hidden="true" />
      {m.auth_gen_trigger()}
    </button>
  {:else}
    <div
      role="group"
      aria-label={m.auth_gen_label()}
      class="flex flex-col gap-3 rounded-lg border bg-surface-subtle p-3"
    >
      <div class="flex items-center justify-between gap-2">
        <code
          data-testid="generated"
          class="min-w-0 font-mono text-[15px] font-medium tracking-wider break-all text-foreground select-all"
          >{suggested}</code
        >
        <Tooltip.Provider delayDuration={200}>
          <div class="flex shrink-0 items-center gap-0.5">
            <Tooltip.Root>
              <Tooltip.Trigger>
                {#snippet child({ props })}
                  <Button
                    {...props}
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onclick={(event) => {
                      (props.onclick as ((e: MouseEvent) => void) | undefined)?.(event);
                      generate();
                    }}
                    aria-label={m.auth_gen_regenerate()}
                  >
                    <RefreshCwIcon aria-hidden="true" />
                  </Button>
                {/snippet}
              </Tooltip.Trigger>
              <Tooltip.Content>{m.auth_gen_regenerate()}</Tooltip.Content>
            </Tooltip.Root>
            <Tooltip.Root>
              <Tooltip.Trigger>
                {#snippet child({ props })}
                  <Button
                    {...props}
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onclick={(event) => {
                      (props.onclick as ((e: MouseEvent) => void) | undefined)?.(event);
                      copyIt();
                    }}
                    aria-label={copied ? m.auth_gen_copied() : m.auth_gen_copy()}
                  >
                    {#if copied}<CheckIcon aria-hidden="true" />{:else}<CopyIcon
                        aria-hidden="true"
                      />{/if}
                  </Button>
                {/snippet}
              </Tooltip.Trigger>
              <Tooltip.Content>{copied ? m.auth_gen_copied() : m.auth_gen_copy()}</Tooltip.Content>
            </Tooltip.Root>
            <Tooltip.Root>
              <Tooltip.Trigger>
                {#snippet child({ props })}
                  <Button
                    {...props}
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onclick={(event) => {
                      (props.onclick as ((e: MouseEvent) => void) | undefined)?.(event);
                      suggested = "";
                    }}
                    aria-label={m.auth_gen_close()}
                  >
                    <XIcon aria-hidden="true" />
                  </Button>
                {/snippet}
              </Tooltip.Trigger>
              <Tooltip.Content>{m.auth_gen_close()}</Tooltip.Content>
            </Tooltip.Root>
          </div>
        </Tooltip.Provider>
      </div>
      <p class="text-xs text-text-secondary">{m.auth_gen_hint()}</p>
      <Button type="button" size="sm" onclick={use} disabled={used} class="w-full">
        {#if used}<CheckIcon aria-hidden="true" />{usedCopied
            ? m.auth_gen_used()
            : m.auth_gen_used_only()}{:else}{m.auth_gen_use()}{/if}
      </Button>
      <span class="sr-only" aria-live="polite"
        >{used ? (usedCopied ? m.auth_gen_used() : m.auth_gen_used_only()) : ""}</span
      >
    </div>
  {/if}
</div>
