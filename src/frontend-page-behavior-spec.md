# Frontend Page Behavior & Feature Specification

> Audience: Product, Design, Frontend Engineering, QA  
> Goal: Explain **what each UI area should do** and how it should behave safely so frontend mistakes do not create backend runtime lag.

---

## 1) Core UX Operating Rules (applies to all pages)

These rules are mandatory platform-wide:

1. **Never auto-fire expensive actions repeatedly**
   - Use debounce/throttle for live search, filters, and schema refresh interactions.
   - Block duplicate submissions while a request is in-flight.

2. **Use progressive loading everywhere**
   - First paint should show skeletons/placeholders quickly.
   - Large or expensive data should load in stages (summary first, details on demand).

3. **Respect concurrency and cancellation**
   - If user changes page/filter/query, cancel stale operations.
   - Only latest operation should update the UI.

4. **Guardrails for destructive operations**
   - Two-step confirmation for delete/restore/role removal/bulk destructive actions.
   - Provide undo when backend supports rollback/undo.

5. **Live updates must be controlled**
   - Realtime events should batch updates when possible.
   - Use capped refresh frequency to avoid event storms.

6. **Clear error states and retries**
   - Distinguish validation, permission, quota, and system errors.
   - Offer contextual retry action, not blind infinite retries.

7. **Role and tier-aware UI**
   - Hide or disable unavailable features based on role/tier.
   - Explain why an action is unavailable and what permission/plan is required.

---

## 2) Route Group Behavior

## Marketing & Entry

### `/` (Landing)
- Explain product value, key capabilities, and trust cues.
- Primary actions: sign in, create account, view pricing/features.

### `/share/[token]`
- Acts as shared entry point.
- If token grants view-only access, show read-only workspace preview.
- If authentication is required for deeper access, guide user into app flow.

---

## Authentication Experience

### Shared auth layout
- If user already has active session, redirect to workspace area.
- Do not show login/register screens to signed-in users.

### Login
- Standard login form + error messaging.
- If account requires verification, show clear callout and resend verification CTA.

### Register
- Registration form with success state: “Check your inbox”.
- Maintain pending state during account creation to prevent duplicate submissions.

### Verify Email
- Consumes verification token from URL.
- Handles success, expired token, and invalid token states.
- On success, route user to onboarding.

### Resend Verification
- Standalone resend flow for users arriving from email failure states.

### Forgot / Reset Password
- Forgot: request reset link.
- Reset: consume reset token and set new password.
- Show token expiry/invalid state with easy path to restart flow.

---

## Billing Callbacks

### `/billing/success`
- Show payment success confirmation.
- Encourage return to workspace billing/limits view.

### `/billing/cancel`
- Show cancellation result and allow retry path.

---

## Authenticated App Shell

### Global app shell
- Initializes authenticated state and real-time manager.
- Provides consistent navigation, unread badges, and account/workspace switchers.

### Notifications
- Inbox with unread count, pin, archive, and undo-delete behavior.
- Fast interactions; avoid full-page reloads after each action.

### Onboarding
- Guided initial setup with explicit next steps.
- Save progress between steps.

### User Settings

#### Profile
- Manage personal profile details.

#### Preferences
- Notification matrix toggles.
- Theme preference.
- Query/editor defaults.

#### API Keys
- Create/revoke keys.
- Show raw key value **only once** at creation with copy UX and warning.

### Invite Acceptance (`/invites/[token]`)
- Accept workspace invite with edge-case handling (including unverified account flow).
- After acceptance, refresh session context and route to new workspace context.

### Workspace Selector

#### `/workspaces`
- List available workspaces with quick metadata and access state.

#### `/workspaces/new`
- Create workspace flow with validation and post-create redirect.

---

## Workspace Context (`/w/[workspaceSlug]`)

### Workspace layout + overview
- Validate membership and load workspace metadata before showing inner pages.
- Overview shows activity feed and quick stats.

### Workspace Settings

#### General
- Edit workspace name/slug.
- Subdomain controls available only on eligible tiers.

#### Team
- Member list, invite, role changes, remove member.
- Protect owner/admin changes with confirmation and permission checks.

#### Share Links
- Create/revoke share links.
- Restricted to authorized roles.

#### Billing
- Plan information.
- Currency switcher (NGN/USD).
- Invoice history.

#### Limits
- Usage vs plan limits visualization (bars/charts + status labels).

---

## Connections

### Connection list
- Blueprint-style fast load (<5ms target for initial list rendering from already-fetched blueprint metadata).
- Defer heavy details until connection detail page.

### New connection
- Guided connection test and creation flow.
- Clear success/failure diagnostics without raw backend internals.

### Connection detail shell
- Validate ownership/capabilities.
- Persistent sub-navigation and heartbeat status indication.

### Connection overview
- Show status, version/capability summary.
- If read-only privileges detected, display warning ribbon and disable write actions.

---

## Schema Area

### Schema list
- Lightweight list of tables (blueprint mode).
- Listen for schema-changed events; apply debounced refresh (250ms).

### Table schema detail
- Full metadata: columns, indexes, foreign keys, constraints.

