# Calyphant — How It Works and Why

> A plain-language guide to the thinking behind every major part of the platform.
> This is not an API reference or a file inventory. It is the mental model —
> what each part of the system is for, why it works the way it does, and what
> that means for anyone building against it, reviewing it, or reasoning about it.

---

## What Calyphant Is

Calyphant is a workspace for PostgreSQL databases. Instead of juggling separate tools for querying data, editing tables, managing schema changes, and making backups, Calyphant brings all of that into one place — for databases that live anywhere: Neon, Supabase, AWS, Railway, wherever.

The big idea is that a developer should be able to connect any Postgres database and immediately have a spreadsheet-style editor for their data, a migration system for their schema changes, a backup system with one-click restore, a monitoring dashboard, and an AI assistant that understands their actual database structure — all without leaving the tab. A user with no SQL knowledge should be able to do all of this visually, while a user who wants precision can always drop into SQL directly.

---

## Accounts and Getting In

### Why unverified users live in Redis, not the database

When someone signs up, nothing about them is written to the permanent database yet. Their details (email, name, a hashed password) sit in Redis under a random token for up to 24 hours, and an email goes out with a verification link.

This matters because an unconfirmed email address isn't yet a fact the rest of the system should be able to build on. Nothing can foreign-key to a row that might be fake or abandoned; no admin panel should list it as a real account; no unique-email constraint should have to reason about half-registered users. Keeping unverified signups in Redis preserves a strong invariant every other domain leans on: a row in the `users` table means a real, addressable account. Redis also gives abandoned signups a free expiry — nothing accumulates, nothing needs a cleanup job.

When the link is clicked, the account is written to the database, the personal workspace is created in the same operation, and the user is logged in immediately. There's no separate "set up your workspace" step.

### Passwords: slow hashing, silent upgrades

Passwords are hashed with Argon2id — the current OWASP-recommended choice specifically because it's memory-hard, which makes GPU/ASIC-accelerated cracking expensive in a way older algorithms like bcrypt or PBKDF2 no longer guarantee. If the database leaks, the passwords inside it are expensive to recover.

Argon2's cost parameters are expected to increase over the product's life as hardware gets cheaper — that's the whole point of a tunable hash. Forcing every user to reset their password each time those parameters are bumped would be an adoption and support disaster. Instead, the one moment the system already has a user's plaintext password — a successful login — is used to silently re-hash it under the current standard if needed. Security upgrades roll out gradually and invisibly, with no user action required.

### Why two tokens instead of one

Login issues an access token (60 minutes) and a refresh token (30 days).

The access token carries the user's ID, tier, active workspace, and superadmin flag directly inside it, so most requests can authorize without a database round trip — a meaningful win in a query-heavy app where added per-request latency compounds. The cost of that speed is staleness: a demoted user or a revoked membership stays valid, per the token's signature, until something else catches it. That's why the token also carries `auth_version` and `workspace_auth_version` counters, checked against the database on every request — not a full permission re-check, just one cheap integer comparison that catches the moment those values were bumped (a ban, a tier change, a membership change) and invalidates the token immediately. It recovers most of the safety of a fully DB-checked session without paying its cost on every request.

The refresh token exists precisely so the access token can afford to be this short-lived and stateless. If there were only one long-lived token, it would need a database or Redis check on every single use to be revocable at all — which defeats the purpose of having a stateless JWT in the first place. Splitting the two lets the access token be cheap-but-fresh and the refresh token be expensive-but-rare-to-check: it's used once per refresh, enforced single-use via a Redis-tracked JTI, and rotated on every use. If a already-consumed refresh token is ever presented again, that's a strong signal it was stolen and replayed — the system responds by bumping `auth_version`, which kills every session for that user at once.

### API keys

Developers who want to use Calyphant programmatically get API keys. The raw key is shown exactly once and never stored — only its SHA-256 hash is. Unlike passwords, API keys don't need a deliberately slow hash: there's no human-guessable input to defend against (the "password" here is already 256 bits of randomness), and verification sits on the hot path of every API-authenticated request, so a fast, deterministic hash is the right tool. What both mechanisms share is the same underlying principle — a database leak should never hand out usable credentials. API keys are first leap to introduce CLI access; Not for frontend client.

---

## Workspaces and Teams

Every user gets a personal workspace on registration. A workspace is the unit that owns everything — connections, saved queries, backups, migrations, members.

### Why four roles, and why strictly-below

Members hold one of four roles — owner, admin, editor, viewer — and each role can only manage roles strictly below it, never its own or above. This maps to a real distinction in what people actually need to do: viewers just need to see and query data; editors need to build and change things; admins need to manage membership and settings; the owner is the one person ultimately accountable for the workspace (and the only one who can transfer that accountability away).

The "strictly below," not "at or below," rule is deliberate. It closes off a privilege-equivalence problem — an admin promoting a peer to admin, who can then manage the admin who promoted them — and it prevents casual role inflation, where "just make everyone admin" becomes the path of least resistance. An owner can't be removed while they're the only one, so a workspace can never end up with no one accountable for it.

