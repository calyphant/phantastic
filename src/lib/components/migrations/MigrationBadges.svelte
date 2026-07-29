<script lang="ts">
  import type { MigrationApprovalStatus, MigrationRiskLevel } from "$lib/api/types";

  type BadgeKind = "status" | "risk" | "conflict" | "approval" | "lock" | "policy" | "readonly";
  let {
    kind,
    label,
    value = null,
    active = true,
  }: {
    kind: BadgeKind;
    label: string;
    value?: MigrationRiskLevel | MigrationApprovalStatus | string | null;
    active?: boolean;
  } = $props();

  const classes = $derived(
    `migration-badge migration-badge--${kind} migration-badge--${active ? "active" : "muted"}`
  );
  const accessible = $derived(`${label}${value ? `: ${value}` : ""}${active ? "" : " (inactive)"}`);
</script>

<span class={classes} aria-label={accessible} data-kind={kind}
  >{label}{#if value}<strong>{value}</strong>{/if}</span
>

<style>
  .migration-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    border-radius: 999px;
    padding: 0.2rem 0.55rem;
    border: 1px solid var(--border, #d7dde8);
    font-size: 0.78rem;
    font-weight: 650;
  }
  .migration-badge--muted {
    opacity: 0.55;
  }
  .migration-badge--risk,
  .migration-badge--conflict,
  .migration-badge--policy {
    background: #fff7ed;
    color: #9a3412;
  }
  .migration-badge--status,
  .migration-badge--approval {
    background: #eef6ff;
    color: #075985;
  }
  .migration-badge--lock,
  .migration-badge--readonly {
    background: #f1f5f9;
    color: #475569;
  }
</style>
