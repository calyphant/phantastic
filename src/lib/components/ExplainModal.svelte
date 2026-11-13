<script lang="ts">
  import type { ErrorTreatment } from "#lib/utils/migrations-error-treatment.ts";

  type Props = {
    treatment: Extract<ErrorTreatment, { kind: "explain_modal" }> | null;
    onClose: () => void;
  };
  
  let { treatment, onClose }: Props = $props();
</script>

{#if treatment}
  <div class="modal-backdrop" role="presentation" tabindex="-1" onclick={onClose} onkeydown={(e) => e.key === "Escape" && onClose()}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head">
        <h2 class="modal__title">{treatment.title}</h2>
      </div>
      <div class="modal__body">
        <p class="modal__text">{treatment.message}</p>
        {#if treatment.nextActions && treatment.nextActions.length > 0}
          <ul class="modal__list" style="margin-top:1rem; padding-left:1.5rem; color:var(--text-secondary)">
            {#each treatment.nextActions as action}
              <li>{action}</li>
            {/each}
          </ul>
        {/if}
      </div>
      <div class="modal__footer">
        <button class="btn btn-primary" onclick={onClose}>Understood</button>
      </div>
    </div>
  </div>
{/if}
