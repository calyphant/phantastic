# Calyphant — How It Works and Why

> A plain-language guide to the thinking behind every major part of the platform.

---

## What Calyphant Is

Calyphant is a workspace for PostgreSQL databases. Instead of juggling separate tools for querying data, editing tables, managing schema changes, and making backups, Calyphant brings all of that into one place — and it does it for databases that live anywhere: your laptop, Neon, Supabase, AWS, Railway, wherever.

The big idea is that a developer should be able to connect any Postgres database, and immediately have a spreadsheet-style editor for their data, a migration system for their schema changes, a backup system with one-click restore, a monitoring dashboard, and an AI assistant that understands their actual database structure — all without leaving the tab.

---

## Accounts and Getting In

### Why email is verified before anything is written to the database

When someone signs up, nothing about them is immediately stored in the permanent database. Instead, their details (email, name, and a hashed version of their password) sit in Redis — a fast, temporary store — under a random token, for up to 24 hours. An email goes out with a verification link.

This pattern exists because it is impossible to verify ownership of an email address before the user clicks the link. Writing the account to the permanent database first and then verifying would mean the system accumulates unverified, potentially fake accounts forever. By keeping unverified accounts only in Redis, they automatically disappear after 24 hours if the link is never clicked.

When the user does click the link, the account is written to the permanent database, their personal workspace is created at the same time in the same operation, and they are immediately logged in. There is no separate "set up your workspace" step.

### Passwords

Passwords are hashed using Argon2id, which is specifically designed to be slow and memory-intensive to compute. The reason is that if someone ever obtains the database, brute-forcing the passwords is computationally expensive enough to be impractical. The original password is never stored.

If the hashing settings are upgraded in the future, any user who logs in with an old hash gets their password silently re-hashed to the new standard in the background during login. This means security upgrades apply automatically without forcing password resets.

### Session tokens

After logging in, two tokens are issued:

- An **access token** that expires in 60 minutes. This is what gets sent with every API request. It contains the user's ID, their billing tier, their active workspace ID, and a flag for whether they are a super admin. All of this is encoded inside the token itself so most requests do not require a database lookup to check permissions — the information is right there.

- A **refresh token** that lasts 30 days. When the access token expires, the client uses the refresh token to get a new pair without asking the user to log in again.

### API keys

For developers who want to use Calyphant programmatically, API keys are available. The raw key is shown exactly once and never stored. What gets stored is a SHA-256 hash of the key, so even if someone obtained the database they could not recover usable keys. When a key is used, the hash is computed from the incoming key and looked up — if it matches, access is granted.

---

## Workspaces and Teams

Every user gets a personal workspace when they register. A workspace is the unit that contains everything — connections, saved queries, backups, migrations, members.

Users can invite others to their workspace with one of four roles: owner, admin, editor, or viewer. Each role can only manage roles below it. An editor cannot promote someone to admin. An owner cannot be removed without transferring ownership first.

When an invitation is accepted, the accepting user's account is considered verified if it wasn't already, because clicking an invite link sent to their email is proof of email ownership. This is a deliberate shortcut to prevent a frustrating situation where someone is invited by a colleague but blocked from joining because they haven't verified their email.

### Share links

Workspaces can generate share links — special tokens that give anyone who holds them read-only access without needing a Calyphant account at all. These are useful for showing a client or stakeholder the current state of a database without setting up an account for them. Share links can have expiry dates and usage limits. When a share link is revoked, any active sessions using it are terminated instantly — the server closes those WebSocket connections immediately rather than waiting for them to expire naturally.

---

## Connecting Databases

### How connections are stored

The connection URL for a database — which contains the hostname, credentials, and everything else needed to connect — is never stored in plain text. It is encrypted using a key that lives in the application's environment, not in the database. This way, even with full database access, an attacker cannot extract working database credentials without also having the application's encryption key.

