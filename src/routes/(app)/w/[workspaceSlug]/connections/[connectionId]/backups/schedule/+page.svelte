<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/schedule/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type { BackupsScheduleResponse, ConnectionResponse } from "$lib/api";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const conn = $derived($page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);
  const workspaceTier = $derived($page.data?.workspace?.billing_tier ?? "explorer");

  // ── Tier gate ──
  const isTeamPlus = $derived(["team", "mega_team", "enterprise"].includes(workspaceTier));

  // ── State ──
  let schedule = $state<BackupsScheduleResponse | null>(null);
  let loading = $state(true);
  let saving = $state(false);
  let deleting = $state(false);
  let fetchError = $state("");
  let showDelete = $state(false);

  // ── Schedule form ──
  // We build cron from structured dropdowns — never raw text input
  let minute = $state("0");
  let hour = $state("2");
  let dayOfMonth = $state("*");
  let month = $state("*");
  let dayOfWeek = $state("*");
  let labelTpl = $state("Scheduled backup {date}");
  let format = $state<"calyph" | "sql">("calyph");
  let schemaOnly = $state(false);

  // ── Options ──
  const minuteOpts = [
    { v: "0", l: "At the start (:00)" },
    { v: "15", l: "15 minutes past (:15)" },
    { v: "30", l: "30 minutes past (:30)" },
    { v: "45", l: "45 minutes past (:45)" },
  ];

  const hourOpts = Array.from({ length: 24 }, (_, i) => ({
    v: String(i),
    l:
      i === 0
        ? "12:00 AM (midnight)"
        : i < 12
          ? `${i}:00 AM`
          : i === 12
            ? "12:00 PM (noon)"
            : `${i - 12}:00 PM`,
  }));

  const dayOfMonthOpts = [
    { v: "*", l: "Every day" },
    { v: "1", l: "1st of the month" },
    { v: "7", l: "7th of the month" },
    { v: "14", l: "14th of the month" },
    { v: "15", l: "15th (mid-month)" },
    { v: "28", l: "28th of the month" },
  ];

  const monthOpts = [
    { v: "*", l: "Every month" },
    { v: "1", l: "January only" },
    { v: "3", l: "March only" },
    { v: "6", l: "June only" },
    { v: "9", l: "September only" },
    { v: "12", l: "December only" },
    { v: "*/3", l: "Every 3 months (quarterly)" },
    { v: "*/6", l: "Every 6 months (bi-annual)" },
  ];

  const dowOpts = [
    { v: "*", l: "Every day of the week" },
    { v: "1", l: "Mondays only" },
    { v: "2", l: "Tuesdays only" },
    { v: "3", l: "Wednesdays only" },
    { v: "4", l: "Thursdays only" },
    { v: "5", l: "Fridays only" },
    { v: "6", l: "Saturdays only" },
    { v: "0", l: "Sundays only" },
    { v: "1-5", l: "Weekdays (Mon–Fri)" },
    { v: "0,6", l: "Weekends (Sat & Sun)" },
  ];

  // ── Cron expression ──
  const cronExpr = $derived(`${minute} ${hour} ${dayOfMonth} ${month} ${dayOfWeek}`);

  // ── Human-readable summary ──
  const cronHuman = $derived((): string => {
    const h = hourOpts.find((o) => o.v === hour)?.l ?? hour;
    const d = dayOfMonthOpts.find((o) => o.v === dayOfMonth)?.l ?? `day ${dayOfMonth}`;
    const mo = monthOpts.find((o) => o.v === month)?.l ?? month;
    const dw = dowOpts.find((o) => o.v === dayOfWeek)?.l ?? dayOfWeek;

    const timePart = `at ${h}`;
    const dayPart = dayOfWeek !== "*" ? `, ${dw}` : dayOfMonth !== "*" ? `, ${d}` : `, every day`;
    const monthPart =
      month !== "*" ? ` in ${mo.replace(" only", "").replace("Every ", "every ")}` : "";

    return `${timePart}${dayPart}${monthPart}`;
  });

  // ── Preset patterns ──
  const presets = [
    {
      label: "Daily at 2 AM",
      icon: "☀️",
      desc: "Every day, quiet hours",
      apply: () => {
        minute = "0";
        hour = "2";
        dayOfMonth = "*";
        month = "*";
        dayOfWeek = "*";
      },
    },
    {
      label: "Weekly Sunday midnight",
      icon: "📅",
      desc: "Once a week",
      apply: () => {
        minute = "0";
        hour = "0";
        dayOfMonth = "*";
        month = "*";
        dayOfWeek = "0";
      },
    },
    {
      label: "Weekdays at 6 AM",
      icon: "💼",
      desc: "Before the workday starts",
      apply: () => {
        minute = "0";
        hour = "6";
        dayOfMonth = "*";
        month = "*";
        dayOfWeek = "1-5";
      },
    },
    {
      label: "Monthly (1st, 2 AM)",
      icon: "🗓️",
      desc: "Start of each month",
      apply: () => {
        minute = "0";
        hour = "2";
        dayOfMonth = "1";
        month = "*";
        dayOfWeek = "*";
      },
    },
    {
      label: "Quarterly",
      icon: "📊",
      desc: "4 times per year",
      apply: () => {
        minute = "0";
        hour = "3";
        dayOfMonth = "1";
        month = "*/3";
        dayOfWeek = "*";
      },
    },
  ];

  // ── Next run estimate (rough client-side) ──
  function fmtDate(iso: string | null | undefined): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function scopedToast(
    status: number | undefined,
    fallbackTitle: string,
    fallbackMessage?: string
  ) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  // ── Load existing schedule ──
  async function loadSchedule(quiet = false) {
    if (!quiet) {
      loading = true;
    }
    fetchError = "";
    try {
      const res = await api.engine.backups.getSchedule(connId);
      if (res.ok) {
        schedule = res.data;
        // Parse the existing cron into our fields
        if (schedule?.cron) {
          const parts = schedule.cron.split(" ");
          if (parts.length === 5) {
            [minute, hour, dayOfMonth, month, dayOfWeek] = parts;
          }
        }
        if (schedule?.label_template) labelTpl = schedule.label_template;
        if (schedule?.format) format = schedule.format;
        if (schedule?.schema_only !== undefined) schemaOnly = schedule.schema_only;
      } else if (res.meta.status === 404) {
        // No schedule yet — that's fine
        schedule = null;
      } else {
        const scoped = workspaceScopedStatusMessage(res.meta.status);
        fetchError = scoped?.message ?? res.error.error ?? "Couldn't load schedule.";
      }
    } catch {
      fetchError = "Network error.";
    } finally {
      if (!quiet) {
        loading = false;
      }
    }
  }

  // ── Save schedule ──
  async function saveSchedule() {
    if (!isTeamPlus || saving) return;

    // Validate label template
    if (!labelTpl.trim()) {
      toast.error("Label required", "Give your scheduled backups a name template.");
      return;
    }

    saving = true;
    try {
      const res = await api.engine.backups.createOrUpdateSchedule(connId, {
        cron: cronExpr,
        label_template: labelTpl.trim(),
        format,
        schema_only: schemaOnly,
      });

      if (res.ok) {
        // The upsert response is a summary — re-read the full schedule so the
        // status card shows label template, format, and last-run detail.
        toast.success("Schedule saved", `Backups will run ${cronHuman()}.`);
        await loadSchedule(true);
      } else if (res.meta.status === 400) {
        toast.error(
          "Schedule rejected",
          `${res.error.error ?? "Invalid schedule."} Each plan enforces a minimum interval between runs (Team 6h, Business 1h, Enterprise 15m) — space the runs out and try again.`
        );
      } else {
        scopedToast(res.meta.status, "Couldn't save", res.error.error ?? "Something went wrong.");
      }
    } catch {
      toast.error("Network error");
    } finally {
      saving = false;
    }
  }

  // ── Delete schedule ──
  async function deleteSchedule() {
    if (!schedule || deleting) return;
    deleting = true;
    showDelete = false;

    try {
      const res = await api.engine.backups.deleteSchedule(connId);
      if (res.ok) {
        schedule = null;
        toast.success("Schedule removed", "No more automatic backups for this connection.");
      } else {
        scopedToast(res.meta.status, "Couldn't delete", res.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      deleting = false;
    }
  }

  onMount(loadSchedule);
</script>

<svelte:head>
  <title>Backup Schedule — {conn?.name ?? "Connection"}</title>
</svelte:head>

<!-- Delete confirm -->
{#if showDelete}
  <div class="overlay" role="dialog" aria-modal="true">
    <div class="dialog">
      <div class="dialog__icon dialog__icon--error">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path
            d="M6 2h4M2 4h12M5 4v9a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1V4"
            stroke="var(--error)"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </div>
      <div class="dialog__body">
        <h3 class="dialog__title">Remove schedule?</h3>
        <p class="dialog__desc">Automatic backups will stop. Existing backups won't be touched.</p>
      </div>
      <div class="dialog__footer">
        <button class="btn-ghost" onclick={() => (showDelete = false)}>Cancel</button>
        <button class="btn-danger" onclick={deleteSchedule} disabled={deleting}>
          {deleting ? "Removing…" : "Remove schedule"}
        </button>
      </div>
    </div>
  </div>
{/if}

<div class="sched-page">
  <!-- Breadcrumb -->
  <div class="breadcrumb">
    <a href="/w/{slug}/connections/{connId}/backups" class="breadcrumb__link">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path
          d="M9 2L4 7l5 5"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      Backups
    </a>
    <span class="breadcrumb__sep">/</span>
    <span class="breadcrumb__current">Schedule</span>
  </div>

  <!-- Header -->
  <div class="sched-header">
    <div class="sched-header__left">
      <div class="sched-icon {schedule?.enabled ? 'sched-icon--active' : ''}">
        <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
          <circle cx="11" cy="11" r="8.5" stroke="currentColor" stroke-width="1.5" />
          <path
            d="M11 6.5V11l3 2"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </div>
      <div>
        <h1 class="sched-header__title">Backup Schedule</h1>
        <p class="sched-header__sub">Set it and forget it — automatic backups on your terms.</p>
      </div>
    </div>

    <div class="sched-header__right">
      {#if !isTeamPlus}
        <div class="tier-gate">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <rect
              x="1"
              y="6"
              width="12"
              height="7"
              rx="1.5"
              stroke="currentColor"
              stroke-width="1.2"
            />
            <path
              d="M3.5 6V4.5a3.5 3.5 0 0 1 7 0V6"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
          <span>Requires Team plan</span>
          <a href="/w/{slug}/settings/billing" class="tier-gate__link">Upgrade →</a>
        </div>
      {:else if schedule}
        <div
          class="schedule-status {schedule.enabled
            ? 'schedule-status--on'
            : 'schedule-status--off'}"
        >
          <span class="schedule-status__dot"></span>
          <span>{schedule.enabled ? "Active" : "Paused"}</span>
        </div>
        <button class="btn-danger-ghost" onclick={() => (showDelete = true)}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path
              d="M4.5 1.5h4M1.5 3.5h10M3.5 3.5v7a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-7"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Remove
        </button>
      {/if}
    </div>
  </div>

  {#if loading}
    <div class="loading-state">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" class="spin">
        <circle cx="14" cy="14" r="11" stroke="var(--border)" stroke-width="2" />
        <path
          d="M14 3a11 11 0 0 1 11 11"
          stroke="var(--brand)"
          stroke-width="2"
          stroke-linecap="round"
        />
      </svg>
      <p>Loading schedule…</p>
    </div>
  {:else if fetchError}
    <div class="error-state">
      <p>{fetchError}</p>
      <button class="btn-ghost" onclick={() => loadSchedule()}>Retry</button>
    </div>
  {:else}
    <!-- Tier gate for non-Team users -->
    {#if !isTeamPlus}
      <div class="upgrade-wall">
        <div class="upgrade-wall__icon">
          <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
            <rect
              x="4"
              y="17"
              width="28"
              height="16"
              rx="3"
              stroke="var(--warning)"
              stroke-width="1.5"
            />
            <path
              d="M10 17V12a8 8 0 0 1 16 0v5"
              stroke="var(--warning)"
              stroke-width="1.5"
              stroke-linecap="round"
            />
            <circle cx="18" cy="25" r="2" fill="var(--warning)" />
          </svg>
        </div>
        <h2 class="upgrade-wall__title">Scheduled backups are a Team feature</h2>
        <p class="upgrade-wall__desc">
          You're on the <strong>{workspaceTier}</strong> plan right now. Upgrade to Team or above to set
          automatic backup schedules. Your data is important — let the system handle it for you.
        </p>
        <div class="upgrade-wall__actions">
          <a href="/w/{slug}/settings/billing" class="btn-primary">See upgrade options</a>
          <a href="/w/{slug}/connections/{connId}/backups" class="btn-outline">Back to backups</a>
        </div>
        <!-- Show what they'd get -->
        <div class="feature-preview">
          <p class="feature-preview__label">What you'll unlock:</p>
          <div class="feature-preview__grid">
            {#each [["⏰", "Custom cron schedules", "Pick exact times — hourly, daily, weekly"], ["📦", "Both formats", "Calyphant format or plain SQL"], ["🧱", "Schema-only backups", "Structure without the data"], ["🏷️", "Label templates", "Auto-named with date/time"]] as [icon, title, desc] (title)}
              <div class="feature-item">
                <span class="feature-item__icon">{icon}</span>
                <div>
                  <span class="feature-item__title">{title}</span>
                  <span class="feature-item__desc">{desc}</span>
                </div>
              </div>
            {/each}
          </div>
        </div>
      </div>
    {:else}
      <!-- ── Main builder ── -->
      <div class="builder-grid">
        <!-- Left: form -->
        <div class="builder-main">
          <!-- Presets -->
          <div class="section">
            <h2 class="section__title">Quick presets</h2>
            <p class="section__sub">
              Pick one of these to get started fast, or build your own below.
            </p>
            <div class="presets-row">
              {#each presets as preset (preset.label)}
                <button class="preset-btn" onclick={preset.apply} title={preset.desc}>
                  <span class="preset-btn__icon">{preset.icon}</span>
                  <span class="preset-btn__label">{preset.label}</span>
                </button>
              {/each}
            </div>
          </div>

          <div class="section-divider"></div>

          <!-- Time builder -->
          <div class="section">
            <h2 class="section__title">Build your schedule</h2>
            <p class="section__sub">Use the dropdowns — no raw cron needed.</p>

            <div class="cron-builder">
              <!-- Row 1: Minute + Hour -->
              <div class="cron-row">
                <div class="cron-field">
                  <label class="cron-field__label" for="sched-minute">Minute</label>
                  <select id="sched-minute" class="cron-select" bind:value={minute}>
                    {#each minuteOpts as o (o.v)}
                      <option value={o.v}>{o.l}</option>
                    {/each}
                  </select>
                </div>
                <div class="cron-field">
                  <label class="cron-field__label" for="sched-hour">Hour</label>
                  <select id="sched-hour" class="cron-select" bind:value={hour}>
                    {#each hourOpts as o (o.v)}
                      <option value={o.v}>{o.l}</option>
                    {/each}
                  </select>
                </div>
              </div>

              <!-- Row 2: Day of month -->
              <div class="cron-row">
                <div class="cron-field cron-field--wide">
                  <label class="cron-field__label" for="sched-dom">Day of month</label>
                  <select id="sched-dom" class="cron-select" bind:value={dayOfMonth}>
                    {#each dayOfMonthOpts as o (o.v)}
                      <option value={o.v}>{o.l}</option>
                    {/each}
                  </select>
                </div>
                <div class="cron-field cron-field--wide">
                  <label class="cron-field__label" for="sched-dow">Day of week</label>
                  <select id="sched-dow" class="cron-select" bind:value={dayOfWeek}>
                    {#each dowOpts as o (o.v)}
                      <option value={o.v}>{o.l}</option>
                    {/each}
                  </select>
                </div>
              </div>

              <!-- Row 3: Month -->
              <div class="cron-row">
                <div class="cron-field cron-field--wide">
                  <label class="cron-field__label" for="sched-month">Month</label>
                  <select id="sched-month" class="cron-select" bind:value={month}>
                    {#each monthOpts as o (o.v)}
                      <option value={o.v}>{o.l}</option>
                    {/each}
                  </select>
                </div>
              </div>
            </div>

            <!-- Live preview -->
            <div class="cron-preview">
              <div class="cron-preview__expr">
                <span class="cron-preview__label">Cron expression</span>
                <code class="cron-preview__code">{cronExpr}</code>
              </div>
              <div class="cron-preview__human">
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <circle cx="6.5" cy="6.5" r="5.5" stroke="var(--brand)" stroke-width="1.1" />
                  <path
                    d="M6.5 4v2.5L8 8"
                    stroke="var(--brand)"
                    stroke-width="1.2"
                    stroke-linecap="round"
                  />
                </svg>
                Runs {cronHuman()}
              </div>
            </div>
          </div>

          <div class="section-divider"></div>

          <!-- Backup options -->
          <div class="section">
            <h2 class="section__title">Backup options</h2>

            <div class="options-grid">
              <!-- Label template -->
              <div class="option-field">
                <label class="option-field__label" for="sched-label">
                  Label template
                  <span class="option-field__hint"
                    >Use {"{date}"} as a placeholder — replaced at run time</span
                  >
                </label>
                <input
                  id="sched-label"
                  type="text"
                  class="option-input"
                  bind:value={labelTpl}
                  placeholder={"Scheduled backup {date}"}
                  maxlength="80"
                />
                <p class="option-field__preview">
                  Preview: <code>{labelTpl.replace("{date}", "2025-01-15")}</code>
                </p>
              </div>

              <!-- Format -->
              <div class="option-field">
                <span class="option-field__label" id="sched-format-label">Format</span>
                <div class="format-btns" role="group" aria-labelledby="sched-format-label">
                  {#each [["calyph", "Calyphant (.calyph)", "Compressed, fast restore"], ["sql", "Plain SQL (.sql)", "Human-readable"]] as const as [val, lbl, desc] (val)}
                    <label class="format-btn {format === val ? 'format-btn--active' : ''}">
                      <input type="radio" bind:group={format} value={val} class="sr-only" />
                      <span class="format-btn__name">{lbl}</span>
                      <span class="format-btn__desc">{desc}</span>
                    </label>
                  {/each}
                </div>
              </div>

              <!-- Schema only -->
              <div class="check-row">
                <button
                  type="button"
                  class="check-box"
                  class:check-box--checked={schemaOnly}
                  onclick={() => (schemaOnly = !schemaOnly)}
                  aria-pressed={schemaOnly}
                  aria-label="Toggle schema only backups"
                >
                  {#if schemaOnly}
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                      <path
                        d="M2 5l2.5 2.5L8 2"
                        stroke="currentColor"
                        stroke-width="1.5"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                  {/if}
                </button>
                <div class="check-row__text">
                  <span class="check-row__label">Schema only</span>
                  <span class="check-row__desc">
                    Skip the data — just back up the structure. Much smaller files, great for
                    tracking schema changes.
                  </span>
                </div>
              </div>
            </div>
          </div>

          <!-- Save button -->
          <div class="save-row">
            <button class="btn-save" onclick={saveSchedule} disabled={saving || !isTeamPlus}>
              {#if saving}
                <span class="spin-sm"></span>
                Saving…
              {:else if schedule}
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path
                    d="M2 7l3.5 3.5 6.5-6"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                Update schedule
              {:else}
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path
                    d="M7 2v10M2 7h10"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                  />
                </svg>
                Create schedule
              {/if}
            </button>
            <p class="save-row__note">
              Schedules run in UTC. Adjust your hour choice if your team is in a different timezone.
            </p>
          </div>
        </div>

        <!-- Right: status + info -->
        <aside class="builder-aside">
          <!-- Current schedule card -->
          {#if schedule}
            <div class="status-card">
              <div class="status-card__head">
                <span class="status-card__title">Current schedule</span>
                <span class="status-dot {schedule.enabled ? 'status-dot--on' : 'status-dot--off'}"
                ></span>
              </div>
              <div class="status-card__body">
                <div class="status-row">
                  <span class="status-row__label">Expression</span>
                  <code class="status-row__val">{schedule.cron}</code>
                </div>
                <div class="status-row">
                  <span class="status-row__label">Next run</span>
                  <span class="status-row__val">{fmtDate(schedule.next_run)}</span>
                </div>
                {#if schedule.last_run}
                  <div class="status-row">
                    <span class="status-row__label">Last run</span>
                    <span class="status-row__val">{fmtDate(schedule.last_run)}</span>
                  </div>
                {/if}
                <div class="status-row">
                  <span class="status-row__label">Format</span>
                  <span class="status-row__val"
                    >{schedule.format === "calyph" ? "Calyphant" : "SQL"}</span
                  >
                </div>
                <div class="status-row">
                  <span class="status-row__label">Schema only</span>
                  <span class="status-row__val"
                    >{schedule.schema_only ? "Yes" : "No (full backup)"}</span
                  >
                </div>
              </div>
            </div>
          {:else}
            <div class="status-card status-card--empty">
              <div class="status-card__head">
                <span class="status-card__title">No schedule set</span>
              </div>
              <p class="status-card__empty-text">
                Once you save a schedule, it'll show up here with the next run time.
              </p>
            </div>
          {/if}

          <!-- Tips -->
          <div class="tips-card">
            <h3 class="tips-card__title">Good to know</h3>
            <ul class="tips-list">
              <li>
                <span class="tip-dot"></span>
                All times are UTC — plan around your team's off-hours to avoid slowdowns.
              </li>
              <li>
                <span class="tip-dot"></span>
                Backups run in the background. Your database stays online.
              </li>
              <li>
                <span class="tip-dot"></span>
                If a backup fails, you'll get a notification and can retry manually.
              </li>
              <li>
                <span class="tip-dot"></span>
                Old backups don't get deleted automatically — manage them from the backups list.
              </li>
              <li>
                <span class="tip-dot"></span>
                Schema-only backups are great for CI/CD workflows where you just need structure.
              </li>
            </ul>
          </div>

          <!-- Label template guide -->
          <div class="token-card">
            <h3 class="token-card__title">Label template tokens</h3>
            <div class="token-list">
              {#each [["{date}", "Run date — the only placeholder", "2025-01-15"]] as [token, desc, ex] (token)}
                <div class="token-row">
                  <code class="token-row__token">{token}</code>
                  <div class="token-row__info">
                    <span>{desc}</span>
                    <span class="token-row__ex">e.g. {ex}</span>
                  </div>
                </div>
              {/each}
            </div>
          </div>
        </aside>
      </div>
    {/if}
  {/if}
</div>

<style>
  .sched-page {
    max-width: 1100px;
    margin: 0 auto;
    padding: 1.75rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  /* Breadcrumb */
  .breadcrumb {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }
  .breadcrumb__link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-secondary);
    text-decoration: none;
    transition: color 0.15s;
  }
  .breadcrumb__link:hover {
    color: var(--brand);
  }
  .breadcrumb__sep {
    opacity: 0.4;
  }
  .breadcrumb__current {
    color: var(--text-primary);
    font-weight: 500;
  }

  /* Header */
  .sched-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .sched-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .sched-icon {
    width: 48px;
    height: 48px;
    border-radius: 12px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--text-muted);
    transition: all 0.2s;
  }

  .sched-icon--active {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  .sched-header__title {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
    font-family: var(--font-mono);
  }

  .sched-header__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }

  .sched-header__right {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  /* Tier gate chip */
  .tier-gate {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--warning);
  }

  .tier-gate__link {
    color: var(--warning);
    font-weight: 700;
    text-decoration: none;
    transition: opacity 0.15s;
  }
  .tier-gate__link:hover {
    opacity: 0.75;
  }

  /* Schedule status */
  .schedule-status {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
    border: 1px solid;
  }
  .schedule-status--on {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--success);
  }
  .schedule-status--off {
    background: var(--surface-subtle);
    border-color: var(--border);
    color: var(--text-muted);
  }
  .schedule-status__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
  }

  /* Loading / error */
  .loading-state,
  .error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 5rem 2rem;
    text-align: center;
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  /* Upgrade wall */
  .upgrade-wall {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 1rem;
    padding: 3rem 2rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
  }

  .upgrade-wall__icon {
    width: 72px;
    height: 72px;
    border-radius: 18px;
    background: color-mix(in oklab, var(--warning) 10%, var(--surface));
    border: 1px solid var(--warning-border);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .upgrade-wall__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    font-family: var(--font-mono);
  }

  .upgrade-wall__desc {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    margin: 0;
    max-width: 42ch;
    line-height: 1.6;
  }

  .upgrade-wall__desc strong {
    color: var(--text-primary);
  }

  .upgrade-wall__actions {
    display: flex;
    gap: 0.75rem;
    flex-wrap: wrap;
    justify-content: center;
  }

  /* Feature preview */
  .feature-preview {
    width: 100%;
    max-width: 480px;
    margin-top: 0.5rem;
    border-top: 1px solid var(--border);
    padding-top: 1.25rem;
  }

  .feature-preview__label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0 0 0.875rem;
  }

  .feature-preview__grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
    text-align: left;
  }

  .feature-item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .feature-item__icon {
    font-size: 1.25rem;
    flex-shrink: 0;
  }

  .feature-item__title {
    display: block;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .feature-item__desc {
    display: block;
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  /* Builder grid */
  .builder-grid {
    display: grid;
    grid-template-columns: 1fr 300px;
    gap: 1.5rem;
    align-items: start;
  }

  .builder-main {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .section {
    padding: 1.5rem;
  }

  .section__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 4px;
  }

  .section__sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0 0 1.25rem;
    line-height: 1.5;
  }

  .section-divider {
    height: 1px;
    background: var(--border);
    margin: 0;
  }

  /* Presets */
  .presets-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .preset-btn {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 0.5rem 0.875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }

  .preset-btn:hover {
    border-color: var(--brand-border);
    background: var(--brand-subtle);
    color: var(--brand);
  }

  .preset-btn__icon {
    font-size: 0.9375rem;
  }
  .preset-btn__label {
    white-space: nowrap;
  }

  /* Cron builder */
  .cron-builder {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .cron-row {
    display: flex;
    gap: 0.875rem;
  }

  .cron-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    flex: 1;
  }

  .cron-field--wide {
    flex: 2;
  }

  .cron-field__label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
    letter-spacing: 0.01em;
  }

  .cron-select {
    padding: 0.5625rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    transition: border-color 0.15s;
    appearance: none;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' fill='none'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%23666' stroke-width='1.3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 0.75rem center;
    padding-right: 2rem;
  }

  .cron-select:hover {
    border-color: var(--border-strong);
  }
  .cron-select:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  /* Cron preview */
  .cron-preview {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-top: 1rem;
    padding: 0.875rem 1rem;
    background: color-mix(in oklab, var(--brand) 5%, var(--surface-subtle));
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-md);
    flex-wrap: wrap;
  }

  .cron-preview__expr {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .cron-preview__label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
  }

  .cron-preview__code {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    padding: 2px 8px;
    border-radius: 4px;
  }

  .cron-preview__human {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--brand);
  }

  /* Options */
  .options-grid {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .option-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .option-field__label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .option-field__hint {
    font-weight: 400;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .option-input {
    padding: 0.5625rem 0.875rem;
    font-family: var(--font-mono);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color 0.15s;
  }
  .option-input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .option-field__preview {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .option-field__preview code {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 5px;
    border-radius: 3px;
    font-size: 0.6875rem;
  }

  /* Format buttons */
  .format-btns {
    display: flex;
    gap: 0.5rem;
  }

  .format-btn {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0.75rem;
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: all 0.12s;
  }

  .format-btn--active {
    border-color: var(--brand);
    background: var(--brand-subtle);
  }

  .format-btn__name {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .format-btn__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  /* Checkbox row */
  .check-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    cursor: pointer;
    user-select: none;
  }

  .check-box {
    width: 16px;
    height: 16px;
    border-radius: 4px;
    border: 1.5px solid var(--border-strong);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 1px;
    transition: all 0.12s;
    color: #fff;
    cursor: pointer;
  }
  .check-box:focus {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }

  .check-box--checked {
    background: var(--brand);
    border-color: var(--brand);
  }

  .check-row__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .check-row__label {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .check-row__desc {
    font-size: 0.8125rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  /* Save row */
  .save-row {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1.25rem 1.5rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    flex-wrap: wrap;
  }

  .btn-save {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 0.625rem 1.5rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.9375rem;
    font-weight: 700;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
    white-space: nowrap;
  }
  .btn-save:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-save:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .save-row__note {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.4;
    flex: 1;
  }

  /* Aside */
  .builder-aside {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    position: sticky;
    top: 1.5rem;
  }

  /* Status card */
  .status-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .status-card--empty .status-card__head {
    border-bottom: none;
  }

  .status-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.875rem 1rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .status-card__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .status-dot--on {
    background: var(--success);
    box-shadow: 0 0 0 2px var(--success-subtle);
  }
  .status-dot--off {
    background: var(--text-muted);
  }

  .status-card__body {
    padding: 0.875rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .status-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.8125rem;
  }

  .status-row__label {
    color: var(--text-muted);
    flex-shrink: 0;
  }
  .status-row__val {
    color: var(--text-primary);
    font-weight: 500;
    text-align: right;
    word-break: break-all;
  }

  .status-card__empty-text {
    font-size: 0.8125rem;
    color: var(--text-muted);
    padding: 1rem;
    margin: 0;
    line-height: 1.5;
  }

  /* Tips card */
  .tips-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1rem;
  }

  .tips-card__title {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0 0 0.75rem;
  }

  .tips-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .tips-list li {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .tip-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--brand);
    flex-shrink: 0;
    margin-top: 6px;
  }

  /* Token card */
  .token-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .token-card__title {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .token-list {
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .token-row {
    display: flex;
    align-items: flex-start;
    gap: 0.625rem;
  }

  .token-row__token {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    padding: 2px 7px;
    border-radius: 4px;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .token-row__info {
    display: flex;
    flex-direction: column;
    gap: 1px;
    font-size: 0.75rem;
  }

  .token-row__ex {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  /* Buttons */
  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5625rem 1.25rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    text-decoration: none;
    transition: background 0.15s;
  }
  .btn-primary:hover {
    background: var(--brand-hover);
  }

  .btn-outline {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--surface);
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    text-decoration: none;
    transition: all 0.15s;
  }
  .btn-outline:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-ghost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: none;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-ghost:hover {
    color: var(--text-primary);
  }

  .btn-danger-ghost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: none;
    color: var(--error);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    background: var(--error-subtle);
    transition: background 0.12s;
  }
  .btn-danger-ghost:hover {
    background: color-mix(in oklab, var(--error) 15%, transparent);
  }

  .btn-danger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-danger:hover:not(:disabled) {
    filter: brightness(1.08);
  }
  .btn-danger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  /* Dialog */
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 500;
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(3px);
  }

  .dialog {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-xl);
    width: min(400px, calc(100vw - 2rem));
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 1.5rem;
    animation: dialog-in 0.18s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes dialog-in {
    from {
      opacity: 0;
      transform: scale(0.97) translateY(8px);
    }
    to {
      opacity: 1;
      transform: scale(1) translateY(0);
    }
  }

  .dialog__icon {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .dialog__icon--error {
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
  }

  .dialog__body {
    flex: 1;
  }
  .dialog__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 4px;
  }
  .dialog__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.4;
  }

  .dialog__footer {
    display: flex;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  /* Spinners */
  .spin {
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .spin-sm {
    display: inline-block;
    width: 14px;
    height: 14px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  /* Responsive */
  @media (max-width: 900px) {
    .builder-grid {
      grid-template-columns: 1fr;
    }
    .builder-aside {
      position: static;
    }
  }

  @media (max-width: 600px) {
    .sched-page {
      padding: 1rem;
    }
    .cron-row {
      flex-direction: column;
    }
    .feature-preview__grid {
      grid-template-columns: 1fr;
    }
    .format-btns {
      flex-direction: column;
    }
    .dialog {
      flex-direction: column;
      align-items: flex-start;
    }
    .dialog__footer {
      width: 100%;
      justify-content: flex-end;
    }
  }
</style>
