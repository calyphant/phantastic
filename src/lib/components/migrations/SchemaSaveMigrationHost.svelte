<script lang="ts">
  import { goto } from "$app/navigation";
  import { toast } from "$lib/stores/toast.svelte";
  import type { SchemaMutationFlow } from "$lib/stores/schema-mutation.svelte";
  import type { MigrationsApi } from "$lib/api/engine/migrations";
  import type { MigrationGeneratedBy, MigrationResponse } from "$lib/api/types";
  import MigrationSaveChangeModal from "./MigrationSaveChangeModal.svelte";

  let {
    mutation,
    api,
    workspaceSlug,
    connectionId,
    token = null,
    generatedBy = "diff",
    onCreated,
  }: {
    mutation: SchemaMutationFlow;
    api: MigrationsApi;
    workspaceSlug: string;
    connectionId: string;
    token?: string | null;
    generatedBy?: MigrationGeneratedBy;
    onCreated?: (migration: MigrationResponse) => Promise<void> | void;
  } = $props();

  async function created(migration: MigrationResponse) {
    mutation.closeSaveChangeModal();
    await onCreated?.(migration);
    toast.success("Migration created", migration.version || migration.label);
    await goto(`/w/${workspaceSlug}/connections/${connectionId}/migrations/${migration.id}`);
  }
</script>

<MigrationSaveChangeModal
  open={mutation.saveChangeModalOpen}
  {api}
  {connectionId}
  {token}
  sql={mutation.saveChangeSql}
  {generatedBy}
  initialLabel={mutation.saveChangeSuggestedLabel}
  affectedObjects={mutation.saveChangeAffectedObjects}
  currentSchemaEpoch={mutation.saveChangeCurrentSchemaEpoch}
  clientSchemaEpoch={mutation.saveChangeClientSchemaEpoch}
  onClose={mutation.closeSaveChangeModal}
  onCreated={created}
/>
