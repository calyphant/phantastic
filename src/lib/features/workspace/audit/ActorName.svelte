<script lang="ts">
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { m } from "#paraglide/messages.js";
  import type { Actor } from "./entries.ts";

  // Who acted on an audit row (D2): a member by name, the system, Calyphant support, or Unknown
  // for someone who has left the workspace.

  let { actor }: { actor: Actor } = $props();
</script>

{#if actor.kind === "member"}{actor.name}{:else if actor.kind === "support"}{actor.label}{:else if actor.kind === "system"}{m.audit_actor_system()}{:else}<Unknown
    reason={m.audit_actor_unknown_reason()}
  />{/if}
