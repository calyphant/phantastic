<script lang="ts">
	let { errors } = $props();
</script>

<main class="mx-auto max-w-xl p-8">
	<h1>Something went wrong</h1>
	<p>{errors?.message ?? 'Unexpected application error.'}</p>
</main>