The encryption uses a scheme that supports multiple keys simultaneously, which means when keys are rotated (changed for security reasons), old connections encrypted with the previous key can still be decrypted during a transition period, and then gradually re-encrypted with the new key in the background.

### Preventing server-side request forgery

When a user provides a database URL, the hostname is immediately resolved to an IP address. If that IP address is a private network address (like 192.168.x.x or 10.x.x.x), the connection is rejected. This prevents an attacker from pointing Calyphant at internal infrastructure it should not be able to reach.

### Detecting where the database lives

When a connection is tested, the hostname is matched against known patterns for popular hosting providers: Neon, Supabase, Railway, Render, AWS RDS, Google Cloud SQL, Azure, and others. This detection is used for a couple of practical reasons. Providers like Neon and Supabase put databases to sleep when idle, so Calyphant knows to wait longer during the connection test and to offer keep-alive features.

### Keep-alive pings

Some cloud database providers suspend compute when a database has not been used for a while, which means the next connection attempt wakes the database up — and that takes a few seconds. For users who pay for premium tiers, Calyphant can run background keep-alive pings every few minutes to prevent this suspension from happening. These pings run as scheduled background jobs and simply send a "select 1" query to the database.

### Privilege awareness

When a connection is established, Calyphant checks what the connected database user is allowed to do. Can they create tables? Run migrations? Install extensions? Monitor performance stats? These permissions are stored alongside the connection and used throughout the application. If a connection is read-only, buttons that would trigger writes are blocked before any SQL is even attempted — the system does not try the operation and then report a failure.

---

## Querying Data

### The query editor

When a user runs a SQL query, a few things happen simultaneously. The query is sent to the target database with a time limit based on the user's billing tier — free users get 60 seconds, enterprise users can get up to 20 minutes. If the query does not finish in time, the database server itself cancels it (not just the connection), so no zombie queries are left running.

The number of rows returned is also capped per tier. A user on the free plan gets 10,000 rows maximum. This is enforced before the results reach the browser.

### Streaming large results

For large result sets, results are streamed back to the browser as they come in rather than waiting for all of them. This means the user starts seeing data immediately. The stream is delivered as Server-Sent Events — a standard web technique for one-way real-time communication from server to browser. If the user closes the tab while the query is still running, the server detects the disconnect and cancels the query on the database server.

### Query history

Every query a user runs is saved to a history log. This is written in the background after the response is sent — meaning the user gets their results immediately and the history recording happens asynchronously. A failure to write history never causes the query to fail.

### Saved queries

Queries can be saved with a name, description, and tags. Saved queries belong to the workspace, so team members can share useful queries with each other.

### Abuse protection

If a user repeatedly runs queries that time out, the system counts these. After 20 timeouts within an hour, the account is automatically flagged and their compute limits drop to near nothing (a 5-second timeout, 100 row maximum). This "penalty box" exists to prevent one user from degrading performance for everyone else. Super admins can review and lift flags manually.

---

## Editing Table Data

### The spreadsheet editor

The table editor lets users browse and modify rows directly. Under the hood, all reads happen inside a "repeatable read" database transaction — a setting that guarantees the row count and the rows themselves are counted from the same consistent snapshot of the database. Without this, a count query and a fetch query might see different data if another user is actively writing between them.

### Conflict detection

When two users have the same table open, they could both try to edit the same row at the same time. Calyphant handles this in two ways.

The first is **optimistic concurrency**: when a user submits an edit, the system compares their snapshot of the row against the current state of the database. If any column has changed since they last loaded the row, the edit is rejected with an explanation of which fields changed and what the new values are. The user can review the conflict and decide how to proceed.

The second is **editing presence**: when a user clicks into a row to edit it, a signal is sent to Redis recording their intent, with a 30-second expiry. Other users in the same workspace see this signal in real time through the WebSocket connection and their UI shows that the row is being edited by someone. If the editing user closes their browser or loses connection, the signal expires automatically after 30 seconds.

### Deletes require confirmation

