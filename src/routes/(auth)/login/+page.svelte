<script lang="ts">
	import Button from '$lib/components/primitives/Button.svelte';
	import Input from '$lib/components/primitives/Input.svelte';
	let { form } = $props();
</script>

<main class="mx-auto mt-20 max-w-md card p-6">
	<h1>Welcome back</h1>
	<form method="POST" class="mt-4 flex flex-col gap-3">
		<label class="label" for="email">Email</label>
		<Input id="email" name="email" type="email" placeholder="you@company.com" />
		<label class="label" for="password">Password</label>
		<Input id="password" name="password" type="password" placeholder="••••••••" />
		{#if form?.invalid}<p class="field-error">Invalid credentials.</p>{/if}
		<Button type="submit">Sign in</Button>
	</form>
</main>