### Why accepting an invite silently verifies email

If a user's account wasn't verified yet, accepting a workspace invite verifies it on the spot. The invite was sent to a specific email address; only someone who can already log in as that address can redeem the token. Proving that *is* the confirmation — there's no need to make an invited teammate go through a second "confirm your email" loop on top of accepting the invite. The trade this makes is that invite acceptance leans on "this is a live, authenticatable account with this email" as an already-earned fact, rather than independently re-verifying it — normal signup already forces verification before a `users` row can exist, so this shortcut doesn't create a new hole so much as reuse an existing guarantee.

### Share links, and why revocation is instant

Share links give anyone holding the token read-only access without a Calyphant account — useful for showing a client or stakeholder the current state of a database without onboarding them. Links can carry expiry dates and usage limits.

A share link is bearer-token access: whoever holds it, has it. If a link leaks, or an admin simply decides trust was misplaced, every second a live connection survives after revocation is a second of access that was explicitly meant to end. A WebSocket connection doesn't naturally notice its underlying grant disappeared until it happens to reconnect — so the server reaches in and closes any socket tagged with that share link's ID immediately, with a close code that tells the browser not to attempt reconnection. The same targeted-kill mechanism is reused elsewhere: closing every socket in a deleted workspace, or just one user's sockets when they're removed from a workspace.

---

## Platform Administration

Separate from workspace roles, a small set of superadmin accounts can act across the entire platform — overriding a user's tier, force-deleting a workspace, rolling back any migration, granting AI credits, running diagnostics. This is a different threat model from everything above it: the main risks here aren't outside attackers, who are stopped by the superadmin check alone, but honest mistakes and insider misuse by people who already have the keys.

### Why every dangerous action demands a written reason

Granting credits, banning a user, issuing a refund, force-applying a migration — all of these require a minimum-length reason string before they're allowed to proceed. This isn't a security control in the cryptographic sense; it's a forcing function. Making an admin articulate *why* before the system lets them act does two things: it produces an audit trail a human can actually learn something from later, instead of "admin X banned user Y" with no context, and it adds just enough friction that a thoughtless, drive-by destructive action becomes slightly harder to take without noticing you're taking it.

### Why some actions also require typing back an identifier

Hard-deleting a user requires confirming their email; force-deleting a workspace requires typing its name back. This solves a different problem than the reason string: it's a manual check against the single most common failure mode of admin tooling, acting on the wrong row. A generic "are you sure?" click doesn't catch a wrong ID the way retyping the actual target's name does.

### Why a superadmin can't touch their own account, or another superadmin's

A superadmin can't ban, delete, or change the tier of their own account, and can't ban or delete another superadmin at all. This exists to prevent a specific catastrophic failure: if any superadmin could act on any other, a single compromised or rogue superadmin session could lock out the entire admin team with no privileged account left to undo it — there's no "admin of admins" to appeal to. Blocking superadmin-on-superadmin actions forces that kind of dispute to be resolved outside the normal product surface, which is exactly where a high-blast-radius conflict like that belongs.

---

## Connecting Databases

### Why connection URLs are encrypted with a key outside the database

A connection URL contains a live database password — it is the single highest-value secret Calyphant holds. It's encrypted with a key that lives in the application's environment, never in the database itself, so that a SQL-injection or full database dump doesn't also hand over working credentials to every customer's database. Both the database and the application's environment would have to be compromised together for that to happen.

### Why key rotation supports multiple keys at once, instead of an instant swap

Encryption keys get rotated on a schedule, or because one is suspected leaked. Once a key is suspect, new writes should stop using it immediately — but re-encrypting every connection in the system can't happen instantly: it means decrypting and re-encrypting each row, which takes real transaction time and can fail partway through (a locked row, a momentary DB outage). The encryption scheme supports multiple active keys specifically to bridge that gap: new data is always encrypted with the current primary key, but decryption will still accept any of the previously-trusted keys. That lets old connections keep working uninterrupted while a background sweep gradually migrates them to the new key — nothing breaks for the connections not yet swept, because the old key stays valid until it's deliberately retired.

### Why hostnames get resolved and checked before ever connecting

When a user supplies a database URL, the hostname is resolved to an IP address, and the connection is rejected if that address is private, loopback, or link-local. The concrete attack this stops: a workspace member pointing Calyphant at `169.254.169.254` (a cloud metadata endpoint) or an internal `10.x` service — Calyphant's backend has network reach those endpoints do, unlike a user's browser, so without this check "test this connection" or "keep this database alive" becomes an unwitting proxy into infrastructure the user was never supposed to reach. The resolved IP, not the hostname, is what actually gets used to connect — which also closes a DNS-rebinding gap, where a hostname could resolve to a safe address at validation time and a private one moments later.

### Why Calyphant bothers detecting which provider a database lives on