Deleting a row or bulk-deleting rows is a two-step process. The first request returns a preview — how many rows would be deleted, a sample of their primary keys — without deleting anything. The actual deletion only happens when the client confirms. This exists because a delete with an accidental WHERE clause can be catastrophic, and the extra confirmation step prevents accidents.

### Undo

Edits to rows are logged in an audit trail. If a user wants to undo their last edit to a row, the system reads the "before" state from the audit trail and restores it. This only works for updates — inserts and deletes cannot be undone through this mechanism.

---

## Schema Changes and Migrations

### Why migrations matter

A migration is a recorded, versioned change to the structure of a database — adding a column, creating a table, changing a data type. Migrations are important because they make schema changes repeatable and reversible, and they give a team a shared history of how the database structure evolved over time.

### Creating a migration

When a developer writes a migration in Calyphant, the SQL is validated before it is saved. A dry run is executed inside a transaction that is immediately rolled back — this catches syntax errors without actually changing anything. The result of this validation is stored alongside the migration.

Migrations also get conflict detection. If two developers have both created migrations that touch the same table, Calyphant flags the overlap when the second one is created. The system uses a real SQL parser to extract which tables and objects each migration touches, so the detection is accurate rather than based on fragile text matching.

### The order problem

In a team environment, two developers might both create migrations against the same version of the database (one added a column, the other added an index, both at the same time). When it comes to applying them in order, they cannot simply be run in creation order without risking a failure. Calyphant detects this divergence and offers resolution strategies: accept both as safe to run sequentially, reorder one to run after the other, skip one, or squash both into a single combined migration.

### Applying migrations

When a migration is applied, two timeouts are set inside the database transaction: a 2-second limit on acquiring any locks (so a large table being queried does not cause the migration to hang indefinitely), and a 30-second limit on the actual SQL execution. If either limit is hit, the operation is cancelled and the error is shown clearly — not as a cryptic database error, but as a plain explanation of what happened and why.

### Rollbacks

If a migration has a corresponding "undo" script (called the down SQL), it can be rolled back. Migrations without down scripts cannot be rolled back through Calyphant — manual intervention is required.

### Exporting as Alembic files

For developers who use Alembic (a popular Python migration tool), Calyphant can export any migration as a `.py` file in Alembic's format, ready to drop into an existing project.

---

## Schema Editor

### Visual DDL

Instead of writing SQL to add a column or create an index, the schema editor lets users do it through a form. Behind the scenes, Calyphant generates the correct SQL, shows it to the user for review, and then executes it.

### Dangerous operations require confirmation

Operations like dropping a table, dropping a column, or dropping a constraint follow a two-phase confirmation pattern similar to row deletion. The first request returns the SQL that would be executed and a one-time token. The actual execution only happens when the client submits the token along with confirmed=true. The token is stored in Redis with a 15-minute expiry and is single-use, so a token cannot be replayed.

The reason the token must match is subtle: without server-side binding between the previewed SQL and the executed SQL, a client could preview one operation and then execute a different one with the same confirmed=true flag. The token prevents this.

### Extension awareness

Some column types require PostgreSQL extensions to be installed. Vector columns require pgvector. Geographic columns require PostGIS. Calyphant checks whether the required extension is installed before attempting to create such a column, and provides a clear error directing the user to the extensions manager if it is not.

### Schema comparison (diffing)

Calyphant can compare two database schemas and show exactly what SQL would need to be run to bring one in line with the other. This works by running a tool called migra, which connects to both databases and produces the SQL diff. Because this operation can be slow for large schemas, it runs as a background job and the browser polls for the result rather than waiting.

---

## Extensions

PostgreSQL supports hundreds of optional extensions that add new data types, functions, and capabilities. Calyphant maintains a catalogue of the most commonly used ones with descriptions and documentation links. When Calyphant encounters an extension that is not in its catalogue (because someone has something unusual installed), it silently dispatches a background job to fetch information about it from public registries. The user never waits for this — the information is populated for their next session.

