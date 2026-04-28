<script lang="ts">
	import ConnectionManager from '$lib/components/domains/connections/ConnectionManager.svelte';
	let { data } = $props();
</script>

<ConnectionManager token={data.accessToken} />