Providers like Neon and Supabase suspend compute after a period of inactivity to save cost, and the first connection after a nap can take several seconds — which looks indistinguishable from a dead or misconfigured database to a naive client. Detecting the provider from the hostname lets Calyphant use a longer timeout for known-sleepy providers and turn a raw connection-refused error into "your database is waking up, try again" instead of a false failure. It's the difference between a correct diagnosis and a support ticket.

### Why keep-alive pings are a paid feature

Keep-alive pings run as a recurring background job per connection, and that cost scales with how many connections a workspace keeps around. Offering it for free would quietly turn Calyphant into a "prevent my database from ever sleeping" service paid for by Calyphant's own infrastructure, and would incentivize hoarding connections just to keep them warm. Gating it to paid tiers keeps the incentive aligned with actual usage.

### Why privileges are checked up front instead of just trying and catching the failure

When a connection is established, Calyphant runs a handful of cheap checks — can this database role create tables, run migrations, install extensions — once, and caches the answer. The alternative, attempting an operation and catching the failure, means every blocked write (a full DDL statement, a migration apply) has to actually reach the database and partially execute before the user learns they couldn't do it — worse latency, messier partial-failure states, and a less useful error. Checking first lets the UI gray out actions the connection can't perform and explain why, before the user invests effort building something that was never going to work. This check deliberately stays cheap (it doesn't scan per-table permissions on large schemas) and fails toward the safe assumption — if introspection itself fails, the connection is treated as read-only — while the real enforcement still happens at execution time regardless.

---

## Querying Data

### Why timeouts and row caps scale by tier

Every query runs with a time limit and a row cap that both scale with billing tier. SQL is expressive enough that a single unindexed join or an unbounded `SELECT *` can pin a shared worker process and a database connection slot for as long as it's allowed to run — and an unbounded result set can exhaust the API process's memory just serializing it. Without a ceiling, one user's bad query degrades the service for everyone sharing that compute. The cap isn't really about restricting free users — it's capacity planning: it bounds worst-case resource consumption per request to something the shared infrastructure can actually absorb, and higher tiers get higher ceilings because they're presumed to run heavier, legitimate workloads.

### Why the database cancels the query, not just the connection

When a query times out, Postgres's own `statement_timeout` cancels it — the app doesn't just drop the client connection. Closing the connection doesn't stop the query running server-side; a real cancellation tears down the backend process and releases its locks and memory immediately. If Calyphant merely disconnected, the abandoned query would keep consuming resources and holding locks until Postgres eventually noticed the client was gone — unbounded and unreliable, which defeats the entire point of having a timeout.

### Why results stream instead of arriving all at once

Large result sets are streamed back over Server-Sent Events rather than materialized in full before anything is sent. Building the whole result set in memory and serializing it as one JSON blob would multiply memory use, delay the first byte until everything is ready, and risk an OOM on the API process for a big enough query. Streaming keeps memory bounded to one chunk at a time and lets the user see data immediately; it also lets a client cancel a runaway stream mid-flight by targeting the real Postgres backend process, rather than waiting for the whole thing to fail.

### Why query history is written after the response, not before

Every query is logged to history, but that write happens in the background after the result is already sent to the user. This is a deliberate ordering of priorities: the result the user is waiting on should never be slowed down by, or fail because of, a history write — which is its own database round trip against Calyphant's own storage. History here is best-effort telemetry, not part of the transaction contract; a failure to record it never fails the query itself.

### Why repeated timeouts get throttled, not banned

If a user's queries get cancelled by the timeout 20 times within an hour, their account is automatically flagged, and every future request runs under a much smaller timeout and row cap until a superadmin lifts it. The behavior this catches — a user or script repeatedly submitting queries that get killed — is a strong signal of either automated abuse or a client stuck retrying something that will never finish. Throttling rather than banning is the proportionate response: it doesn't lock the account out of the product entirely, it doesn't need a human in the loop to kick in, and it converts "let this account keep burning shared compute" into "this account can only do trivial things until someone reviews it" — appropriate given that the trigger is an automated heuristic that could, in principle, catch a legitimate user genuinely working against a very large table.

---

## Editing Table Data

### Why the spreadsheet editor reads inside a repeatable-read transaction

Reads in the table editor pin a `REPEATABLE READ` transaction so the row count and the row data come from the same consistent snapshot. Without that, a count query and a fetch query running under normal read-committed isolation could see different data if another user is writing in between — producing a page that claims "1,000 total rows" while showing a set of rows that don't actually add up to that, or duplicate/missing rows across a paginated scroll as concurrent edits land mid-read.

### Why conflicting edits are rejected and explained, not silently merged or locked

When a user submits an edit, the server compares the values they last saw against the row's current state. If anything changed since they loaded it, the edit is rejected with an explanation of exactly which fields changed and what the new values are.

This is deliberately not last-write-wins, which would silently discard a concurrent editor's changes with nobody the wiser, and deliberately not a hard lock, which would mean a user who opens a row and walks away blocks everyone else from touching it indefinitely with no automatic recovery. Reject-and-explain keeps a human in the loop on every conflict: nobody's change is silently lost, and the person who loses the race gets a clear, actionable message instead of a mystery overwrite discovered later.

### Why "editing presence" is a soft signal, not a real lock

When a user clicks into a row, a signal goes into Redis with a 30-second expiry, and other users see in real time that the row is being edited. This is explicitly not a real lock — it exists to bridge the gap between how briefly Postgres actually holds a lock during an update (just the instant of the statement itself) and the much longer human-timescale window where someone has a cell open and is deciding what to type. A real lock held for that whole window would mean a user who closes their laptop mid-edit jams the row for everyone else, permanently. The presence signal trades strict correctness for liveness — if Redis is briefly unavailable it just fails open silently, and the worst case of it being wrong is a stale collision warning, not a stuck row. The actual correctness guarantee still comes from the optimistic-concurrency check described above.

### Why deletes require a preview step

Deleting one row or bulk-deleting many is a two-step process: the first request returns a preview — how many rows would be affected, a sample of their keys — without deleting anything; the second, confirmed request actually does it. Deletion is irreversible at the row level, and a bulk delete in particular can affect far more than a user intends if a filter is slightly off. The preview step exists so a mistake gets caught by a human looking at "this would delete 40,000 rows" before it happens, not discovered afterward.

### Why undo only covers updates

Undo works by reading the "before" state from the audit trail and writing it back as a new update — which only makes sense if the row still exists in a mutated state to overwrite. There's no equivalent operation for inserts or deletes: undoing an insert is really just a delete (a different, riskier action than restoring old values), and a deleted row is gone — its primary key and any state needed to safely reconstruct it (auto-generated IDs, sequence values, foreign-key relationships that may have shifted since) can't be reliably rebuilt from an audit diff without risking creating a different row than the one that existed before. Scoping undo to updates keeps the feature both safe and honest about what it actually promises.

---

## Schema Changes and Migrations

Migrations are the most architecturally elaborate part of Calyphant, because the problem they solve — letting a team change a shared production database's structure safely — has several distinct failure modes, and the system has grown a dedicated mechanism for each one.

### Why migration SQL is validated before it's saved

When a migration is created, its SQL runs inside a transaction that's immediately rolled back — a real dry run against the live schema that catches syntax and semantic errors without changing anything. This is separate from a newer, faster mechanism described below (schema simulation) — the two answer different questions and both still exist.

### Why conflicting migrations are detected with a real SQL parser, not text matching

If two developers create migrations that touch the same table around the same time, Calyphant flags the overlap. It does this by parsing the SQL with a real Postgres parser and comparing the actual tables and objects each migration touches — accurate in a way that scanning for matching substrings never could be, since two migrations can reference the same table through very different SQL.

### Why migrations can be reordered, skipped, or squashed instead of just applied in creation order

Two developers can both create migrations against the same starting schema at the same time. Applying them strictly in creation order risks one failing against a schema the other has already changed. Calyphant detects this divergence and offers concrete resolution strategies — accept both as safe to run sequentially, rebase one to run after the other, skip one, squash them into one combined migration, or convert one into a rename where that's what actually happened. The point of surfacing this explicitly, instead of guessing, is that only a human knows whether two migrations are truly independent or secretly in conflict.

### Why migrations run under a 2-second lock timeout and a 30-second execution timeout

Applying a migration sets two limits inside the transaction: 2 seconds to acquire any lock it needs, 30 seconds for the SQL itself to finish. The lock timeout exists because a migration that needs to lock a table can otherwise hang indefinitely behind an unrelated long-running query on that same table — 2 seconds is enough to acquire an uncontended lock, and short enough that a genuinely blocked migration fails fast with a clear, plain-language explanation instead of hanging the whole operation. The execution timeout is the same idea applied to the SQL itself.

### Why rollback only works if a down script was written

A migration can only be rolled back if it was created with rollback SQL. There's no way to safely infer how to undo an arbitrary schema change after the fact — undoing "add a column" is straightforward, but undoing "drop a column" requires knowing what was in it, which the system doesn't retain. Migrations without a down script are permanently forward-only, and that's communicated up front rather than discovered when someone tries to roll one back.

### Why governance exists: an approval workflow, not just a permission check

Letting anyone who can call the API run arbitrary DDL against a shared, often production, database is a blast-radius problem — not merely an authorization problem. Governance is the layer that decides whether a given migration can actually be applied right now, and that decision is never just "does this person have the role."

It composes three independent checks. First, a risk-derived approval requirement: every migration is assigned a risk level (from `safe` up through `security_sensitive`), and workspace policy defines which risk levels require review and how many reviewers must sign off — closer to a pull-request review than a single approval checkbox, with a durable request-and-review record. Second, a backup-freshness gate: the riskiest changes can additionally require a backup completed within a configured window before they're allowed to run at all — the "you can undo this if it goes wrong" safety net, independent of who approved it. Third, an apply-window gate: policy can restrict certain risk levels to specific maintenance windows, which is a scheduling-based control rather than a people-based one.

Force-apply exists as an escape hatch, but it isn't "skip governance" — it requires an allow-listed role, a written reason, a fresh confirmation token, and (unless policy explicitly says otherwise) still respects the backup and apply-window rules. Every force-apply is written to its own append-only audit trail. The role check and the risk-derived rules are independent: holding the right role never bypasses the backup requirement on its own, and a low risk level never bypasses the role check that force-apply demands.

### Why there's a schema simulation engine in addition to the rolled-back-transaction dry run

The rolled-back transaction answers one question well: is this migration's SQL valid against the schema as it exists right now. It can't answer "what will this table look like after the next five queued migrations apply in order," and it's too expensive to run repeatedly just to power a UI preview.

Schema simulation is a separate, purely in-process mechanism that takes a snapshot of the live schema plus a queued chain of pending migrations and deterministically projects what the schema will look like once they've all applied — without touching the target database at all. Because it's read-only and side-effect-free by design, it can be served from a short-lived cache and queried cheaply and often, which is what makes "preview this branch's effect on the schema" a feature that's actually feasible to offer in the UI, rather than something too slow and risky to run on demand.

### Why Calyphant watches for schema changes made outside of it

Every other part of the migrations system — order tracking, conflict detection, rollback, schema simulation — assumes the migration history recorded in Calyphant is a complete and accurate account of how the database's schema got to where it is. That assumption breaks the moment someone runs `psql` or another tool directly against the target and changes something Calyphant doesn't know about: the next migration might target a table that no longer looks the way Calyphant expects, or a "rollback" might land on a state that was never actually the prior state.

External drift detection exists to catch exactly this. It introspects the live schema, deliberately refuses to proceed if the observation itself looks incomplete, slow, or non-deterministic (better to abort than silently act on unreliable data), and then tries to reconcile what it sees against what Calyphant expected. Genuinely conflicting changes — someone dropped externally what Calyphant's own migration was about to rename, say — are surfaced as a hard conflict requiring a human decision, rather than merged silently. This is fundamentally a trust-boundary problem: Calyphant cannot stop someone from changing a customer's database out of band, so instead it has to notice when that's happened and refuse to build on top of an assumption that's now false.

### Why only one migration can apply to a connection at a time

A short-lived lock, held in Redis rather than relying purely on Postgres's own locking, ensures only one apply operation runs against a given connection at once. The reasoning for a separate application-level lock rather than trusting database locks alone: Redis gives every worker — API processes, background workers, anything reading status — a shared, inspectable coordination point, whereas Postgres locks alone would leave a second worker simply blocked with no visibility into who's holding what or why. It fails closed on acquisition (if Redis is unreachable, the apply is blocked rather than risking a race) and fails open on read paths (a stale status shown to a viewer is far less harmful than blocking visibility). It's single-flight rather than a queue because a second apply attempt landing while one is already in flight is almost always a symptom of a bug — a double-click, a retry storm, a stale UI state — not legitimate concurrent work; queuing it would just delay the same collision rather than surface it.

### Exporting as Alembic

For teams that use Alembic, any migration can be exported as a ready-to-drop-in `.py` file in Alembic's own format.

---

## Schema Editor

### Why the visual editor always shows the SQL before running it

Instead of performing a schema change directly from a form, the editor generates the SQL that would accomplish it, shows it to the user, and only then executes it. Schema changes are often irreversible or expensive — dropping a column loses data permanently, and adding a `NOT NULL` constraint to a large table can hold a long lock — and engineers using a tool at this level of consequence need to actually see, and often audit or copy, the exact SQL about to run against their database. A visual editor that hides the SQL entirely isn't reviewable, and reviewability is the point.

### Why dangerous operations need a single-use confirmation token, not just a second click

Dropping a table, column, or constraint follows a two-phase pattern: the first request returns the SQL that would run along with a one-time token; the actual execution only happens when the client submits that exact token alongside confirmation. The token is stored server-side with a short expiry and is deleted the moment it's used.

The reason a plain "confirmed: true" flag isn't enough: nothing would then verify that the SQL actually about to execute is the SQL the user actually reviewed. Without that binding, a compromised or buggy client could preview one operation and submit confirmation for a different one, or a stale cached preview could be replayed later against a schema that's since changed underneath it. Binding the token to the exact previewed SQL, making it single-use, and giving it a short window closes that gap — the server enforces that what's about to run is exactly what was shown, not just that someone clicked yes.

### Why extensions are checked before a column type is allowed

Some column types — vector embeddings, geographic types — don't exist in vanilla Postgres; they're supplied by extensions like pgvector or PostGIS. Without a check up front, a user submitting a perfectly well-formed request would get an opaque "type does not exist" error from Postgres with no hint that the actual fix is "install an extension," not "fix your syntax." Checking first turns an unintelligible database error into an actionable one, the same philosophy as the up-front privilege check on connections.

### Why schema diffing runs as a background job

Comparing two schemas and producing the SQL to reconcile them uses migra, a tool that actually understands Postgres catalog semantics — dependent objects, ordering constraints — rather than comparing raw text. Because this can be slow on large schemas, it runs as a background job and the browser polls for the result instead of holding a request open.

### Auto-generated migrations

The same diffing machinery is reused to auto-generate a migration directly from a visual schema edit: the schema is snapshotted before and after the change, the two snapshots are diffed, and the resulting up and down SQL becomes the migration — so a change made entirely by clicking in the editor still produces a proper, reviewable migration, without asking anyone to hand-write one.

### Why the schema editor has its own staleness guard, separate from migrations

The schema editor tracks a lightweight epoch counter per schema object. When a client opens the editor, it captures the current epoch; if it later submits a change after someone else has since altered that same object, the epoch has moved, and the server rejects the change and forces a refresh instead of applying it against a view of the schema that's no longer current. This is the schema-editing equivalent of the row-version check in the table editor — it protects against two engineers concurrently editing the same schema based on two different stale views of it — and it's deliberately distinct from the migration history itself, which is a record of intended changes, not a live-editing concurrency guard.

---

## Extensions

Postgres supports hundreds of optional extensions. Calyphant maintains a catalogue of the common ones with descriptions and documentation links, drawn first from whatever Postgres itself already knows plus a static seed catalogue — so the list a user sees is answered immediately from an already-authoritative source.

### Why an unrecognized extension doesn't block the request

When Calyphant encounters an extension outside its catalogue, it still answers immediately from what it already knows, and only after that dispatches a background job to fetch richer metadata — description, category, docs — from public registries. The reasoning is that this metadata is purely informational: it never gates whether an extension can actually be installed, so there's no correctness reason to make a user's request wait on a slow external network call. Blocking would turn a fast, already-correct Postgres catalog query into a flaky, network-dependent one for no safety benefit. The user never waits; the information is simply there the next time they look.

---

## Backups

### What the native format is for, and why it's chunked

Calyphant's `.calyph` format is a compressed file of JSON lines — metadata, then schema, then the actual table data — chosen because a line-oriented format can be streamed and verified incrementally rather than requiring the whole file to be built or read at once. For large databases, a single backup file could be enormous, so it's automatically split into multiple parts once the data crosses a size threshold per file. Each part carries the full schema and is independently valid on its own, which means any single part can be inspected or sanity-checked without needing the rest — useful both for debugging and for partial recovery scenarios.

### Why backups stream to storage instead of buffering in memory

Backups upload to Cloudflare R2 (S3-compatible object storage) in chunks as they're generated, so the entire backup never has to exist in the server's memory at once. This is what makes it possible to back up a very large database without the server running out of memory — the alternative, building the full file in memory before uploading, would cap the size of database Calyphant could safely back up at all.

### Why restoring a backup is a two-phase, conflict-aware process

Restoring isn't a single irreversible action. The first phase scans the backup's data against the live database and reports conflicts — rows whose primary keys already exist — before writing anything. Only after seeing that report does the user choose a strategy: skip conflicting rows, overwrite them, or review each individually. The reasoning mirrors the delete-preview pattern elsewhere in the product: a restore that silently clobbers existing data because of an overlapping primary key is a much worse failure mode than making the user look at a conflict report first and decide deliberately.

### Why scheduled backups email on completion or failure, but manual ones don't

Paid tiers can schedule automatic backups on a cron expression, checked for by a background job every minute. When a scheduled backup finishes or fails, the workspace owner gets an email — because nobody is necessarily watching the interface at 2 a.m. when a scheduled job runs. A manual backup the user triggers themselves doesn't send an email, on the assumption that the person who just clicked "back up now" is still looking at the screen and will see the result directly; adding an email there would just be redundant noise.

### Why storage quota is a Redis counter, not a live database query

The total size of a workspace's backups is tracked as a running counter in Redis, incremented on every new backup, so checking whether a workspace is within its tier's storage limit is an instant lookup rather than a query that sums every backup's size on every check. This is a deliberate trade of a small amount of drift risk (the counter could theoretically get out of sync) for a check that's cheap enough to run before every single backup without adding meaningful latency.

---

## Monitoring

Monitoring connects to the target database and runs read-only queries against Postgres's own statistics views — database and table sizes, index usage, slow queries, connection activity.

### Why monitoring degrades instead of failing

If the connected database role doesn't have permission to read some of these statistics, Calyphant shows whatever it can access and marks the rest as unavailable with an explanation of which role would be needed — it never shows an error page for this. The reasoning is that partial visibility is far more useful to a user than an all-or-nothing failure: a role that can see table sizes but not query statistics should still get the table sizes.

### Why index recommendations are AI-assisted and tier-gated

For paid tiers, the monitoring section can call an AI model with the schema and observed slow-query patterns and get back specific, explained index suggestions, one click away from becoming a migration. This is gated to paid tiers because it's a genuinely expensive operation — a model call, not a database query — layered on top of a feature that's otherwise just reading statistics views. A separate, non-AI rules engine also evaluates fixed thresholds against the same data to produce a deterministic health score and remediation hints, independent of whether the AI path runs at all — the two are complementary, not the same mechanism.

---

## AI Features

The AI assistant is powered by Google Gemini, deliberately and exclusively — the AI layer is explicitly documented in code as never introspecting the database directly.

### Why the schema is cached instead of resent on every request

The database schema is uploaded to Google's prompt-caching system once and referenced by every subsequent AI request against that connection, rather than being resent with each question. This is a straightforward cost and latency optimization: schemas can be large, they don't change on every request, and re-sending the same context repeatedly would make every AI call slower and more expensive than it needs to be.

### Why quota is checked and decremented atomically

Each user has a daily AI request quota, higher on paid tiers, enforced with an atomic check-and-decrement so that many simultaneous requests can never collectively push a user over their limit through a race condition — every request either succeeds cleanly against the current count or fails cleanly, with no window where two concurrent requests both read the same "under quota" state and both proceed.

### Why streamed responses use a padding trick

Natural-language-to-SQL responses stream back token by token over Server-Sent Events, the same reasoning as query result streaming: the user sees progress immediately rather than waiting for a complete response. Before the real content starts streaming, the server deliberately sends a large blank padding comment down the SSE connection. This exists because intermediary network layers — proxies, CDNs — often buffer a response until a minimum number of bytes have accumulated before forwarding any of it to the client; without the padding, a slow-starting AI response could sit invisibly buffered somewhere in the network path even though the server had already started sending it. The padding forces an early flush so streaming actually behaves like streaming for the end user, not just for the server.

---

## Real-time Collaboration

### Why events are broadcast through Redis instead of directly between sockets

Calyphant runs on multiple servers, so a WebSocket connection from one user might be handled by a different server than another user's. When something needs to reach everyone in a workspace, it's published through Redis, which every server subscribes to — the only way an event on server A reliably reaches a user connected to server B.

### Why events are batched and deduplicated

Events are buffered for a quarter of a second before being sent, so a rapid burst of changes collapses into fewer messages instead of a separate round trip per change, and if the same event fires multiple times in a short window — a schema sync retriggered repeatedly, say — only one message actually goes out. This exists purely to keep the volume of real-time traffic proportional to what a user can actually process, not to what technically happened.

### Kill switches

When a workspace is deleted, every WebSocket connection for it is closed immediately with a code that tells the browser not to reconnect. When a share link is revoked, only the sockets authenticated with that specific token are closed — not the whole workspace. Both are the same underlying mechanism described earlier under share links: a grant disappearing should end active access immediately, not whenever the connection happens to notice on its own.

---

## Notifications

When something significant happens — a backup completes, a migration fails, a teammate joins — users get notified, both in an in-app inbox and, for some event types, by email.

### Why event behavior is centralized instead of decided ad hoc per feature

Every event type is defined once, in a single source of truth that specifies whether it creates an in-app notification, whether it sends an email, whether it's high priority (which exempts it from rate limiting and suppression), and who the email should appear to come from. Centralizing this means a new event type can't accidentally end up with inconsistent behavior compared to a similar existing one, and it means the rules for "does this event spam people" live in one place instead of being reimplemented per feature.

### Why repeat notifications get suppressed, except the important ones

A notification that keeps firing for the same underlying event — a connection failure that recurs, say — is suppressed after the first one within a short window, identified by a fingerprint of the event rather than its exact content. High-priority notifications, like billing events and security alerts, are never suppressed this way, because the cost of a user missing one of those is much higher than the annoyance of one extra email.

### Why delivery goes through a durable outbox instead of firing directly

Notifications are written to a durable record before being dispatched, with retry and backoff built in, rather than being sent inline as a side effect of whatever triggered them. This means a transient failure in the email provider or a momentary outage doesn't silently lose a notification — it gets retried according to its own policy, independent of whether the original triggering request succeeded or is still running.

### Rate limiting

Separate per-user hourly limits on emails and in-app notifications, plus a per-workspace limit on how many events can fan out per minute, exist to contain runaway loops — a misconfigured monitoring alert firing thousands of times shouldn't be able to flood every member of a workspace, and one especially active workspace shouldn't be able to degrade notification delivery for everyone else on shared infrastructure.

### Retention isn't indefinite

Notifications and audit logs don't accumulate forever. On a schedule, older records are archived out to cold storage and then pruned from the live database, with retention windows that scale by tier — cheaper tiers keep less history, higher tiers keep more. This keeps the operational database from growing unboundedly with data that's rarely queried, while still preserving the full history somewhere durable for the tiers and use cases that need it.

---

## Billing

Calyphant uses Flutterwave for payment processing, with the actual provider integration deliberately isolated behind a provider-neutral interface — the reasoning being that Flutterwave-specific details (currency conversion quirks, its particular webhook signature format) shouldn't leak into the core billing logic, which keeps the door open to adding a second provider later without rewriting how billing itself works.

### Why prices are resolved entirely server-side

When a user initiates an upgrade, the price is looked up server-side from a fixed table, using the client-supplied plan and currency purely as lookup keys — never as amounts. A client can ask "what does enterprise cost," it cannot say "charge me one dollar for enterprise." This is the standard defense against a client tampering with what it's charged.

### Why the webhook signature is verified before anything else happens

Flutterwave notifies Calyphant that a payment succeeded via a webhook, authenticated with a signature computed from a shared secret. If the signature doesn't match, the webhook is rejected before its body is even processed. This exists because the webhook is the only channel through which the provider tells Calyphant a payment actually happened — without signature verification, anyone who found or guessed the webhook URL could fabricate a "payment succeeded" event and grant themselves an upgrade for nothing.

### Currency is recorded per subscription, not cryptographically locked

The currency a subscription is billed in is recorded at the time of successful payment, and every subsequent fulfillment for that subscription currently overwrites it with whatever currency was just used — there isn't a hard server-side check today that rejects a payment in a different currency than a previous one. In practice this means the field reflects the last currency actually used, rather than an enforced, unchangeable choice. Anyone relying on "currency is locked after first payment" as a strict guarantee should treat that as aspirational rather than current behavior, and flag it if strict currency pinning turns out to matter for compliance or reporting.

### Entitlements and flags are two different layers on top of tier, not the same thing

Billing tier alone answers "what did this workspace pay for" — but two more mechanisms exist for questions tier can't answer.

Entitlements turn a plan into a durable, timestamped snapshot of the features and limits that applied at a given point in time, resolved independently of whatever the current billing state happens to be. This exists so that changing what a tier includes later doesn't retroactively rewrite what workspaces already on that tier were actually entitled to at the time — entitlements are auditable history, not a live re-derivation from the current plan definition.

Flags are a much smaller, separate mechanism: a per-user override, checked before falling back to whatever the tier would normally grant. This is what makes beta features, staged rollouts, or a one-off manual grant possible without touching the billing or entitlement machinery at all — those are decisions about an individual user, not about what a workspace is paying for.

Collapsing either of these into a single `tier` field would mean losing per-user overrides on one hand, and losing the ability to reconstruct what a workspace was actually entitled to in the past on the other.

---

## Background Jobs

Operations too slow for a web request — large backups, restores, schema diffs — run through Celery, a background job system. The web request registers the job and returns a job ID immediately; the browser polls for completion.

### Why jobs are split across separate queues

Backup jobs, email sending, and heavy schema diffs each go to their own queue. This exists so that a flood of one kind of job — a burst of backup requests, say — can't starve a different kind, like email delivery, of the workers it needs. Without separate queues, one noisy job type could degrade every other feature that happens to share the same worker pool.

### Why a watchdog exists for stuck jobs

A job runs every hour looking for backup or restore jobs stuck in a "running" state for more than 24 hours — almost certainly the result of a worker crashing mid-job, not a real long-running operation. The watchdog forcibly marks these as failed and releases any locks they were holding, so the affected connection becomes usable again instead of staying jammed by a job that will never actually finish.

---

## Security Across the Board

A few principles run throughout the entire codebase, each one showing up in more than one domain above because the same reasoning applies wherever the same risk exists:

**Identifiers are always validated.** Table, column, and schema names passed through the API are checked against a strict pattern before ever being used in SQL — a defense against quote-breakout injection that holds even if something else fails.

**Encryption keys are never in the database.** The single most sensitive thing Calyphant stores — connection credentials — is only ever readable if both the database and the application's environment are compromised together.

**Internal networks are always blocked.** Any user-supplied database URL has its hostname resolved and checked against private address ranges before a connection is attempted, so Calyphant can't be turned into a tool for reaching infrastructure it was never meant to touch.

**Audit logs are immutable.** Administrative changes, row edits, schema modifications, and force-applies are all written to an append-only trail that nothing in the application can update or delete.

**Destructive operations require a server-issued, single-use token bound to what was actually reviewed.** This shows up in row deletion, schema DDL, and migration force-apply alike, for the same reason each time: a plain "yes, confirmed" flag doesn't verify the thing being executed is the thing that was shown to the user, and the token binding closes that gap.

---

## A Note on Reading This Document

Every domain above earns its section because it owns a distinct piece of reasoning — not because it maps one-to-one with a folder in the codebase. Where a domain has grown more mechanisms than its name suggests (migrations, in particular, now spans dry-run validation, governance, drift detection, and schema simulation as genuinely separate concerns), this document tries to explain each mechanism by the specific failure it exists to prevent, rather than by what function implements it. That's the test worth applying to any future addition to this document: does this paragraph explain why, or does it just restate what the code already makes obvious.