---

## Backups

### What gets backed up

Calyphant's native backup format (`.calyph`) contains both the database schema and the data. It is a compressed file where each line is a JSON object — the first contains metadata, the second describes the schema, and subsequent lines contain the actual table data.

### Chunking large databases

For databases with large amounts of data, a single backup file could be enormous. Calyphant automatically splits backups into multiple parts once the data exceeds 50 megabytes per file. Each part is a valid, self-contained backup file that includes the full schema, so any individual part can be inspected independently. When restoring, all parts are read in sequence.

### Storage

Backups are stored in Cloudflare R2, which is an S3-compatible object storage service. Each backup is uploaded in chunks as it is generated — there is no point where the entire backup exists in the server's memory at once. This means even a very large database can be backed up without the server running out of memory.

### Conflict-aware restore

Restoring a backup is a two-phase process. The first phase scans the backup data against the live database and reports any conflicts — rows whose primary keys already exist. This report is shown to the user before anything is written. The user can then choose a strategy: skip conflicting rows, overwrite them, or review each one individually. Only after choosing a strategy does the actual restore begin.

### Scheduled backups

Users on paid tiers can configure automatic scheduled backups using standard cron expressions (like "every day at 2 AM"). The scheduler runs as a background job that checks every minute for any schedules that are due. When a scheduled backup completes or fails, the owner receives an email notification. Manual backups that the user triggers themselves do not send emails — the assumption is that the user is watching the interface and will see the result directly.

### Storage quotas

The total size of all a workspace's backups is tracked in Redis as a running counter. When a new backup is created, the counter is incremented. When a backup is deleted, it is decremented. Before starting a new backup, the counter is compared against the tier's limit. This makes the check instantaneous rather than requiring a database query that sums all backup sizes.

---

## Monitoring

The monitoring section connects to the target database and runs a series of read-only queries against PostgreSQL's built-in statistics tables. It shows things like the total database size, which tables are largest, which indexes exist and how often they are actually used, which queries are slowest, and how connections are being used.

If the connected database user does not have permission to read all of these statistics, Calyphant degrades gracefully — it shows whatever it can access and marks the restricted sections as unavailable with an explanation of which database role would be needed to see them. It never shows an error page.

### AI index recommendations

For users on paid tiers, the monitoring section can call an AI to analyse the slow query patterns and the existing indexes and suggest which new indexes to create. The AI is given the schema and the slow query data, and it responds with specific CREATE INDEX statements along with explanations of why each one would help. Any suggested index can be turned into a migration with one click.

---

## AI Features

The AI assistant is powered by Google Gemini. To make it fast and cost-effective, the database schema is uploaded to Google's caching system once and referenced by all subsequent AI requests. This means the AI does not need the schema re-sent with every question — it is already waiting.

The main AI feature translates plain English questions into SQL. A user can type "show me all orders from last month where the total was over $500" and get back a query they can run immediately. The response streams back in real time, word by word, so there is no waiting for a complete response before seeing anything.

Each user has a daily quota of AI requests, which is higher on paid tiers. Quota is checked and decremented atomically — meaning that even if many requests arrive simultaneously, each one either succeeds or fails cleanly, with no risk of going over the limit due to race conditions.

---

## Real-time Collaboration

### WebSockets

When multiple users are in the same workspace, they see changes in real time through a persistent WebSocket connection. When one user applies a migration, the other users' migration lists update. When a schema change is made, others see it. When a row lock is claimed, others see who is editing.

### Cross-server broadcasting

Calyphant can run on multiple servers simultaneously. A WebSocket connection from one user might be handled by server A while another user's connection is on server B. When an event needs to be broadcast to all users in a workspace, it goes through Redis's publish/subscribe system so every server learns about it and delivers it to their connected users.

