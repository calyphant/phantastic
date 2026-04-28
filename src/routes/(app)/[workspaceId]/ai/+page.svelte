<script lang="ts">
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import * as ai from '$lib/api/ai';
  import type { AiQuota } from '$lib/api/types';

  import type { PageData } from './$types';
  let { data }: { data: PageData } = $props();
  const connectionId = $derived(workspaceState.currentConnectionId);

  let prompt = $state('');
  let generatedSql = $state('');
  let generating = $state(false);
  let quota = $state<AiQuota | null>(null);
  let loadingQuota = $state(true);

  async function loadQuota() {
    if (!authState.accessToken) return;
    loadingQuota = true;
    const r = await ai.getAiQuota({ token: authState.accessToken });
    loadingQuota = false;
    if (r.ok) quota = r.data;
  }

  $effect(() => { loadQuota(); });

  async function generate() {
    if (!prompt.trim() || !connectionId || !authState.accessToken) return;
    if (quota && quota.remaining <= 0) {
      pushToast({ level: 'warning', title: 'AI quota exhausted', body: 'Upgrade your plan for more AI calls.' });
      return;
    }
    generating = true;
    generatedSql = '';
    try {
      const resp = await ai.generateSql(connectionId, { natural_language: prompt.trim() }, { token: authState.accessToken });
      if (!resp.ok) { pushToast({ level: 'error', title: 'AI generation failed' }); generating = false; return; }
      const reader = resp.body?.getReader();
      const decoder = new TextDecoder();
      if (!reader) { generating = false; return; }
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });
        for (const line of text.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          try {
            const parsed = JSON.parse(line.slice(6));
            if (parsed.type === 'chunk') generatedSql += parsed.text;
            else if (parsed.type === 'error') { pushToast({ level: 'error', title: parsed.error }); break; }
          } catch { /* skip */ }
        }
      }
      loadQuota(); // Refresh remaining
    } catch { pushToast({ level: 'error', title: 'AI stream failed' }); }
    generating = false;
  }
</script>

<svelte:head><title>AI Assistant — {data.workspace.name}</title></svelte:head>

<div style="max-width:800px;">
  <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">AI Assistant</h1>
  <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0 0 20px;">Generate SQL from natural language.</p>

  {#if loadingQuota}
    <div style="display:flex;justify-content:center;padding:24px;"><Spinner size="sm" /></div>
  {:else if quota}
    <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:16px;">
      {quota.remaining} / {quota.daily_limit} AI calls remaining today
      <div style="height:4px;background:var(--border);border-radius:2px;margin-top:4px;">
        <div style="height:100%;background:var(--accent);border-radius:2px;width:{Math.max(0, (quota.remaining / quota.daily_limit) * 100)}%;transition:width 0.3s;"></div>
      </div>
    </div>
  {/if}

  <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:20px;margin-bottom:16px;">
    <textarea bind:value={prompt} placeholder="Describe what you want to query… e.g. 'Show me the top 10 users by order count'" rows="3" style="width:100%;padding:12px;font-size:0.8125rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);outline:none;resize:vertical;margin-bottom:12px;"></textarea>
    <div style="display:flex;justify-content:flex-end;">
      <Button variant="primary" size="sm" loading={generating} disabled={!prompt.trim()} onclick={generate}>Generate SQL</Button>
    </div>
  </div>

  {#if generatedSql}
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;">
      <div style="padding:8px 16px;font-size:0.6875rem;font-weight:600;color:var(--text-muted);text-transform:uppercase;border-bottom:1px solid var(--border);">Generated SQL</div>
      <pre style="padding:16px;margin:0;font-size:0.75rem;font-family:var(--font-mono);color:var(--text-primary);overflow-x:auto;line-height:1.6;">{generatedSql}</pre>
      <div style="padding:8px 16px;border-top:1px solid var(--border);display:flex;gap:8px;justify-content:flex-end;">
        <Button variant="secondary" size="sm" onclick={() => navigator.clipboard.writeText(generatedSql).then(() => pushToast({ level: 'success', title: 'Copied' }))}>Copy</Button>
      </div>
    </div>
  {/if}
</div>