### Enums
- Enum type creation/update/delete management with guardrails.

### Schema diff tool
- Non-blocking, job-style progress UI.
- Supports comparing multiple source types (live/current/file/history contexts).

### Schema export
- Streamed SQL export with download state and completion indicators.

### History diff
- Compare two schema history points with clear added/removed/changed groupings.

---

## Query Area

### SQL editor
- Execute, explain, and stream result modes.
- Cancel long-running query via explicit cancel action.
- Expose result-column metadata for charting.

### Saved queries
- List, open, and delete saved queries.

### Query history
- Per-user execution history.
- Clear history action with confirmation.

---

## Tables Area

### Tables index
- Table list with row estimates and size indicators.

### Table data editor
- Spreadsheet-like grid with pagination, sort, and filters.
- Presence indicators for row locks or concurrent edits.
- Bulk update uses preview-before-apply.
- Bulk delete uses two-phase confirmation.
- Undo last update when available.

### Import
- Client-side file parsing in Web Worker.
- Chunked upload flow (5k row chunk strategy).
- Progress, partial-failure handling, and resumable guidance.

### Export
- Stream CSV/JSON export with progress and completion state.

### Live stream view
- Real-time row stream viewer.
- Pause/resume and bounded buffer to prevent memory growth.

---

## Migrations

### Migration list
- States: applied, pending, conflicted.
- Apply-all action runs conflict checks first.
- Conflict resolution flows: accept/rebase/skip/squash.

### Migration detail
- SQL preview and export (including Alembic-targeted output mode).

---

## AI Features

### NL → SQL
- Streaming assistant response UX.
- Shows quota status and optional “thinking” visibility toggle.
- Requires schema cache readiness; if missing, prompt user to sync schema first.

### AI quota page
- Daily usage, tier limits, and reset timing.

---

## Backups

### Backup list
- Show backup status, size, part count.
- Trigger backup action disabled while a backup job is pending/running.
- Storage quota progress bar.

### Backup detail
- Two-phase restore flow.
- Download and diff actions with clear warnings.

### Backup diff
- Compare backup schema against another backup snapshot.

### Backup schedule
- Cron schedule builder via constrained dropdowns/selectors (no unsafe free-text).
- Team+ gating.

---

## Extensions

### Extensions page
- Show available vs installed extensions.
- Enable may show elevated privilege warning.
- Disable flow includes cascade dependency confirmation if required.

---

## Monitoring

### Health dashboard
- Overview metrics and cache-hit style indicators.
- Graceful degradation when advanced monitoring privileges are unavailable.

### Query monitoring
- Slow query insights and active lock visibility.

### System monitoring
- Table size, index stats, and bloat-oriented insights.

### Recommendations
- AI-generated index recommendations.
- Can convert recommendation into migration action.
- Rate-limit aware behavior (e.g., freeze action button on too-many-requests response).

---

## Admin Area

### Admin shell
- Access gated to super-admin users only.

### Dashboard
- Platform-level stats (users, tiers, connections, backups).

### Audit
- Global audit timeline with user/action filters.

### Extensions (admin)
- Manage extension catalogue and platform availability.

### Monitoring (admin)
- Platform system health overview.

### Flags
- Feature flag overrides per user.

### Users list/detail
- Search/filter users.
- User detail actions: tier override, ban, force-verify.

---

## 3) Performance-Safety Requirements (to protect backend runtime)

1. **No uncontrolled polling loops**
   - Every polling feature must define interval, backoff, max retries, and stop conditions.

2. **Single-flight per heavy action**
   - Schema sync, diff jobs, backup trigger, migration apply, and AI generation should enforce one active request per context.

3. **Bounded realtime handling**
   - Event queues should have caps; drop/compress non-critical repeats.

4. **UI backpressure signals**
   - Disable repetitive buttons while operations run.
   - Show queue/wait indicators instead of spawning duplicate work.

5. **Strict cleanup on navigation**
   - Tear down timers, streams, and listeners on page leave.

6. **Efficient rendering**
   - Virtualize large lists/tables.
   - Render summary rows first; lazy-load deep details.

7. **Safe retries only**
   - Retry idempotent reads with backoff.
   - Do not auto-retry destructive writes blindly.

---

## 4) QA Acceptance Checklist

- [ ] Each page has loading, empty, success, and error states.
- [ ] Permission-restricted actions are hidden or disabled with explanation.
- [ ] Destructive actions require explicit confirmation.
- [ ] Long-running jobs provide progress and cancellation where supported.
- [ ] Realtime features stop cleanly on navigation.
- [ ] No duplicate submits under rapid clicking.
- [ ] Large tables/lists remain responsive.
- [ ] Rate-limit responses produce calm, user-friendly UI behavior.

---

## 5) Suggested Implementation Priority

1. Authentication + workspace shell stability.
2. Connections + schema/table read paths.
3. Query editor and migration safety flows.
4. Backups + monitoring + recommendations.
5. Admin tooling and advanced controls.

This order minimizes risk: stabilize high-traffic foundation first, then ship advanced operations.
