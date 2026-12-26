<script lang="ts">
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import type { QueryRefusalCode } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";

  // Renders 400 `QueryRefusalCode` refusals without mutating the editor SQL (Phase 7 D7, Q94).
  let {
    code,
    message,
    statementCount = null,
    statementIndex = null,
    onRunInstead,
    onExplainPlain,
  }: {
    code: QueryRefusalCode;
    message: string;
    statementCount?: number | null;
    statementIndex?: number | null;
    onRunInstead?: () => void;
    onExplainPlain?: () => void;
  } = $props();

  const canRunInstead = $derived(
    (code === "STREAM_READ_ONLY" || code === "MULTI_STATEMENT_NOT_SUPPORTED") &&
      Boolean(onRunInstead)
  );
  const canExplainPlain = $derived(
    code === "SCHEMA_CHANGE_NOT_EXPLAINABLE" && Boolean(onExplainPlain)
  );
</script>

<Alert.Root variant="destructive" role="alert" data-slot="query-refusal" data-code={code}>
  <TriangleAlertIcon aria-hidden="true" />
  <Alert.Title>{code}</Alert.Title>
  <Alert.Description class="grid gap-2">
    <p>{message}</p>
    {#if statementIndex !== null && statementCount !== null}
      <p class="text-xs font-medium">
        {m.query_refusal_statement_single({ index: statementIndex + 1, count: statementCount })}
      </p>
    {:else if statementIndex !== null}
      <p class="text-xs font-medium">{m.query_batch_statement({ n: statementIndex + 1 })}</p>
    {/if}
    {#if canRunInstead}
      <Button variant="outline" size="sm" class="w-fit" onclick={() => onRunInstead?.()}>
        {m.query_refusal_run_instead()}
      </Button>
    {:else if canExplainPlain}
      <Button variant="outline" size="sm" class="w-fit" onclick={() => onExplainPlain?.()}>
        {m.query_refusal_explain_plain()}
      </Button>
    {/if}
  </Alert.Description>
</Alert.Root>