Events are buffered in memory for 250 milliseconds before being sent. This means if a series of changes happen in rapid succession, they are batched into a smaller number of messages rather than triggering a separate network round-trip for each one. The deduplication also means if the same event fires multiple times in a short window (like a schema sync being triggered repeatedly), only one message is actually sent.

### Kill switches

When a workspace is deleted, all WebSocket connections for that workspace are closed immediately with a specific code that tells the browser not to attempt reconnection. When a share link is revoked, only the connections that authenticated with that specific token are closed — not the whole workspace.

---

## Notifications

When significant things happen — a backup completes, a migration fails, a teammate joins — users receive notifications. These appear in an inbox within the application and, for certain events, are also sent by email.

Each event type has a defined behaviour in a central configuration table that specifies: should this create an in-app notification? Should it send an email? Is it high priority (which exempts it from rate limiting)? Who should the email appear to be from?

Emails are sent through SendPulse. The email content is the same for everyone — templates defined in one file so the visual design stays consistent. All HTML is sent Base64-encoded, which is a requirement of the SendPulse API.

Notifications that repeat frequently (like a connection failure that keeps occurring) are suppressed after the first one within a five-minute window. High-priority notifications like billing events and security alerts are never suppressed.

### Rate limiting

To prevent the system from being abused to flood users with messages, there are per-user limits on how many emails can be sent per hour and how many in-app notifications can be written per hour. There are also per-workspace limits on how many events can be fanned out per minute. These limits exist to protect the system from runaway loops (like a misconfigured monitoring alert that fires thousands of times).

---

## Billing

Calyphant uses Flutterwave for payment processing. When a user initiates an upgrade, Calyphant creates a payment link through Flutterwave's API and redirects the user there. After the payment, Flutterwave sends a webhook notification to Calyphant confirming the transaction, at which point the user's tier is updated in the database.

Payments can be made in both Nigerian Naira and US Dollars. The currency is the user's choice and is locked after their first payment. Prices for each tier in each currency are defined server-side — the server determines what to charge based on the chosen tier and currency, so the price cannot be manipulated by the client.

The webhook is authenticated using a signature — a hash of the webhook payload using a secret key that only Calyphant and Flutterwave know. If the signature does not match, the webhook is rejected without processing.

---

## Background Jobs

Many operations that would take too long for a web request — large backups, database restores, schema diffs — are handled by Celery, a background job system. The web request registers the job and returns immediately with a job ID. The browser then polls a status endpoint until the job is complete.

Jobs are assigned to different queues based on their type. Backup jobs go to the backups queue. Email sending goes to the notifications queue. Heavy schema diffs go to a separate compute queue. This separation means a flood of backup jobs cannot block email delivery, and vice versa.

A watchdog job runs every hour and looks for any backup or restore jobs that have been stuck in a "running" state for more than 24 hours. These are almost certainly the result of a worker crash, not a real operation. The watchdog forcibly marks them as failed and clears any locks they hold, so the connection is usable again.

---

## Security Across the Board

A few principles run throughout the entire codebase:

**Identifiers are always validated.** Any table name, column name, or schema name passed through the API is checked against a strict pattern before it is ever used in SQL. This prevents quote-breakout SQL injection even if other defenses fail.

**Encryption keys are never in the database.** Connection URLs are the most sensitive data Calyphant holds. They are encrypted before storage and the encryption key lives in the application's environment. The database and the encryption key must both be compromised for any credentials to be exposed.

**Internal networks are always blocked.** When connecting to a user-provided database URL, the hostname is resolved to an IP and checked against known private address ranges before any connection is attempted. This prevents Calyphant from being used to scan or attack internal infrastructure.

**Audit logs are immutable.** All significant actions — administrative changes, row edits, schema modifications — are written to an append-only audit log. Nothing in the application can update or delete audit log entries.

**Confirmation tokens for destructive operations.** Any operation that destroys data requires a server-generated token that was issued specifically for that operation. This prevents scenarios where a client could replay a confirmation for a different destructive operation than the one that was reviewed.
