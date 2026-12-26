<script lang="ts">
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { isApiError, type SaveQueryRequest } from "#lib/api/index.ts";
  import { m } from "#paraglide/messages.js";

  // Validates saved-query inputs to API bounds (name 1..255, sql 1..100000, description <=2000,
  // tags <=20) and refuses close while saving (Phase 7 D15, C25).
  let {
    open = $bindable(false),
    sql,
    onSave,
  }: {
    open?: boolean;
    sql: string;
    onSave: (body: SaveQueryRequest, signal: AbortSignal) => Promise<void>;
  } = $props();

  const fieldId = $props.id();
  let name = $state("");
  let description = $state("");
  let tagsText = $state("");
  let isPublic = $state(false);
  let pending = $state(false);
  let error = $state<string | null>(null);
  let controller: AbortController | null = null;

  $effect(() => () => controller?.abort());

  const parsedTags = $derived([
    ...new Set(
      tagsText
        .split(",")
        .map((t) => t.trim())
        .filter((t) => t.length > 0)
    ),
  ]);
  const valid = $derived(
    name.trim().length >= 1 &&
      name.trim().length <= 255 &&
      sql.trim().length >= 1 &&
      sql.length <= 100_000 &&
      description.length <= 2000 &&
      parsedTags.length <= 20
  );

  function setOpen(next: boolean) {
    if (!next && pending) return;
    open = next;
    if (!next) {
      controller?.abort();
      controller = null;
      error = null;
      name = "";
      description = "";
      tagsText = "";
      isPublic = false;
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!valid || pending) return;
    pending = true;
    error = null;
    const ac = new AbortController();
    controller = ac;
    try {
      await onSave(
        {
          name: name.trim(),
          sql,
          description: description.trim() || null,
          tags: parsedTags,
          is_public: isPublic,
        },
        ac.signal
      );
      if (ac.signal.aborted) return;
      pending = false;
      setOpen(false);
    } catch (err) {
      if (ac.signal.aborted) {
        pending = false;
        return;
      }
      pending = false;
      if (isApiError(err) && err.status === 402) {
        error = m.saved_limit_reached();
      } else {
        error = err instanceof Error ? err.message : m.saved_limit_reached();
      }
    } finally {
      if (controller === ac) controller = null;
    }
  }
</script>

<Dialog.Root bind:open={() => open, setOpen}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>{m.saved_dialog_title()}</Dialog.Title>
    </Dialog.Header>
    <form class="grid gap-3" onsubmit={submit}>
      <div class="grid gap-1.5">
        <Label for="{fieldId}-name">{m.saved_name()}</Label>
        <Input id="{fieldId}-name" bind:value={name} maxlength={255} required disabled={pending} />
      </div>
      <div class="grid gap-1.5">
        <Label for="{fieldId}-desc">{m.saved_description()}</Label>
        <Input id="{fieldId}-desc" bind:value={description} maxlength={2000} disabled={pending} />
      </div>
      <div class="grid gap-1.5">
        <Label for="{fieldId}-tags">{m.saved_tags()}</Label>
        <Input id="{fieldId}-tags" bind:value={tagsText} disabled={pending} />
      </div>
      <div class="flex items-center gap-2">
        <Checkbox id="{fieldId}-public" bind:checked={isPublic} disabled={pending} />
        <Label for="{fieldId}-public">{m.saved_is_public()}</Label>
      </div>
      {#if pending}
        <p class="text-xs text-muted-foreground" role="status">{m.saved_saving_locked()}</p>
      {/if}
      {#if error}
        <p class="text-xs text-destructive" role="alert">{error}</p>
      {/if}
      <Dialog.Footer>
        <Button type="button" variant="outline" disabled={pending} onclick={() => setOpen(false)}>
          {m.query_cancel()}
        </Button>
        <Button type="submit" disabled={!valid || pending}>
          {m.saved_save_submit()}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
