<script lang="ts">
  import { defaults, superForm } from "sveltekit-superforms";
  import { zAccessRequestBody } from "#lib/api/index.ts";
  import { formSchema } from "./schema.ts";

  // A form with no constraint of its own: every limit below comes from the generated schema.
  const schema = formSchema(zAccessRequestBody);
  const { form, errors, constraints, enhance } = superForm(defaults(schema.server), {
    SPA: true,
    validators: schema.client,
  });
</script>

<form method="POST" use:enhance novalidate>
  <label for="ticket">Ticket</label>
  <input id="ticket" name="ticket" bind:value={$form.ticket} {...$constraints.ticket} />
  {#if $errors.ticket}<p data-testid="ticket-error">{$errors.ticket[0]}</p>{/if}
  <label for="reason">Reason</label>
  <input id="reason" name="reason" bind:value={$form.reason} {...$constraints.reason} />
  {#if $errors.reason}<p data-testid="reason-error">{$errors.reason[0]}</p>{/if}
  <button type="submit">Request access</button>
</form>
