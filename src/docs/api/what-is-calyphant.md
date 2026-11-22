# What Is Calyphant?

> A hands-on, plain-language walkthrough of what actually happens, step by step, when someone uses Calyphant. No programming background required — but every number, sequence, and edge case below is real, taken directly from how the system behaves, not simplified away.

---

## The One-Paragraph Version

Calyphant is a single place to work with a Postgres database — any Postgres database, wherever it happens to live. It replaces a pile of disconnected tools (a spreadsheet-style data browser, a schema-change tool, a backup script, a health dashboard) with one product where every part already knows about the others. What follows is not a list of features. It's a description of the actual machinery: what happens in what order, what gets checked, what gets remembered, and what happens when two things collide.

A note on vocabulary before diving in: Calyphant keeps two kinds of storage running behind the scenes. The **permanent record** is a real database — the thing of record, changes to it are durable. The **fast temporary store** is a much faster, in-memory scratchpad used for short-lived things: a token that should expire in ten minutes, a counter, a lock that should release itself if nobody's watching. Anything described as having a "TTL" (time-to-live) or an "expiry" almost always lives in that fast store, not the permanent record. There is also a **background job system** — a queue of work that's too slow to make a browser wait for, picked up by separate worker processes running behind the scenes on a schedule or on demand.

---

## Signing Up and Getting In

### Registering an account

Nothing is written to the permanent database the moment someone signs up. Instead:

1. The system checks whether that email already has a real account. If it does, it deliberately returns the exact same generic "check your inbox" response as a brand-new signup — it never reveals whether an email is already taken.
2. If not, a random token is generated, the password is hashed immediately (never stored as plain text, even briefly), and the whole pending record — email, name, password hash — is written into the fast temporary store under that token, with a **24-hour** expiry. If someone re-registers the same unverified email a second time, the old pending record is atomically replaced, never left as a second, competing token.
3. A verification email is queued for sending. The web request waits up to **2 seconds** for that queuing to succeed; if it fails, the signup itself fails with an error asking to try again — signup can't silently "succeed" without an email actually being queued.

Because nothing is written to the permanent database until the email is verified, no other part of the system ever has to reason about "an account that might not really exist yet." An unconfirmed signup simply expires on its own after 24 hours if nobody clicks the link — nothing needs cleaning up.

### Verifying the email

Clicking the link submits the token. The server "claims" the token using an atomic operation — checks whether some other request already grabbed this exact token in the last **5 minutes** (if so, this request is told "verification is already in progress, retry shortly," a safeguard against a double-click or a retried request racing to create two accounts) and, if the claim succeeds, the account row is finally created for real: verified, active, with the password hash from the pending record. In the same operation, a personal workspace is created for the new user — there is no separate "set up your workspace" step; verifying your email and getting a workspace happen together, atomically. A welcome email is queued (best-effort — its failure doesn't block anything), and the user is logged in immediately with a fresh pair of tokens.

If the account creation step hits a conflict — say, some other path already created the permanent account with that email — the pending record is cleaned up and the person is told the account already exists and is verified, rather than left in limbo.

### Logging in

A failed login always returns the same generic "invalid email or password" message — except for one deliberate asymmetry: if the email doesn't correspond to a real account yet, but does match a still-pending, unverified signup, **and** the supplied password matches what's stored in that pending record, the system tells the person specifically that they need to verify their email. This disclosure only happens to someone who already proves they know the correct password — an attacker with no password can't use failed logins to fish out which emails are mid-signup.

A successful login does something invisible: it checks whether the stored password hash was created with older, weaker settings than the ones currently configured, and if so, silently re-hashes the password under the current standard and saves it — nobody has to reset their password just because the hashing strength was tightened; it upgrades itself the next time they log in.

### Tokens: why there are two, and what "logging out everywhere" actually means

Every login issues two tokens: an **access token** valid for 60 minutes, and a **refresh token** valid for 30 days. The access token carries the person's identity, tier, and workspace scope baked directly into it, so most requests never need to look anything up in the database to check who's asking — a meaningful speed win in a product that runs a lot of requests. The tradeoff is staleness: if someone's role changes or they get banned, an already-issued access token doesn't instantly know that. To close that gap without going back to a full database check on every single request, the token also carries two small counters — one for the user, one for the workspace — that are compared against the current values on every request. If either counter has moved (because something bumped it — a password change, a ban, a role change, a removed membership), the token is rejected immediately, even though it hasn't technically expired yet.

Certain actions bump the user's counter: changing or resetting a password, confirming an email change, deleting the account, and — this is the important one — **detecting that a refresh token was replayed**. Refresh tokens are single-use: using one to get a new access token consumes it and issues a brand-new one in its place (this rotation is done as one atomic operation, so a used token can never be reused even a split second later). If an already-consumed refresh token is ever presented again, that's treated as a strong signal it was stolen — the system responds by bumping the person's counter, which instantly kills every access token and every refresh chain they currently hold, everywhere, without needing to track individual sessions one by one.

"Logging out" on one device deletes just that device's refresh token from the fast store — the access token isn't touched and is left to expire naturally within the hour, with the client expected to discard it locally. "Logging out everywhere" is the blunt version: bump the counter, and every session dies at once.

### Resetting a forgotten password

Requesting a reset always returns success silently, whether or not the email is real — no way to tell from the outside which emails exist. If it is real, a token is generated with a **1-hour** expiry, replacing any earlier outstanding reset token for that account (only one can be "live" at a time). Confirming the reset consumes the token in one atomic read-and-delete step — so it's single-use by construction, not by a flag that could theoretically be raced. A password reset also bumps the user's session counter, killing every other active session.

### Changing your email address

Requesting a change requires the current password. If the new address is already someone else's, or is literally the same as the current one, the system returns the same generic "accepted" response either way — never revealing which. A confirmation email goes to the *new* address; clicking it re-checks that the account's email hasn't changed again in the meantime, re-checks the new address still isn't taken (a small race-closing step), and only then actually swaps it — bumping the session counter so the person has to log in again under the new address.

### Deleting your own account

Blocked outright if you are the sole owner of any workspace — you have to transfer ownership or delete the workspace first, so an account deletion can never leave a workspace with nobody accountable for it. Deletion is "soft": the row isn't removed, but the email is rewritten to a placeholder (freeing the real address for someone else to use later), the name is cleared, every session dies. If the account had a custom profile picture stored separately, that gets cleaned up as its own follow-up step after the main deletion commits — and if that cleanup step fails, the earlier changes are rolled back and the whole deletion is treated as unsuccessful, specifically so a retry doesn't leave a half-deleted account with an orphaned picture still sitting in storage.

### Which credential proved who you are, and what it's allowed to do

A request can arrive authenticated in one of three distinct ways, tried in a fixed order: an API key (recognized by its distinctive prefix), then a signed access token, then — only if the credential doesn't even look like a signed token — a redeemed share-link guest session. A credential that looks like a signed token but fails to verify is rejected immediately and never falls through to be tried as something else; only something that isn't shaped like a signed token at all gets a second chance as a share-link session. Certain sensitive actions — creating a workspace, deleting your own account — are further restricted to *only* an interactive, browser-issued access token; an API key can authenticate plenty of ordinary API calls but is explicitly blocked from a short list of the most consequential ones.

### API keys

Meant for programmatic (not browser) access. The raw key is shown exactly once at creation and never stored — only its cryptographic fingerprint and a short preview persist. A key can only be minted for the workspace the caller is currently authenticated into, and it's re-checked against live membership every time it's used, not just trusted at creation. Even a perfectly valid, unexpired key is refused if the owning account isn't verified — described in the code as closing "the side door." Its last-used timestamp is updated at most once every **5 minutes**, to avoid writing to the database on every single API call.

### Numbers behind the account-and-access layer, at a glance

| What | Number |
|---|---|
| Access token lifetime | 60 minutes |
| Refresh token lifetime | 30 days |
| Pending (unverified) signup record | 24 hours |
| Email-verification double-submit lock | 5 minutes |
| Password reset link | 1 hour |
| Email-change confirmation link | 1 hour |
| Workspace invite | 7 days |
| Registrations from one network address | 10 / hour |
| Login attempts from one network address + email | 10 / hour |
| Resend-verification attempts | 3 / hour |
| Password reset / email-change confirmation attempts | 8 / hour |
| Workspace invites sent by one person | 50 / hour |
| Password length | 8–128 characters |
| Profile picture upload | 5 MB max, resized to a 256×256 square |

---

## Workspaces, Teams, and Who Can Do What

A **workspace** is the container — the boundary around one team's connections, backups, saved queries, and history. A **team** is the people inside it, each with one of four roles: viewer, editor, admin, owner. Role management follows a strict "strictly below" rule enforced in code, not just described in a document: an admin can manage editors and viewers, but can never promote someone to admin or touch another admin or the owner — only an owner can create a second admin or hand off ownership. This closes off a specific failure mode where a promoted peer immediately turns around and manages the person who promoted them.

Membership caps scale by billing tier: 2 members on the free tier, 15 on Team, 50 on Business, 200 on Enterprise — checked both when an invite is created and, independently, again when it's accepted (since days can pass between the two, and the workspace might have filled up in the meantime).

### Inviting someone

The inviter's role must be strictly above the role they're granting — an admin can invite an editor or viewer but never another admin. An invite token is valid for 7 days. A separate limit caps invites at 50 per hour per inviting person, checked *after* the invite is already saved — so hitting that limit only blocks the notification email from going out, not the invite's actual validity.

### Accepting an invite

The invite row and the workspace row are both locked for the duration of the accept operation, specifically to stop two simultaneous accept attempts (two tabs, a double-click) from both succeeding. The invite's stored email is checked against the accepting account's own email — an invite is bound to a specific address, not just to whoever holds the link. If the account wasn't verified yet, accepting the invite verifies it on the spot: the invite was sent to a specific address, and being able to log in as that address and redeem the token *is* the proof, so there's no separate "confirm your email" loop layered on top.

### Changing a role, removing a member, transferring ownership

Every one of these re-derives the acting person's *current* role from a freshly locked database row rather than trusting whatever the request claims — closing a window where a role could have changed between an earlier check and the actual mutation. Removing a member does something beyond the database update: it actively disconnects that person's live, real-time connection to the workspace immediately, with a signal telling the browser not to reconnect — so removal isn't just "future API calls will fail," it's "you're kicked out right now, even mid-session." The same targeted disconnect happens when someone leaves voluntarily.

An owner can't leave, and can't be removed, while they're the only owner — the system computes whether any *other* member also holds the owner role before allowing it. Transferring ownership requires the caller to currently be the owner (an admin can't force it, even onto themselves) and the recipient to already be a member — you can't transfer straight to an outsider; they have to join first. The old owner is demoted to admin in the same operation, not left as a co-owner.

### Deleting a workspace

The owner-initiated path is a soft delete: the workspace is deactivated, and its name and web address are freed for reuse by someone else in the future. Every live connection currently open to that workspace is disconnected at once — the whole "room" is torn down, not just individual members' connections.

### Share links: temporary, no-account access

A share link gives read-only access without requiring the holder to have a Calyphant account at all — useful for showing a client the current state of a database. Links can carry an expiry (1–365 days) and a maximum number of uses. Redeeming a link is built to be safely retried: if the same request is sent twice (a network blip, a client retry) with the same idempotency marker, the second attempt returns the exact same result rather than burning a second use of the link. The actual "consume a use" step is one atomic database update that checks the link is still valid *and* increments its use counter in the same instruction — so two people racing to redeem the very last remaining use can never both succeed.

Revoking a link does more than stop new redemptions: it immediately marks every already-issued guest session under that link as revoked, and — just like removing a member — actively disconnects any live session currently using it, right away, regardless of whether its underlying access token has technically expired.

### The live channel every open workspace keeps open

The moment someone opens a workspace, their browser opens a live, two-way connection to a server, authenticated with either a normal access token or a redeemed share-link session — and, notably, only for the brief moment it takes to check that credential; unlike an older version of this mechanism, no database connection is held open for the entire lifetime of that live channel, which can otherwise last for hours. A missing or invalid credential closes the connection immediately with a code telling the browser plainly whether it's worth retrying (a dead credential should never trigger an automatic reconnect loop). Once connected, the only message type the server actually responds to is a simple "are you still there" ping, replied to with a "yes"; every other kind of update — someone joined, someone was removed, a migration finished — flows one-way, from server to browser, never the other way. If nothing arrives from the browser for 30 seconds, the server itself sends a ping first, so the connection is proven alive from both directions periodically even during quiet stretches.

---

## Platform Administration

A small set of accounts can act across the entire platform — separate from ordinary workspace roles. Every one of their dangerous actions requires a written reason before the system lets it proceed; some require retyping something specific about the target (the exact email, the exact workspace name) as a manual double-check against acting on the wrong row by mistake. An administrator can never ban, delete, or change the tier of their own account, and can never touch another administrator at all — a rule that exists specifically so a single compromised or careless top-level account can never lock out the rest of the admin team with nobody left able to undo it.

A few specific mechanics worth knowing:

- **Banning** flips the same "active" flag that ordinary login checks — it doesn't instantly kill an already-issued access token by itself, but that token's very next request re-reads the live "active" status from the database and fails immediately, so in practice a ban takes effect on the person's next action, not their current one.
- **Impersonating a user** mints a short-lived token — capped at 15 minutes regardless of how long normal sessions last — with no refresh token issued at all, and with a hidden marker baked into the token recording exactly which administrator initiated it, in addition to a separate permanent log entry.
- **AI credit grants and deductions** are never edits to an existing balance — every grant or deduction is its own new, permanent ledger entry (a deduction is just a grant with a negative amount), so the full history of who granted or took what, and when, is always reconstructable rather than overwritten.
- **Diagnostics** (checking database connectivity, the fast store, and backup tooling) are limited to running once every 30 seconds, globally, shared across every administrator — one person running a full check blocks anyone else from running even a single check for the next half-minute. A missing backup tool is reported only as a warning, not a failure, since it isn't necessarily fatal to the platform as a whole; the overall status of a full diagnostics run is always as bad as its single worst individual check.
- **Feature flags** come in two shapes: a per-person override that automatically expires after a configurable number of days (defaulting to 30), and a system-wide flag with no expiry at all that stays set until someone explicitly changes it again.
- **Force-verifying** a user's email, **hard-deleting** a user (which requires retyping their exact email and is blocked entirely for temporary/demo accounts, which have their own dedicated deletion path), **force-deleting a workspace** (which requires retyping its exact name, attempts to cancel any active subscription first but proceeds even if that cancellation fails, and performs a real, permanent deletion rather than the soft deactivation an owner-initiated deletion performs), **rolling back or force-applying a migration**, **force-unlocking a stuck connection**, **overriding someone's personal rate limits**, and **issuing a manual refund** (which requires the original charge to have genuinely reached the payment provider and be in a refundable status, and always refunds the full original amount) are all available, and every one of them writes its own permanent audit entry.
- **Exporting a person's or a workspace's full data** (for legal/privacy requests) bundles their core records together with up to the first 1,000 matching permanent log entries, explicitly flagging if more exist beyond that cap — and the export action itself is logged as an auditable event, including who requested it and whose data it covered.

---

## Connecting a Database

### Creating a connection

Before anything is saved, the submitted connection string is actually tested live against the real database. A few checks happen first, all before that:

1. If the connection string doesn't specify how strictly to verify the database's identity certificate, the request is refused with a specific error unless the caller has explicitly acknowledged accepting a less-strict mode — Calyphant will not silently pick a certificate-checking mode on someone's behalf.
2. Turning on the "keep this database awake 24/7" option is blocked on the free tier with a clear message; the free tier only keeps a database awake while someone actually has the tab open.
3. The system checks for name collisions — same display name, same generated identifier, or literally the same physical host+port+database triple already registered under a different name in this workspace.

### Blocking access to internal networks

This is one of the most consistently enforced protections in the whole product. Whenever a database hostname is supplied, it's resolved to a real network address, and that address is checked against three categories: loopback addresses, private/internal network ranges, and "link-local" addresses — which specifically covers cloud metadata endpoints (services cloud providers expose only to machines running inside their own infrastructure). If the resolved address falls into any of those, the connection attempt is refused outright, with the reasoning spelled out plainly: Calyphant's own servers can reach places a person's browser cannot, so without this check, "test this connection" could quietly be turned into a way of reaching infrastructure nobody was ever supposed to be able to touch from outside.

### Testing whether a database is actually reachable

The whole test is wrapped in an automatic retry: up to 3 attempts, with increasing pauses between them (roughly 1 second, then 2, capped at 8). The system also detects — purely from the hostname pattern — which of several well-known cloud providers is hosting the database:

| Hostname pattern | Recognized as | Known to sleep when idle? |
|---|---|---|
| `.neon.tech` | Neon | Yes |
| `.supabase.co` | Supabase | Yes |
| `.railway.app` | Railway | Yes |
| `.render.com` | Render | Yes |
| `.aivencloud.com` | Aiven | No |
| `.rds.amazonaws.com` | AWS RDS | No |
| `.cloudsql.google.com` / `.gcp.sql.goog` | Google Cloud SQL | No |
| `.postgres.database.azure.com` / `.database.windows.net` | Azure | No |
| `localhost` / `127.0.0.1` | Local machine | No |

For the four sleep-prone providers specifically, the connection attempt is given **20 seconds** instead of the usual **10**, and a failure that looks like "still waking up" (a specific, recognized family of connection-refused/timeout symptoms) is reported back as "your database is waking up, try again" instead of a scary, generic failure. On a successful connection, the system also records which of several common add-on capabilities (vector similarity search, full-text search helpers, and so on) are already installed, purely by checking what Postgres itself reports.

### Checking what the connection is actually allowed to do

Rather than let someone try an action and discover only then that they lack permission, Calyphant checks a handful of cheap things up front, once, and remembers the answer: can this database role create things, does it look like it can write data, can it read performance statistics, and — trickiest of all — can it actually install extensions. That last one can't be answered by just reading Postgres's own catalog of what's installed, because on several popular managed providers, ordinary (non-superuser) roles are quietly allowed to install extensions the catalog claims require superuser. So the check instead does a real, tiny test: it starts a genuine database transaction, attempts to install one small, harmless, universally-available extension, and then **always** rolls the transaction back regardless of whether the attempt succeeded — leaving zero trace either way, while still learning the true answer. If the whole privilege check fails for any unexpected reason, the system falls back to assuming the connection is read-only, rather than risk assuming too much access.

### Setting up the baseline

A brand-new connection starts in a "baseline required" state. Before any schema changes can be tracked, the system takes a first full read of the database's actual structure and records it as the anchor everything else builds on. If that read comes back incomplete, inconsistent, or missing something expected, the connection is marked "degraded" with a specific reason rather than silently proceeding on bad information. There's also an "operator re-onboard" escape hatch for a connection that's gotten into a confused state: it fingerprints and records exactly what history existed *before* wiping it, requires a written reason of at least 8 characters, and wraps the whole destructive step in a single all-or-nothing unit so a failure partway through undoes the wipe rather than leaving things half-cleared.

### Keeping a database awake — three different mechanisms, not one

- A **manual ping** button a person can click, with a 15-second timeout.
- A **background sweep** that runs every 4 minutes across the entire platform, pinging every connection that has the paid "keep awake" feature turned on — notably, this sweep ignores each connection's own configured interval setting and just pings everything on the same fixed 4-minute beat.
- A much lighter **presence pulse**, fired automatically while someone simply has the tab open, with only a 3-second timeout — deliberately fast and fire-and-forget, so a slow or sleeping database never blocks the person from continuing to use the product.

### Encrypting the connection string, and rotating the key

A connection string contains a live database password — arguably the single most sensitive thing Calyphant stores. It's encrypted with a key that lives only in the application's own environment, never in the database itself, specifically so that a full database leak alone can't also hand over working credentials. Key rotation supports **multiple active keys at once**: new data is always encrypted with the current primary key, but decryption will accept any previously-trusted key too. That means old connections keep working uninterrupted while a background sweep gradually re-encrypts them under the new key — nothing breaks for connections not yet swept, because the old key stays valid until someone deliberately retires it.

### Trusting the certificate: layered, never silently downgraded

A database's identity certificate can be checked with varying strictness, and Calyphant is deliberate about never picking a weaker mode on someone's behalf. If a connection string doesn't say how strict to be, the system defaults to trying the strictest available mode automatically the first time it actually connects — but at the moment someone is *creating* the connection, it refuses to guess at all unless the strictness was explicitly acknowledged up front. A workspace can also set a hard policy requiring the strictest mode on every connection it holds; anything less is refused outright while that policy is active. If the strictest mode fails specifically because of a certificate problem, the response is a structured explanation offering exactly two fallback options — never a silent, automatic downgrade to a weaker mode. The trust material used to check a certificate is layered: the operating system's own built-in trusted list, any extra trusted certificates an operator has configured platform-wide, one built-in trusted certificate shipped specifically for one major cloud provider whose certificates don't already chain to a publicly trusted root, an optional trust file set at the whole-workspace level, and finally an optional trust file set on that one specific connection — each layer adds to the trusted set, never replaces it.

A connection can also be pinned to a specific, hand-uploaded trust certificate — capped at 32 kilobytes, which the system notes is already generous headroom over what even a long certificate chain typically needs. Uploading one doesn't just save it: the system immediately proves it actually works by running a full live connection test with the *candidate* certificate, before ever persisting it — if that test fails, nothing is saved and the previous trust material, if any, is left completely untouched. Removing a pinned certificate is blocked if doing so would leave a connection using the strictest mode with no pinned trust while a workspace policy requires one.

### Updating and deleting a connection

Updating lets a person change the display name, the default working schema, and the always-awake setting — but never the connection string itself; changing the actual database target requires either the dedicated one-click mode-switch described above or removing and re-adding the connection entirely. Deleting a connection goes beyond marking it inactive: the stored connection string is actively overwritten with a scrubbed placeholder in the same step, so the real credential is genuinely irrecoverable afterward, not just hidden behind a flag.

---

## Running Queries

### Ad-hoc SQL

Every query runs with a row cap and a time limit that scale by billing tier:

| Tier | Query timeout | Row cap on a stream | Row cap on a table export (CSV/JSON) | Concurrent imports | Rows per import job |
|---|---|---|---|---|---|
| Free (Explorer) | 60 seconds | 50,000 | 10,000 | 1 | 10,000 |
| Team | 300 seconds | 5,000,000 | 200,000 | 3 | 500,000 |
| Business | 600 seconds | 20,000,000 | 500,000 | 5 | 2,000,000 |
| Enterprise | 1,200 seconds | 100,000,000 | 500,000 | 10 | 10,000,000 |

An absolute ceiling of 300 seconds applies to a plain query no matter what the tier says (streamed queries get a separate, longer 600-second ceiling, reflecting that they're expected to run longer by nature). A flagged account (see the abuse tripwire below) gets slammed down to a 5-second timeout and a 100-row cap regardless of tier or any of the numbers above. On the highest tier, an individual person's timeout and row cap can also be manually overridden by an administrator, taking priority over the tier defaults.

A read-style query (anything starting with a recognized read keyword) is automatically wrapped to fetch one row *more* than the cap allows — not to actually return it, but purely as a cheap trick to detect whether the real result was truncated, without running a separate, potentially expensive counting query. Anything else — schema changes, maintenance commands — runs unwrapped, bounded only by the time limit.

When the time limit fires, Postgres itself is told to cancel the query server-side — not just disconnect the client. The distinction matters: merely dropping the connection doesn't actually stop the query running on the database; a real cancellation tears down the process and frees its locks and memory immediately, whereas an abandoned connection would leave the query silently consuming resources until Postgres eventually notices on its own.

Query history is written to a permanent log, but only *after* the result has already been sent back — a slow or failing history write can never delay or break the actual answer someone is waiting on.

### The repeat-timeout abuse tripwire

If an account's queries get cancelled by the timeout 20 times within a rolling one-hour window, the account is automatically and — as far as the system itself is concerned — **permanently** flagged, dropped to the 5-second/100-row survival mode described above. Nothing in the ordinary product flow lifts this flag again; it stays until someone with administrative access changes it directly. A timed-out streamed query is a slightly different case — it does not by itself add a strike toward this trip wire the way a plain query or an "explain" timeout does.

### Explaining a query, without ever really running it

A person can ask to see the database's own execution plan for a query — including the "analyze" variant, which genuinely executes the query to gather real timing numbers, not just the estimated plan. Because that variant has real side effects (it actually runs the statement), the whole thing happens inside one transaction that is deliberately forced to roll back afterward, specifically so nothing it did is ever kept — the timing information comes back, but the query's actual effects never persist. Before any of this runs, a guard strips out comments and checks for a second statement smuggled in behind them — specifically to stop something like an extra command hidden inside a comment block from slipping past a naive check for a stray semicolon. A separate "describe" mode goes even further in the other direction: it only *plans* the statement server-side, purely to learn the shape and type of each result column, and never fetches a single row — also wrapped in a transaction that's always rolled back, so even a statement with side effects (like pulling the next value from a sequence) is left with zero real effect.

### Saved queries and history

Anyone can save a named query for a connection, and every workspace member sees every saved query for that connection, regardless of who created it — but only the person who created one can delete it, and attempting to delete someone else's is reported identically to it not existing at all, rather than revealing that it belongs to someone else. Every query run — successful or not — is logged to a personal history, strictly private to the person who ran it; one person never sees another's query history for the same connection, even within the same workspace.

### Streaming large results

Rather than build the whole answer in memory and send it as one block, big results stream back in chunks over a live connection, inside a special database transaction mode that freezes a single consistent view of the data for the whole stream — so a large export doesn't see rows appearing or disappearing partway through as other people keep working. The very first thing sent down the wire is a large block of harmless padding, specifically to force any intermediary proxy to start forwarding data immediately instead of holding the response back until its own buffer fills up — without it, the first real byte of a fast-starting stream could sit invisibly stuck in the network for a noticeable, confusing delay. If ten seconds pass with no new data (a slow query, a big gap between chunks), a harmless keep-alive signal is sent so nothing along the way decides the connection is dead. If the person closes the tab mid-stream, the system notices and proactively tells the database to cancel that specific running query using its process identifier — a runaway query never keeps running unattended just because nobody's watching the result anymore.

### Cancelling a query mid-flight

Every streamed query's underlying database process identifier is registered up front, tied to whoever started it, for 30 minutes. Cancelling requires that identifier and is checked against that registration first: if it belongs to someone else, the cancel is refused outright with a clear "you can only cancel your own queries" message. If the registration itself can't be found — it expired, or the tracking system is briefly unreachable — the check deliberately fails open and lets the cancel proceed anyway, rather than letting an infrastructure hiccup trap a runaway query with no way to stop it. The actual cancellation opens a brand-new, separate connection to the target database (since the one running the slow query is, by definition, busy) and asks Postgres itself to interrupt that specific process — which stops the current statement but leaves the underlying connection itself alive, rather than forcing a full disconnect.

### Connection pooling

Calyphant keeps a small pool of already-open connections per target database (between 1 and 3), rather than opening a fresh one for every single query — but caps that pool tightly and automatically closes it down after **10 minutes** of true inactivity (checked continuously, and only actually torn down if nothing is currently borrowed from it). Every connection in the pool carries its own baseline safety net — a 15-second statement timeout and a 5-second lock-wait timeout — sitting underneath and separate from whatever tighter limit an individual query's own tier applies on top.

---

## Editing Table Data

### Browsing a table

Fetching a page of rows and counting the total number of matching rows both happen inside the same special "frozen snapshot" transaction, so the count and the actual rows on screen always agree with each other — without it, a page could claim "1,000 total rows" while showing a set that doesn't actually add up to that, if someone else is inserting or deleting matching rows in the exact same moment.

### Editing a row safely

This is one of the more mechanically careful parts of the product. Saving an edit runs through several layers:

1. The system tries to lock the specific row for writing. If another operation is *already* mid-write on that exact row right now, this attempt doesn't wait and doesn't fail hard — it simply reports the row as unavailable this instant, distinguishing that from "the row doesn't exist at all" with a quick follow-up check.
2. If the person supplied a snapshot of the values they last saw (this is optional — programmatic callers can skip it), every one of those remembered values is compared against what's actually in the database right now. Any mismatch is collected and the whole edit is rejected with a clear list of exactly which fields changed and what they changed to — the edit is never silently discarded, and it's never silently applied on top of newer data either. This comparison is deliberately smart about representation differences (a number sent as `"10.50"` should count as equal to a database value of `10.5`; a date sent as part of a full timestamp string should still match a plain date column) specifically to avoid *false* staleness complaints caused only by formatting, not by real changes.
3. Only if nothing conflicts does the actual update run.

### Editing many rows at once: the same preview-first pattern, batched

A bulk update — up to 500 rows in one request — follows the exact same "look before you leap" pattern as a single edit, but computed efficiently rather than one row at a time. The preview step fetches every requested row's current state and every requested row's editing-presence status in exactly two round trips total (one combined lookup for state, one combined lookup for presence) rather than looping through them individually, specifically to avoid hammering the fast store or the database with hundreds of tiny requests for a single preview. Every row is then classified purely in memory: not found, currently being edited by someone else, stale against what the caller last saw, or would genuinely update — with an exact before/after breakdown of which fields would change. Nothing is written during this phase. When the batch is actually confirmed, every row updates inside one single transaction — if even one row in the batch hits a lock conflict or a staleness conflict, the **entire batch rolls back**, including rows that would otherwise have succeeded cleanly.

### Deleting rows: always a preview first

Whether deleting one row or many at once, the first request never deletes anything — it returns exactly what *would* be affected (a count, and for bulk deletes, a small sample of up to 50 of the actual rows involved, even though the true count can be much larger) and asks for explicit confirmation. Only a second, confirmed request actually performs the delete. Bulk operations are capped — at most 500 rows per bulk update, 1,000 per bulk delete, in a single request. If a row is protected by a relationship to other data, the delete can optionally be told to proceed past that protection — but that setting only changes how Calyphant *reacts* if the database itself refuses the delete; it can't force a cascade the underlying table wasn't actually built to allow.

### Undo — and its real limits

Undo works by reading the "before" snapshot recorded the last time that exact row was updated, and writing those old values back as a brand-new update. Because of how it's built, this only works for updates: an insert's history entry and a delete's history entry are recorded under different labels that undo never even looks for, so there is structurally no path for undo to reach them — undoing an insert would really just be a delete (a different and riskier action than restoring old values), and a deleted row's auto-generated identifiers and any related records that may have shifted since can't be reliably reconstructed from a stored diff. Undo is also deliberately a *blind* overwrite — it skips the "has this changed since I last saw it" staleness check entirely, on the reasoning that undoing is inherently about overwriting the current state on purpose. It can still hit the ordinary row-lock conflict if the row happens to be mid-write elsewhere at that exact instant, but it will never refuse on the grounds that someone else already changed the row.

### Editing presence — a soft signal, not a real lock

When someone clicks into a row to edit it, a claim is set in the fast temporary store with a **30-second** expiry — automatically renewed while they keep working, and automatically expiring on its own if their browser crashes or they simply wander off, with no cleanup job required. This is explicitly *not* a real database lock — a real lock genuinely held for the whole time someone has a field open would mean a closed laptop jams that row for everyone else, indefinitely. Instead, this presence signal is a pure convenience layer: if the fast store itself is briefly unreachable, every check involving it simply reports "no conflict" rather than blocking anyone — the actual safety net is always the real database-level lock and staleness check described above, which keeps working exactly the same whether or not this presence layer is healthy.

### Importing data

The backend deliberately never parses uploaded files itself — reading a CSV or spreadsheet and turning it into structured rows is entirely the browser's job, specifically to avoid a server crash or a memory-exhaustion attack from a malicious or oversized file. Starting an import first checks whether the target table and every needed column already exist; if not, it can register the missing structure as a proper, governed schema change (going through the exact same preview/confirm machinery described in the next section) rather than silently inventing columns on the fly — and if that schema change isn't actually applied yet, the import can't proceed past that point at all. A workspace can only run as many imports at once, against one connection, as its tier allows (from 1 concurrent import on the free tier up to 10 on Enterprise); starting one more than that is refused immediately.

The backend only ever receives already-parsed rows, in chunks of at most **5,000** at a time, inserted together as a single all-or-nothing batch per chunk — a single bad value anywhere in a chunk fails that whole chunk, not just the offending row. A running row counter for the whole import job is checked against a tier-based ceiling (from 10,000 rows total on the free tier up to 10,000,000 on Enterprise) before each chunk is accepted — hitting it stops the import cleanly with a specific "plan limit reached" response, and whatever was already imported is deliberately kept as a legitimate partial success, not discarded or treated as a failure. Every incoming value is converted to the right underlying type before being written — numbers with thousands separators stripped, recognized true/false words turned into real booleans, binary data accepted in a couple of clearly-prefixed formats, and a fixed list of blank-ish inputs (an empty string, the literal words "null" or "NA," and a few spreadsheet-export variants of "not a number") all normalized to a true empty value regardless of which column type they're headed into.

---

## The Schema Editor

Introspecting a live database — actually connecting and reading its real structure straight from Postgres's own internal catalog — happens fresh on nearly every relevant call; nothing about the structure itself is cached, though the underlying database connection object is reused briefly to avoid re-establishing a fresh one every time.

### Previewing before doing

The visual editor is a pure text-generation layer: every structural action it can perform first produces the exact SQL that *would* run, and shows it, before anything actually executes. Certain column types — vector embeddings for similarity search (with common presets offered for well-known embedding models, from 384 up to 3,072 numbers per vector), geographic coordinates, key-value storage, hierarchical labels, and case-insensitive text — depend on an extension being installed; the editor checks this live, against the database, before ever generating that kind of SQL, so a well-formed request gets a clear "install this extension first" message instead of an opaque database error about an unrecognized type. The same live check applies to search-index methods: the everyday ones (a plain sorted index, a hash lookup, a couple of specialized geometric/search index types) need nothing extra, while the two fastest methods for searching by vector similarity each depend on that same vector extension being installed first.

A column's default value is checked before it's accepted, in a way built to never actually change anything: a short list of obviously safe, common defaults (empty, true/false, the current time, a freshly generated identifier, and so on) is accepted immediately with no database round trip at all; anything else is evaluated against the real database inside a transaction that's forced read-only and given a 2-second timeout, purely to catch a genuine syntax or type mismatch early with a clear message — and that transaction is always rolled back afterward regardless of the outcome, so the check itself can never actually change anything.

Whenever a structural change actually does execute — not just preview — it runs inside one transaction wrapped in three protections all at once: a 15-second overall time limit, a much tighter 2-second limit specifically on acquiring whatever lock the change needs (so a change blocked behind an unrelated long-running query on the same table fails fast with a clear explanation rather than hanging), and the change is made to run as the workspace's own scoped database role, never as whatever broader role Calyphant's own infrastructure connects with — so a structural change is always subject to exactly the same real permissions a person would have running it by hand.

### Confirming a dangerous change

Destructive operations — dropping a table, a column, a constraint — go through a two-call pattern, not a simple "are you sure" flag:

1. The first call returns the exact SQL that would run, plus a one-time token, and does **nothing** else. That token is stored server-side for exactly **10 minutes**, tied cryptographically to a fingerprint of the precise change being confirmed.
2. The second call must supply that same token back alongside explicit confirmation. The token is deleted from the server the instant it's looked up — even before checking whether it actually matches — making it genuinely single-use: a replay of the same token, even seconds later, finds nothing. The fingerprint of the change described in this second call is recomputed fresh and compared against what was stored; if the underlying SQL differs even slightly from what was originally shown, the confirmation is rejected.

This closes a real gap that a plain "confirmed: true" checkbox can't: nothing would otherwise verify that the SQL about to run is actually the exact SQL a person reviewed.

### The staleness guard

Every connection carries a running counter — its "schema epoch" — that increases every time a structural change is applied. A client that opened the editor can optionally attach the epoch it saw at that moment to any later change it submits; if the connection's current epoch has since moved even by one, the submission is refused with a clear "this changed since you opened it, refresh and try again" message rather than silently acting on a stale picture of the database. There's a second, finer-grained version of the same idea tracked per individual table/object, used to make the "did *this specific thing* change" question answerable more precisely than "did *anything* change."

### Diffing two schemas

Comparing two schemas — two different databases, or two points in one database's own history — always runs as a genuinely separate, sandboxed process rather than as logic inside the main application, and its output (return code 0 for "no differences," a specific other code for "here are the differences," anything else treated as a hard failure) is what drives everything downstream. Because this can be slow on a large schema, it's dispatched to the background job system rather than making someone's browser wait on an open connection; the caller waits up to 45 seconds (or 60 for the heavier "compare two points in migration history" variant) for the background result.

### Turning a live edit into a recorded migration automatically

When someone makes a change directly through the visual editor rather than by hand-writing a migration, the system still wants a proper, permanent record of exactly what changed. It does this by taking a full fingerprint snapshot of the schema *before* the click, then — after the change lands — re-reading the live schema and comparing the two fingerprints. If they differ, the specific differences are turned into real, executable "undo" and "redo" SQL and saved as a genuine migration record, the same as if someone had typed it by hand. Each snapshot is kept for **2 hours** and is single-use — capturing a fresh one for the same connection silently discards whatever snapshot came before it, so there's never more than one outstanding "before" picture per connection at a time.

---

## Extensions

The list a user sees blends two sources: what Postgres itself reports as actually installed or available on *this* specific database, layered against a shared, platform-wide reference catalog of roughly 90 well-known extensions — covering things like vector search, geographic data types, scheduled jobs, and low-level diagnostics — that Calyphant maintains centrally and reuses across every workspace. An extension recognized by neither source is still shown immediately, with a plain fallback name, rather than making anyone wait on a slow outside lookup.

For an extension the system doesn't already recognize well, a background job — throttled so the same extension is never looked up more than once every 5 minutes — reaches out to a couple of public extension registries, in a fixed order, to fetch a real description and category. If both outside sources fail, a bare placeholder entry is saved anyway, purely so the system stops re-attempting on every single subsequent request rather than hammering an unreachable source repeatedly. Entries from the platform's own hand-curated reference list can never be silently overwritten by this automatic background enrichment — only a deliberate, explicit override can touch them, and the hand-curated list is also never considered "stale" the way an automatically-fetched entry is.

Anything fetched automatically is treated as good for **30 days**; past that, it's due for a refresh. A nightly job walks every entry that's gone stale and refreshes them — deliberately throttled to at most 5 refreshes happening at once, each on its own independent connection, so a large backlog of stale entries doesn't hammer the outside registries all at once or block on a single shared connection; one entry's refresh failing is logged and skipped without stopping the rest of the batch.

---

## Migrations: The Most Elaborate Part of the Product

Migrations solve a genuinely hard problem: letting a team change a shared, often live production database's structure safely, when several people might be doing it at once. The system has grown a distinct mechanism for each specific way that can go wrong.

### Every state a migration can be in

Underneath the plain "pending / applied / failed" story a person sees, a migration's true status is derived from several signals checked in a strict order, most-final-first: it's `applied` if it genuinely ran; otherwise `failed` if it carries a recorded error; otherwise `blocked` if its dry-run syntax check failed; otherwise `blocked` again if it has an unresolved conflict; otherwise `applying` if someone currently holds the exclusive apply lease for it; and only if none of that applies is it simply `pending`. Layered on top of that, a migration can also be marked `superseded` (absorbed into another one by a squash, or replaced by an automatically-suggested rename) or `skipped` (marked done without ever actually running) — both of which take priority in how it's displayed even though the underlying "applied" flag might technically read `true` in the superseded case, since the record's SQL genuinely never ran.

### Creating a migration

Before it's saved, the proposed SQL is actually run against the real database inside a genuine transaction — and that transaction is then unconditionally rolled back, regardless of whether the SQL succeeded — a real dry run that catches syntax and permission problems without changing anything for real. Separately, the system classifies how reversible the change looks, purely by scanning the SQL text: anything containing a full table drop is judged unsafe to ever compensate for; anything touching column drops, bulk updates, deletes, or column-type changes is judged as needing a full data snapshot to safely undo; anything with no accompanying "undo" script at all is treated the same way. A migration can only be marked "cleanly reversible" if it comes with an explicit, honest justification for that claim — the system won't just take someone's word for it silently.

### Detecting conflicts between migrations

If two people create migrations around the same time that touch overlapping parts of the schema, the system flags it. This uses a real SQL parser — not text matching — to extract exactly which named objects each migration's statements actually touch, then checks for overlap between the pending set and whatever's newly proposed. A more advanced, deeper mode goes further: it actually tries to simulate the full sequence of pending changes and compare projected before/after states object by object, catching subtler conflicts a simple name-overlap check would miss.

Different kinds of overlap get ranked by severity — a plain shared-table touch is just informational; two migrations independently trying to add the exact same column, or one dropping a table another is still referencing, is a hard block that can't be waved through; most everything else lands in between and requires a human to actually look at it.

### Resolving a conflict

Several distinct strategies exist, and — this matters — picking one for anything genuinely risky (a destructive change, or a conflict severe enough to require review) requires the resolver to supply an explanatory comment; the system won't let someone silently wave it through with no trace of why.

- **Accept** just clears the conflict flag and lets both migrations proceed independently, unchanged.
- **Rebase** re-slots one migration to run immediately after another, shifting every other pending migration's position to make room — this only changes *order*, not lineage.
- **Skip** marks a migration as done without ever actually running its SQL — an explicit escape hatch for "someone already applied this change by hand outside the tool."
- **Squash** merges two migrations' SQL together into one combined statement (each piece clearly labeled with a comment showing where it came from), re-validates the combined result with the same dry-run mechanism, and marks the absorbed migration as superseded rather than deleting it — so the audit trail of what happened is preserved even though its SQL never runs on its own.
- **Convert to rename** exists because a very common false conflict is really just a rename in disguise: someone dropped a column and immediately added a differently-named one that's clearly meant to replace it. The system can detect this pattern automatically and offer to rewrite the change as a genuine, single `rename` statement instead — but it never does this silently; it's always offered as a suggestion requiring explicit confirmation, never auto-applied.

### Branches: working in parallel, and reconciling later

Every migration belongs to a named series — effectively a branch — and a connection always has one series marked as its current, active one. Teams can fork a second series to work on something in parallel without disturbing the active line, then later bring the two back together. Comparing two branches walks back to find their common starting point and checks for two kinds of overlap: the same named object touched on both sides (flagged for review, and an absolute hard block if either side's touch was destructive), and identical SQL text that was independently written and applied on both branches. Either branch being archived, merged away, or abandoned already is also an automatic hard block on any further comparison or merge involving it.

Merging offers two modes. "Move" simply re-parents every pending migration from the source branch onto the end of the target branch, preserving each one as its own record. "Squash" instead combines every pending migration from the source into a single new migration on the target — but only if none of the source's migrations have already been applied elsewhere (anything already applied is left alone as its own audit-only history rather than being folded in). A merge whose comparison came back needing review can only proceed once every migration involved already has recorded approval evidence — branch-level review is deliberately mapped onto the same per-migration approval mechanism described below, rather than being a wholly separate process. Both rebasing a branch onto a new base and merging are protected by a shared, whole-connection lock (good for 5 minutes) specifically so overlapping branch operations on the same connection can never interleave and corrupt each other's bookkeeping.

### Applying a migration

A strict, ordered gate runs before a single byte of SQL executes: the migration's immediate parent must already be applied, every migration ordered ahead of it in the same branch must already be applied too (no skipping ahead), its SQL must have passed the earlier validation, and any unresolved conflict must have been dealt with. Only after all of that does the system attempt to acquire an exclusive lease — described below — and only then does the actual SQL run.

The execution itself is wrapped in two tight limits, applied only for the duration of that one transaction: **2 seconds** to acquire whatever locks the change needs (so a migration blocked behind an unrelated long-running query on the same table fails fast with a clear message, rather than hanging the whole operation indefinitely), and **30 seconds** total for the SQL itself to finish. If either limit is hit, the whole transaction rolls back cleanly and the specific reason — lock contention or a timeout — is translated into a plain-language explanation rather than a raw database error.

A successful apply bumps that connection's schema-change counter (the same one the staleness guard above checks), broadcasts a live update to everyone currently looking at that workspace, and can trigger notifications. A failed apply is recorded with the specific error, and the migration stays unapplied, ready to be retried once whatever blocked it is fixed. There's also an "apply everything pending" action that walks the whole queue in order under a single shared lease rather than reacquiring one migration at a time — but it first checks that no single confirmation token or backup reference is being silently reused across more than one migration that individually needs its own; anything destructive or security-sensitive inside a batch has to bring its own governance inputs rather than piggyback on a neighbor's. If any migration partway through a batch fails, the run stops right there — everything applied earlier in the same batch stays applied, and nothing after the failure point runs.

### One apply at a time, per connection

Only one migration can be actively applying against a given connection at any moment, enforced by an exclusive lease held in the fast temporary store, good for **10 minutes**. This is deliberately a stricter, application-level lock layered on top of whatever locking Postgres itself does — the reasoning being that a shared, visible lease lets every part of the system (any server, any background worker) see who's holding it and since when, whereas relying purely on the database's own locks would leave a second attempt simply stuck, with no visibility into why. Acquiring this lease **fails closed**: if the fast store itself is unreachable, no migration can be applied at all, rather than risk two migrations running against the same database at once. Reading the lease's current status, on the other hand, **fails open** — a viewer just seeing a stale "who's applying this" indicator is a far smaller problem than blocking visibility entirely.

### Rewinding and rolling back

A single applied migration can be rolled back only if it was created with genuine "undo" SQL in the first place — there's no way to safely guess how to undo an arbitrary schema change after the fact (undoing "add a column" is easy; undoing "drop a column" requires knowing what was in it, which isn't retained). The very first migration in a connection's history — the baseline anchor everything else is built on — can never be rolled back through this mechanism at all, under any circumstance; that block has no override.

"Rewind" is a bigger, related operation used specifically when restoring an older backup: it walks backward through every migration applied *after* the point the backup corresponds to, in reverse order, running each one's undo SQL as one continuous, all-or-nothing sequence. If even one migration in that chain has no undo SQL, or was judged unsafe to compensate for at creation time, the whole rewind is refused outright — there is no way to force past this. If any step in the chain might have touched real data (not just structure), the operator is required to have already downloaded and explicitly acknowledged a fresh data snapshot before the rewind is allowed to proceed, because undo SQL alone can restore structure but can't guarantee lost data comes back. A successful rewind doesn't just undo changes in place — it forks a brand-new branch of history anchored at the target point, and quietly archives the old branch (including all the now-abandoned "future" migrations) rather than deleting anything.

### Exporting to a standard format

Any migration can be exported as a ready-to-drop-in file compatible with Alembic, a widely used external migration tool — for teams that want to keep using their own tooling alongside Calyphant. Each exported migration stands entirely on its own, with no link back to a previous exported revision — it's a one-off snapshot of that migration's SQL wrapped in the expected shape, not a full chained export of an entire history.

### Naming and fingerprinting a migration

Every migration is stamped with a version built from the exact moment it was created, down to the second — so two migrations created in the same literal second could in principle share a version string, though nothing else about them collides, since the actual ordering and uniqueness of migrations is enforced by a separate running position counter, not by the version string itself. Every migration's SQL is also given a cryptographic fingerprint the moment it's created; two migrations whose SQL is byte-for-byte identical will always produce the identical fingerprint, which is what lets several other mechanisms — detecting when a squash was already applied, spotting identical SQL independently written on two different branches, safely replaying an accidentally-duplicated request — recognize "this is genuinely the same change" without needing to compare full SQL text directly.

### The numbers behind migrations, at a glance

| What | Number |
|---|---|
| Lock-acquisition timeout during apply | 2 seconds |
| SQL execution timeout during apply | 30 seconds |
| Exclusive apply lease | 10 minutes |
| Apply lease renewal heartbeat (long background applies) | every 60 seconds |
| Restore lease (blocks any apply from starting) | 4 hours |
| Branch-operation lease (rebase/merge/squash/split) | 5 minutes |
| Dangerous-change confirmation token | 10 minutes, single-use |
| Automatic snapshot-before-editing (for auto-generated migrations) | 2 hours, single-use |
| Background schema-comparison job, simple case | up to 45 seconds |
| Background schema-comparison job, full history replay | up to 60 seconds |
| Position-counter collision retry | up to 5 attempts, growing pause each time |

---

## Migration Governance: Turning Permission Into a Real Review Process

Letting anyone with API access run arbitrary structural changes against a shared, often production database is a blast-radius problem, not just an authorization one — so whether a specific migration can run *right now* is treated as a separate question from whether the person is generally allowed to make changes at all.

### Risk levels and what they trigger

Every migration carries a risk level — from `safe` up through `security_sensitive` — assigned by whatever created it (the diff tool, the manual editor, an AI suggestion). Governance itself never re-derives this from the SQL; it treats the stamped level as authoritative input. That risk level then drives three independent things:

- **Whether it needs review at all**, and by how many reviewers — resolved from workspace policy, which can be set at several levels of specificity (a particular connection and environment together, just a connection, just an environment, or a workspace-wide default), with the most specific match winning.
- **Whether a fresh backup is required before it can run** — separately configurable per risk level, with an optional maximum age on that backup (from as little as a minute up to a full year).
- **Whether it's restricted to specific maintenance windows** — days of the week and a time-of-day range, evaluated in the window's own configured time zone.

### The review process

Once approval is required, a request is created, and reviewers submit decisions. A single rejection is terminal — there's no majority vote; one qualified "no" kills the request regardless of how many approvals already exist. Self-approval is blocked by default (a workspace can opt back into allowing it). Each reviewer can weigh in exactly once per request. Requests can carry an expiry; a scheduled sweep runs periodically to flip anything that's timed out, and a separate sweep sends a gentle reminder for anything about to expire within the next day, careful not to send the same reminder twice within a 12-hour window.

### Force-apply: the emergency escape hatch that never skips accountability

A force-apply bypasses the review/approval requirement specifically — that's the entire point of having it — but nothing else. It requires the acting person to hold a role on an explicit allowed list (owners and admins, by default), requires a non-blank written reason, and — for anything risky enough to need it — a valid confirmation token bound to a prior confirmation step. It still respects the backup-freshness requirement (force-apply cannot skip having a recent enough backup on hand) and, unless a workspace has separately and explicitly opted into letting force-apply ignore maintenance windows, it still respects those too. Every successful force-apply writes a permanent record capturing who did it, why, the exact state of any conflict and approval evidence at that moment, and which backup satisfied the requirement — a complete, unerasable trail of exactly how far the normal process had or hadn't gotten before it was overridden.

### How the rest of the product learns a migration happened

A migration succeeding, failing, or being rolled back doesn't just update its own record — it fires off two independent, parallel notices, deliberately kept separate so a failure in one can never silently swallow the other. The first is a live broadcast straight to everyone currently looking at that workspace, sent fire-and-forget with no retry — if delivery hiccups, it's logged as a harmless warning, not something that blocks the migration itself. The second is a durable, permanent in-app and (for a failure) email notification, written through its own separate database connection specifically so it can never be undone by, or interfere with, whatever transaction the migration operation itself is using. A handful of other events — the schema changed, one table's own tracked version moved, a policy needs re-syncing, a connection's known capabilities changed — are also broadcast the same way, each carrying a computed list of exactly which parts of the interface (which schema, which table, which policy, which extension) ought to refresh in response, so the browser can refresh precisely what changed rather than reloading everything.

### A tamper-evident record of every governance decision

Every governance event — a request created, an approval given, a rejection, a force-apply — is written not just as a plain log row but as a chain: each new entry's own fingerprint is computed to include the fingerprint of whatever entry came immediately before it for that same connection, so the whole history for a connection can, in principle, be checked end to end for any break or tampering, the same idea a tamper-evident paper trail uses. Before anything is stored, sensitive fields — raw SQL, email addresses, passwords, tokens, anything with "secret" in its name — are automatically blanked out first, so this permanent history can never leak credentials or query text even by accident.

Every governance mutation that needs to be safely retried — creating an approval request, submitting a review, recording a force-apply, updating policy — is protected by the same general-purpose safety mechanism: a caller-supplied idempotency marker paired with a fingerprint of exactly what was requested. Reusing the same marker with the exact same request replays the original result rather than doing the work twice; reusing the same marker with a *different* request is rejected outright, since that would mean silently repurposing a marker for something else entirely. A request still actively being processed under a given marker rejects a second concurrent attempt using it, rather than letting the two race.

Notifications tied to governance events — an approval requested, a request about to expire, a force-apply that just happened — go through their own durable holding queue before delivery, picked up in batches by a claim-and-lock mechanism that guarantees two dispatchers can never grab and double-send the same one, with a failed delivery retried on a growing delay and eventually abandoned after enough attempts. And none of this history accumulates forever: a maintenance pass periodically removes governance event log entries, exported migration bundles, and force-apply records once they're older than a workspace's configured retention window — every deletion explicitly skips any single record an operator has separately flagged to be held regardless of age, for as long as that hold stays in place.

### Catching changes made outside the tool entirely

Every part of the migrations system assumes its own recorded history is a complete, accurate account of how the database's structure got to where it is. That assumption breaks the moment someone changes something directly against the live database, outside Calyphant altogether. External drift detection exists specifically to catch this: before doing anything else, it checks whether its own read of the live database looks trustworthy at all — complete, consistent, timely, covering everything it's supposed to cover — and if that check fails on even one of several specific conditions, it stops immediately and refuses to proceed on data it doesn't trust, rather than guessing. If the read does look trustworthy and finds a genuine difference from what was expected, it tries to match the external change against what was locally intended; anything that looks genuinely ambiguous — two names that could each have become the other, or two independent alterations to the exact same thing from two different directions — is always treated as a hard conflict requiring a human decision, never silently merged.

Matching "this thing the live database shows me" against "this thing my local intent refers to" is tried through several methods, from most to least reliable: first, a stable internal identifier the database itself assigns to the object, which survives a rename entirely; failing that, a fingerprint built from characteristics of the object that don't change just because its name did (for a column: which table it's on, its data type, whether it allows empty values, its default, and so on); failing that, a caller-supplied history mapping if one exists; and only as an absolute last resort, the object's plain name — the least reliable method, explicitly flagged as lower-confidence than the others, since a plain name is exactly what a rename changes.

### Previewing the future without touching the real database

A separate, read-only mechanism can answer "what would the schema look like after these pending changes apply" by building a purely in-memory model of the schema and folding each pending change's intent onto it — without opening a single connection to the real database or running any actual SQL. This makes "preview this branch's effect" something that's actually fast and cheap enough to offer directly in the interface, refreshed automatically as things change, rather than something too slow and risky to run on demand. It's explicitly conservative: if it encounters a piece of hand-written SQL it can't confidently interpret, it doesn't guess — it flags the whole projection as untrustworthy for that stretch, rather than silently showing something that might be wrong.

Because recomputing this projection from scratch on every single request would be wasteful given how often a person might just be glancing at the same pending queue repeatedly, results are kept in a small, short-lived cache — good for exactly 30 seconds, holding at most 128 recent results at a time, oldest discarded first once that cap is reached. Anything that could actually change what the projection would compute — registering a new migration, applying one, rolling one back, deleting one, switching or merging branches, squashing, resolving a conflict — explicitly clears the relevant cached entries as part of that same action, rather than waiting for the 30-second window to lapse naturally.

---

## Backups

### Creating a backup

A handful of checks run before any backup work even begins: does the caller have at least editor-level access, is the workspace under its storage quota, is it under its total backup-count cap, is the whole workspace already running too many backup jobs at once, and — specific to this one connection — is a backup already in progress for it right now. The system also estimates the database's size up front and checks it against the physical ceiling the chosen storage location actually supports, so an oversized backup attempt fails immediately with a clear message rather than burning worker time and a customer's network usage before failing partway through.

Calyphant's own format is a compressed sequence of individually-readable entries — metadata, then the full structural definition, then the actual data, table by table. The moment the amount of data buffered for the current piece crosses **50 megabytes**, that piece is sealed off (its own integrity check computed and attached) and immediately uploaded, and a fresh piece begins — even mid-table if necessary. Every piece carries a full copy of the header and structure block, not just the first one, specifically so any single piece can be inspected or sanity-checked entirely on its own, without needing the rest of the backup. This is also what makes it possible to back up a very large database at all without the whole thing ever sitting in memory at once — each piece is uploaded to storage the moment it's ready, and only then discarded from memory.

A separate, simpler raw-SQL-dump format is also available; it has no internal structure at all and is instead streamed straight through to cloud object storage as a genuine multi-piece upload — the underlying dump tool's output is compressed on the fly and sliced into uniform pieces (5 megabytes by default, growing automatically for a very large database so the total piece count stays safely under the 10,000-piece ceiling most storage providers enforce), with only the very last piece of the whole backup ever allowed to be a different size. The whole operation is bounded by a generous 4-hour ceiling; if it's interrupted or fails at any point, the partially-uploaded object is explicitly cancelled and cleaned up on the storage side rather than left behind as an incomplete, orphaned upload. Database credentials used for this streaming are never passed as plain command-line arguments (which could otherwise leak into process-listing tools) — they're passed through a small set of dedicated, scrubbed environment variables instead.

### Bringing your own storage

A workspace isn't limited to Calyphant's own storage — it can point backups at its own bucket with any of six supported providers, each with its own real quirks that Calyphant actively works around rather than assuming a single one-size-fits-all behavior:

| Provider | What's different about it |
|---|---|
| A major cloud provider's own storage | Needs an explicit region; largest single object allowed: 5 TB |
| Cloudflare's storage | Needs an account identifier instead of a region; largest object: 5 TB |
| Backblaze | Needs a region; largest object: 10 TB |
| Wasabi | Needs a region; largest object: 5 TB |
| MinIO (self-run) | User supplies the exact address directly; the only providers where an unverified certificate is even allowed |
| Any other self-hosted, S3-compatible service | Same as MinIO — direct address, unverified certificates allowed |

Every time a workspace sets or relocates its storage, Calyphant doesn't just trust a static description of how that provider is supposed to behave — it actually exercises the real endpoint live: writes a small test object and reads it back to confirm the round trip works, attempts a deliberately uneven multi-piece upload to learn whether the provider tolerates non-uniform middle pieces (and, if it doesn't, that's exactly why every real backup upload always uses uniform-sized pieces rather than branching behavior per provider), and records whether the endpoint supports handing out a direct, time-limited download link at all — a self-signed or unverified certificate never does, since a browser will refuse it regardless of what the backend itself trusts, so downloads from that kind of storage are instead streamed through Calyphant's own servers rather than handed off directly.

Rotating just the access credentials for an existing storage location is treated as a distinct, lighter action from actually relocating to a different bucket — deliberately, since a backup made under an old bucket has to keep resolving to that exact old bucket forever, and conflating a routine credential rotation with a genuine move would make that impossible to get right. Once a backup is created, whichever storage location was active *at that exact moment* is permanently pinned to it, described next.

### Where a backup actually lives

A workspace can point its backups at its own separately-owned cloud storage instead of Calyphant's own — and whichever location was active at the moment a *specific* backup was created is permanently pinned to that backup's own record from then on. Every later operation on that backup — restoring it, downloading it, checking its health — always resolves back to that pinned location, completely independent of wherever the workspace's storage setting points today. This is deliberate: even after a workspace switches or disables its own storage entirely, older backups keep working exactly as before, because each one permanently remembers where it actually lives.

### Storage quota

The running total of how many bytes a workspace's backups take up is tracked as a simple counter in a fast temporary store — a deliberate tradeoff of a small amount of drift risk for a check that's cheap enough to run before every single backup without adding noticeable delay. A background job runs every 6 hours to recompute the real total from the actual records and correct the cached counter if they've drifted apart, logging the correction if the gap is bigger than one megabyte.

### Checking a backup's health without paying to fully verify it

A lightweight weekly check confirms that every piece of a backup is actually present in storage, is the correct size, and — for Calyphant's own format — carries a valid, unforged signature on its header (read from only the first 64 kilobytes, never the whole object). This proves the backup is present and authentic. It explicitly does **not** prove the backup will actually restore successfully — genuinely verifying that would mean downloading and re-reading the entire object every single week, forever, which the product deliberately declines to do given the ongoing network cost that would impose. The only thing that actually proves a backup restores is a full restore drill.

### Restore drills: the one thing that really proves a backup works

Today, a drill only works against the plain raw-SQL backup format — attempting one against Calyphant's own chunked format is refused outright with a clear explanation, rather than the interface quietly claiming a coverage it can't actually back up: rebuilding a whole structure from that format's schema block first would be genuinely separate, non-trivial work, and the product would rather decline than offer a false "this restores" signal.

A drill spins up a brand-new, single-purpose, completely isolated database container just for this test — with **zero network access at all**, so a malicious or corrupted dump has nothing to reach out to even if it tried, a fixed memory ceiling (512 MB) and a full CPU core, and a freshly generated random password used only for that one drill and never reused. The backup is streamed onto local disk in small pieces (never held whole in memory), loaded into the isolated container, and actually restored for real inside it — capped at a hard 10-minute limit — before the container is force-destroyed regardless of outcome, with both the container and every temporary file it touched guaranteed to be cleaned up no matter how the drill ends. Unlike the tolerant, keep-going restore path used for a genuine recovery, a drill is configured to stop at the very first failed statement — the goal here is a clean pass/fail signal, not partial success.

Drills are rate-limited on three independent axes at once: how often the *same specific backup* can be drilled again (from every 30 days on the cheaper tiers down to every 7 days on Enterprise), how many drills a *whole workspace* can run in one day (capped at 3, regardless of tier — with the counting itself built to survive two drills racing to start at the exact same moment, so the cap can't quietly be exceeded by a timing coincidence), and a hard rule that a workspace can only ever have **one** drill actually running at a time, with a one-hour safety-valve release built in purely in case the worker running a drill crashes outright and never gets the chance to release the lock itself.

### The simpler raw-SQL restore path

For the plain raw-SQL-dump format, there's no conflict scan and no strategy choice at all — the dump is simply replayed statement by statement against the target, deliberately configured to keep going past an individual failed statement rather than stopping at the first one, collecting whatever errors occur along the way and reporting them afterward rather than aborting the whole restore over one bad line.

### Restoring: never a silent overwrite

Restoring Calyphant's own format is always a two-step, look-before-you-leap process. The first step touches nothing — it scans every row in the backup against what's already live and reports exactly which primary keys would collide, table by table. Only after seeing that report does a person choose how to handle the overlap: skip every conflicting row, overwrite every conflicting row, or decide row by row. Conflicting rows are genuinely overwritten with a real update statement, not silently merged or blindly inserted — and any column present in the backup that no longer exists in the live table isn't discarded, it's archived into a dedicated recovery table first, so data that no longer has anywhere to land is never simply thrown away.

Before any of that even runs, the system separately checks whether the live database's structure has actually drifted from what the sealed backup expects at all — if it has, the restore is refused outright with a full breakdown of every difference (a new table here, a changed column type there, each one rated by how safe or lossy reversing it would be), and the row-level conflict scan never even starts until that structural gap is resolved. A column present in the backup that the live table no longer has is never silently discarded during this reconciliation — it's written into a dedicated recovery table first, keyed to the exact row it came from, so the data still exists somewhere even though it no longer has a live column to land in.

For anything beyond the simplest case, a restore is tracked as its own durable, multi-step process with an explicit, enforced sequence of states — proposed, preflighted, an optional pre-restore snapshot staged and then confirmed downloaded, applying, applied, and finally committed — with two side paths, "needs a decision" (for anything the automatic reconciliation genuinely can't resolve on its own) and "aborted." Any attempted jump that isn't on the allowed path between two states is rejected outright, and every single transition — including a failed one — is written as its own permanent record, so the complete history of exactly what a restore went through is never lost even if the restore itself ultimately fails or gets abandoned. A workspace can only have so many of these in flight at once, capped by tier (1 on the free tier up to 10 on Enterprise), counting anything not yet in a final state. If a pre-restore safety snapshot is staged but never actually downloaded and confirmed within 24 hours, it's automatically cleaned up and the whole restore attempt is force-marked as expired, releasing whatever lock it was holding on the connection so a fresh attempt isn't left permanently blocked by an abandoned one.

### Scheduled backups

Paid tiers can schedule automatic backups on a recurring pattern, with a minimum allowed frequency that tightens by tier — no more than once a day on the free tier (moot, since scheduling itself is unavailable there), down to as often as every 15 minutes on Enterprise. A dispatcher checks every minute for schedules that are due, and — specifically to prevent two overlapping dispatcher runs from firing the same schedule twice — advances each schedule's next-run time *before* actually kicking off the backup, not after. Scheduled backups send a completion or failure email; manual ones deliberately don't, on the reasoning that someone who just clicked "back up now" is still watching the screen and doesn't need to be told twice.

### Cleanup and the zombie watchdog

Old backups are automatically cleaned out daily according to each workspace's tier-based retention window (14 days on the free tier up to a full year on Enterprise) — but this cleanup only ever touches backups sitting in Calyphant's own storage, never a workspace's separately-owned bucket. A watchdog runs every hour looking for any backup or restore job that's been stuck "in progress" for more than 24 hours — treated as an unambiguous sign the worker running it crashed outright, since nothing legitimate takes that long — and forcibly marks those as failed, releasing any locks they were holding so the connection they were stuck against becomes usable again.

---

## Monitoring

Monitoring connects to a target database and reads its own internal performance statistics — table and index sizes, slow queries, lock activity, replication lag, and more — across fifteen distinct measurements, each wrapped independently so one that fails (usually from a permissions gap) never breaks the rest: overall size and connection counts, per-table sizes, per-index usage (including flagging indexes that have never once been used), the slowest recent queries, currently-held locks, connection-state breakdown, cache hit rates, an estimate of wasted/unreclaimed space per table, replication delay per replica, how close the database is to its internal transaction-ID ceiling, vacuum/cleanup health, long-running open transactions, how often each table is scanned wholesale versus through an index, checkpoint behavior, and temporary-disk-file usage. Every one of these is capped by a 10-second timeout on its own, and the whole combined pass across all fifteen is separately capped at 30 seconds overall — if that overall cap is hit partway through, whatever measurements already finished are kept and returned as a partial result rather than the whole pass being thrown away.

### Degrading gracefully instead of failing

If the connected role lacks permission for some particular statistic, that one signal is simply reported as unavailable, with a plain explanation of which specific database role would unlock it — the response never becomes an error page over a missing permission. This cascades all the way up: a whole category of health (say, replication) that has no available data at all is explicitly reported with an "unknown" status rather than being silently scored as perfectly healthy just because nothing bad could be measured.

### Turning the numbers into a score

A fixed set of thresholds decides what counts as a warning or a critical condition for each measurement:

| Signal | Warning at | Critical at |
|---|---|---|
| Cache hit rate (data / index) | below 99% | below 95% |
| Connections in use | above 70% | above 85% |
| Dead, unreclaimed row space | above 5% | above 20% |
| Transaction ID usage (a hard ceiling Postgres itself imposes) | above 50% | above 75% |
| Longest open transaction | 5 minutes | 15 minutes |
| Full-table scans vs. index scans | above 50% | above 80% |
| Replication delay | 10 seconds | 60 seconds |
| Unplanned (forced) checkpoints | above 50% | above 80% |
| Temporary disk usage rate | above 10 MB/s | above 100 MB/s |

An overall score is computed purely from whatever measurements were actually collectible; a workspace whose database role lacks full monitoring access simply gets a score built from a smaller — but still meaningful — set of signals, never penalized for data it genuinely couldn't gather. If a database's size has grown more than 40% since the last check, that's surfaced as its own critical finding on top of the threshold table above (a 20–40% jump is a milder warning), together with a ready-to-run query listing the largest tables, since sudden growth is usually either a real usage spike or a sign that old data isn't being cleaned up.

### AI-assisted index suggestions

For paid tiers, the same performance data can be handed to an outside AI model, which comes back with specific, explained index suggestions — capped at 8 per request — one click away from becoming an actual migration, and gated behind a noticeably tighter rate limit (3 requests a minute) than any other monitoring feature, reflecting that this is the one path that actually costs real money per call. A completely separate, non-AI, purely rules-based engine independently evaluates the same fixed thresholds to produce its deterministic health score regardless of whether the AI path is ever used — the two are complementary, not the same mechanism, and one never depends on the other.

---

## The AI Assistant

The assistant is powered by an outside AI model and is explicitly, structurally boxed in: it can suggest, explain, and draft, but it never touches the target database directly. Even when someone accepts an AI-suggested schema change, it's registered through the exact same governed migration pipeline a hand-written change goes through — the same conflict detection, the same risk classification, the same syntax validation — with the response explicitly marked as advisory only.

### Beyond plain SQL generation: a family of focused AI tasks

Alongside turning a question into SQL, the assistant offers several narrower, purpose-built tasks: explaining what a piece of SQL does in plain, non-technical language; suggesting concrete index and rewrite improvements for a slow query (checked afterward with a simple pattern match for anything that looks like it would delete or restructure data, which — if found — is surfaced only as a warning, since nothing here can actually execute anyway); explaining a table; general schema guidance; interpreting a set of results; and helping diagnose an error message. Whatever context is handed to the assistant for any of these — sample rows, a query, an error — is filtered through two layers first: an allow-list of exactly which kinds of context are even permitted through at all, and a denylist that masks anything that looks like a password, token, secret, national ID number, email address, or phone number, wherever it appears, including inside sample data rows, before it's ever sent onward. The whole assembled context is also capped at 50,000 bytes; anything larger is refused outright rather than silently truncated.

### Reusing the schema instead of resending it

Rather than re-sending the database's full structure with every single question, the schema is uploaded once to the AI provider's own caching system and simply referenced by every later question — a straightforward way to keep each individual request smaller, faster, and cheaper, since the structure itself doesn't change on every question. If that reference hasn't been set up yet for a given connection, natural-language questions about it are refused outright rather than silently working from stale or missing context.

### A daily quota, enforced without race conditions

Each person gets a daily allowance that scales by tier — from 20 requests a day on the free tier up to 10,000 on Enterprise — checked and spent in one single atomic step, so many simultaneous requests can never collectively slip past the limit by racing each other; every request either cleanly succeeds against the current count or cleanly fails, with no in-between window where two requests both saw "still under budget" and both proceeded. Using the more advanced reasoning mode costs three times as much of that daily allowance per request as a standard one.

### Streaming a response as it's generated

Uses the same padding-flush trick described earlier under query streaming — a burst of harmless padding sent first, purely to force intermediary layers to start forwarding data immediately rather than holding the real first words back until some internal buffer fills.

### Conversation memory

Multi-turn chat sessions live only in the fast temporary store, never in the permanent record — deliberately, since a conversation is bounded and expected to fade rather than accumulate forever. A session automatically expires if nobody uses it for a while, but stays alive indefinitely while it's being actively used, since every message resets its expiry clock. If a transcript grows too long, the oldest exchanges are trimmed away in matched pairs (a person's message together with the model's reply), specifically so the running conversation never ends up lopsided.

---

## Notifications

When something meaningful happens — a backup finishes, a migration fails, a teammate joins — the right people are told, both inside the product and, for the events that matter most, by email. Every distinct kind of event is defined once, in one shared reference table of 37 event kinds, specifying exactly which channels it uses — an inbox entry, an email, a brief live pop-up — how urgent it is, and whose voice the email should sound like (an operational, matter-of-fact voice for most things; a personal, founder-signed voice specifically for signup, plan changes, and platform announcements). This is what makes the rules for "does this event spam people" live in exactly one place, never reimplemented slightly differently per feature. A few representative rows from that table:

| Event | Inbox | Email | Live pop-up | Urgency |
|---|---|---|---|---|
| A new, unrecognized sign-in | ✓ | ✓ | – | High |
| A teammate accepts an invite | ✓ | – | – | Medium |
| A connection test fails | ✓ | – | ✓ | High |
| A migration succeeds | ✓ | – | – | Medium |
| A migration fails | ✓ | ✓ | – | High |
| A backup completes | ✓ | – | – | Low |
| A backup fails | ✓ | ✓ | – | High |
| A payment fails | ✓ | ✓ | ✓ | High |
| A subscription is upgraded | ✓ | ✓ | ✓ | High |

Even when the matrix says a channel should fire, a person's own individual notification preferences are checked on top — someone can opt out of in-app or email delivery per event category, but can never opt *into* a channel the shared reference table doesn't enable for that kind of event in the first place.

### Never losing a notification, and never sending the same one twice by accident

Rather than sending immediately as a side effect of whatever triggered it, every notification (other than the in-app inbox entry itself, which is written straight away) is first written durably to a holding table before any actual delivery is attempted — so a temporary outage in the email system, or the server restarting mid-send, can never silently lose it; it just gets picked up and retried later according to its own independent schedule. Each waiting entry moves through a small set of states: waiting to be sent, currently being worked on, sent, failed (will be retried), permanently given up on, or — one more specific state — "parked," used specifically when a duplicate-send guard recognizes this exact send has already been attempted very recently and deliberately holds it back for about an hour rather than repeatedly colliding with that same guard. A failed delivery is retried with a growing pause — roughly a minute, then two — and given up on permanently after three failed tries, at which point it moves to that terminal "given up" state and is never picked up again.

Picking up a batch of waiting notifications to actually deliver uses a locking scheme specifically built so two delivery workers can never grab and double-send the same one: each claimed entry is marked with a lock that expires after a set window even if the worker holding it crashes mid-send, so an abandoned entry becomes available again automatically rather than being stuck forever. The very identity of each notification record is computed deterministically from what it's actually about, which means an accidental duplicate dispatch for the exact same underlying event is a true no-op at the storage level, not just something caught later.

### Not spamming people

A notification that keeps firing for the same underlying event — a connection that keeps failing the same way, say — is suppressed after the first one within a rolling five-minute window, identified by a fingerprint of its actual content rather than just its category. The one deliberate exception: anything marked high priority (security and billing events) is never suppressed this way, on the reasoning that the cost of someone missing one of those is worse than the annoyance of an extra message. Separate hourly limits cap how many emails and in-app notifications any one person can receive, and a per-workspace limit caps how many events can fan out to everyone in a minute — specifically so one badly-behaved alert can't flood every member of a workspace, and one especially active workspace can't degrade delivery for everyone else sharing the same infrastructure. High-priority events are exempt from the per-person limits too, for the same reason they're exempt from suppression.

### Retention isn't forever

Notifications and permanent activity logs don't accumulate indefinitely. Once a month, older records are compressed and archived to long-term storage — with built-in MD5 verification that the archive actually matches what was intended — and only *after* that archive is confirmed successful are the corresponding live records actually deleted; if the archive step fails for any reason, nothing is deleted that run, and the same window is safely retried automatically the following month. How long something stays live before this applies scales by tier — 30 days on the free tier up to a full year on the higher tiers.

---

## Billing

Payment processing runs through an outside provider, kept behind an internal boundary so provider-specific quirks — currency handling, how its webhook signatures work — don't leak into the core billing logic, leaving room to add a second provider later without rewriting how billing itself works.

### What each tier actually includes

| Limit | Free (Explorer) | Team | Business | Enterprise |
|---|---|---|---|---|
| Price | $0 | $39/mo | $149/mo | contact sales (from $499/mo) |
| Connections | 2 | 30 | 100 | 200 |
| Workspace members | 2 | 15 | 50 | 200 |
| Bring your own S3 backup storage | ✓ | ✓ | ✓ | ✓ |
| Managed backups kept | 10 | 300 | 1,500 | 2,000 |
| Managed backup storage | 1 GB | 50 GB | 500 GB | 5 TB |
| Backup retention | 14 days | 90 days | 180 days | 365 days |
| Can schedule backups | – | ✓ | ✓ | ✓ |
| AI requests / day | 20 | 500 | 1,500 | 10,000 |
| Live database monitoring (15 views) | – | ✓ | ✓ | ✓ |
| Health report, monitoring history, AI recommendations | – | – | ✓ | ✓ |

The backup count and storage caps apply only to Calyphant-managed storage. Backups written to a workspace's own S3 bucket never count toward them, and BYO-S3 is available on every tier.

Only the Team and Business plans are actually purchasable through checkout — Enterprise is deliberately priced at zero in the internal catalog specifically so any attempt to buy it is automatically redirected to "contact sales" instead.

### Pricing by currency

Prices are stored in minor units (cents or kobo). NGN prices are the USD price multiplied by a fixed rate of 1,200 NGN per USD, so the two currencies never drift apart.

| Product | USD | NGN |
|---|---|---|
| Team subscription | $39.00/mo | ₦46,800/mo |
| Business subscription | $149.00/mo | ₦178,800/mo |
| Enterprise subscription | from $499.00/mo, contact sales (catalog price is 0) | from ₦598,800/mo, contact sales |
| Extra workspace slot (one-time) | $8.00 | ₦9,600 |
| AI refill, 1,000 credits (one-time) | $1.00 | ₦1,200 |
| AI refill, 5,000 credits (one-time) | $4.00 | ₦4,800 |
| AI refill, 10,000 credits (one-time) | $7.00 | ₦8,400 |

### Prices are decided entirely on the server

When someone starts an upgrade, the price is looked up from a fixed internal table using only the plan and currency the client asked for as lookup keys — never as an amount. A client can ask "what does the Business plan cost"; it cannot say "charge me one dollar for it." The Enterprise plan is deliberately priced at zero in the internal catalog specifically so any attempt to check out for it is automatically redirected to "contact sales" rather than accidentally being purchasable.

### The payment webhook: never trusting the message, always trusting the verified source

The outside payment provider notifies Calyphant that a charge succeeded through a webhook message, authenticated with a signature computed from a shared secret. If that signature doesn't match, the message is rejected before its contents are even read — without signature verification, anyone who discovered the webhook address could fabricate a "payment succeeded" event and grant themselves an upgrade for nothing. Crucially, even a correctly-signed webhook's own claimed amount and status are never trusted directly: the transaction identifier inside it is used to make a fresh, independent, authenticated call *back* to the payment provider, and it's the response to *that* call — not the original webhook body — that fulfillment actually acts on. The charged amount from that verified response is then compared against exactly what was quoted to the customer at checkout time; any mismatch blocks fulfillment outright, closing off tampering at either end.

Delivery is built to be safely repeatable through a genuine two-phase design: the very first thing that happens is an attempt to atomically "claim" the event, which only succeeds if it hasn't already been claimed by an earlier delivery of the same logical event — a fresh event claims cleanly, a duplicate of one that's still sitting unclaimed gets bumped into "being processed" and its attempt count incremented, and a duplicate of one that's already fully handled is simply a no-op that returns the already-known outcome. The row is then re-read under a genuine lock, which is what makes two truly concurrent deliveries of the same event serialize against each other cleanly — the second one waits for the first to finish, then sees it's already done and does nothing further.

### AI credits: which bucket gets spent first

A workspace's available AI usage can come from more than one source at once — its plan's monthly allotment, a one-time purchased top-up, or credits rolled over from a prior period — and debiting always drains them in a fixed order: the monthly plan allotment first, then any purchased top-up, and rollover credits last of all, with the earliest-expiring balance within any tier spent before a later-expiring one. This keeps credits someone actually paid extra for protected as long as possible, and spends whatever's closest to expiring anyway before it would otherwise be wasted. Purchased top-up credits are valid for 90 days from purchase, with a rollover cutoff at day 76 — giving a two-week buffer before they'd otherwise lapse.

### A known, deliberately-documented gap: currency isn't locked to a subscription

Which currency a subscription is billed in is recorded at the moment of successful payment — but if an active subscription already exists and a *new* successful payment for it comes in under a *different* currency, the stored currency is simply overwritten with whatever was just used, with no check that it matches the original. In practice, this field reflects whichever currency was most recently actually charged, rather than a currency locked in permanently at signup.

### Entitlements: what a workspace actually has, independent of live billing state

Beyond the plan tier itself, a durable, timestamped snapshot records exactly which features and limits applied to a workspace at a specific point in time, resolved independently of whatever the current billing status happens to be right now — so a workspace sitting in a payment-recovery grace period still gets whatever its last-written snapshot says, and a tier's included features changing in the future never silently rewrites what a workspace already paid for at the time. A much smaller, separate mechanism layers a per-person override on top — used for beta access or a one-off manual grant — checked first, before falling back to whatever the plan would normally provide; that per-person override can force a feature both on for someone whose plan lacks it, and off for someone whose plan includes it.

### The regular background billing jobs

| Job | How often | What it does |
|---|---|---|
| Fulfill scheduled plan changes | every 15 minutes | Flips a subscription from its old plan to a newly scheduled one once its current billing period has ended |
| Clean up generated invoice documents | daily, 03:15 | Removes generated invoice PDFs older than 14 days from storage |
| Send the monthly invoice summary | 1st of the month, 06:00 | Emails every account a rollup of the invoices from the month just finished |

### Two confirmed, currently-open gaps worth knowing about plainly

Because this document is meant to describe what actually happens, not just what was intended: as things currently stand, there is a fully built dunning process (moving a subscription from active, through a payment-recovery grace period, to suspended) that has no code path anywhere actually calling it — nothing currently triggers it. And the periodic sweep that fulfills scheduled plan changes only ever looks at subscriptions that have a change pending; nothing re-checks a subscription that's staying on the same plan against its billing period ever ending. The practical consequence, traced end to end through the code: a single successful checkout currently grants access indefinitely, not for a fixed 30-day period the way the underlying data model implies. This is flagged here deliberately rather than glossed over, since the whole point of this document is to describe the system as it actually behaves.

---

## Real-Time Collaboration and the Machinery Running Underneath Everything

Everything described above eventually rests on a smaller set of shared, cross-cutting mechanisms — how a change made by one person reaches everyone else's screen live, how slow work gets pushed to the background instead of making a browser wait, and how the whole thing keeps behaving predictably when a piece of it breaks.

### How one person's change reaches everyone else's screen, live

Calyphant runs as several separate server processes at once, possibly on different machines — so a change handled by one process has to somehow reach a browser whose live connection happens to be attached to a *different* process. The mechanism: any part of the backend that wants to announce a change calls one shared function, which does nothing but drop the event into an in-memory buffer specific to that one server process — genuinely nothing touches the network at this point. A background task on every process wakes up on a fixed **250-millisecond** timer, drains whatever accumulated in its own buffer, and does two things with each event: delivers it directly, instantly, to every live connection already attached to *this* process, and separately publishes the same event onto a shared broadcast channel — one channel per workspace — that every other process is listening to for any workspace it's currently serving. That's how an event that originated on one server ends up pushed to a browser connected to a completely different one.

A server only subscribes to a given workspace's channel the moment the *first* live connection for that workspace opens on it, and unsubscribes the moment the *last* one for that workspace closes — keeping each process's subscription list proportional only to the workspaces it's actually serving right now, never the whole platform. If the shared broadcast channel itself becomes unreachable, a listener retries with a growing pause between attempts — starting at 2 seconds, doubling each time, capped at 30 — and resets back to the short pause the moment it reconnects successfully.

### Why identical events collapse into one

The 250-millisecond buffering window does more than smooth out delivery — it deliberately **deduplicates**. Every event is keyed by exactly what it's about (which workspace, what kind of event, which specific object); writing a second event with the same key inside the same 250ms window simply overwrites the pending one rather than queuing a second copy, so only the very last version survives to actually go out. A burst of 500 rapid changes to the same object inside one second collapses down to roughly four delivered updates for that second, not 500 — deliberately trading a small amount of freshness (up to a quarter of a second of lag) for a dramatic cut in how much real-time traffic is proportional to what a person could actually process anyway. Delivery itself is honest about being best-effort in both directions: if pushing to one specific browser fails, that one update is simply dropped for that person rather than retried, on the reasoning that a stale screen is recoverable with a normal refresh; and if the cross-process broadcast itself fails to publish, the event is logged loudly but not queued for a later retry, specifically because retrying without any expiry could let a growing backlog build up indefinitely if the broadcast channel stayed down for a while.

### The kill switch, once more, mechanically

The targeted disconnects described earlier under workspace deletion, member removal, and share-link revocation are not a separate system bolted onto real-time delivery — they're an interception step built directly into the same delivery pipeline every ordinary live update passes through. Before an event is actually pushed out, the system checks whether it's one of three specific kinds: a whole workspace being deleted (every live connection tagged to that workspace is closed immediately, no filtering, the entire room torn down at once), a specific person being removed or leaving (only connections tagged as belonging to that exact person are closed — described internally as a "sniper" action, since everyone else keeps their connection untouched), or a specific share link being revoked (only connections that authenticated through that exact link are closed). Every one of these closes with a distinct signal telling the browser not to attempt reconnecting, since retrying would just loop against a credential that's now genuinely dead. These security-relevant broadcasts are also given a noticeably tighter delivery deadline — 2 seconds — than an ordinary update; if a broadcast can't complete that fast, it's abandoned with a logged warning rather than being allowed to hold up the action (a delete, a removal, a revocation) that triggered it.

### Protecting the server from a flood of messages coming *in*

Separately from outbound broadcasting, each live connection is protected from being flooded by its own client: a per-person budget allows a burst of up to 50 messages instantly, then refills at roughly 5 messages per second sustained — shared across every tab or window the same person has open at once, not per individual connection. Exceeding it closes the connection with a clear rate-limit signal, and the client is expected to wait at least 5 seconds before trying to reconnect. Any single inbound message larger than 64 kilobytes is rejected outright before the rate check even runs. A live connection that's simply gone quiet, with no messages in either direction for 30 seconds, gets a harmless keep-alive ping from the server rather than being dropped. Two hard ceilings also bound how many connections one workspace, and one server process, can hold open at once (200 per workspace per process, 5,000 per process overall) — a new connection that would exceed either is accepted just long enough to be told the platform is at capacity, then closed.

### Slow work runs in the background, on separate queues

Anything too slow for a person's browser to wait on — a large backup, a full restore, a heavy schema comparison, a restore drill inside its own isolated container — is handed off to a background job system rather than run inline. Different kinds of work are routed to entirely separate queues, each of which can be served by its own pool of worker capacity: a queue just for keep-alive pings, one for backups and restores, one for migration applies, one for anything that spins up an isolated container, one for the large family of routine cleanup and reconciliation jobs, one for notification delivery, one for billing housekeeping, and a catch-all default. The reasoning is mechanical, not aesthetic: mixing a four-hour backup job into the same queue as a keep-alive ping that needs to fire every few minutes would mean a burst of backups could starve the pings that stop free-tier databases from falling asleep, and a flood of heavy container-based diff jobs would otherwise be able to starve everything else sharing the same worker capacity.

Roughly twenty distinct jobs run on a fixed schedule across the whole platform — a representative sample:

| Job | Cadence | Purpose |
|---|---|---|
| Keep-alive sweep | every 4 minutes | Pings every connection with 24/7 keep-alive turned on |
| Scheduled-backup dispatcher | every minute | Fires any due backup schedule |
| Expire unaccepted invites | daily, 02:00 | Deletes workspace invites past their 7-day expiry |
| Clean up old backups | daily, 03:00 | Removes Calyphant-managed backups past a workspace's tier retention window |
| Purge expired pre-restore snapshots | every 5 minutes | Deletes staged safety snapshots whose 24-hour window has passed |
| Archive notifications & activity logs | 1st of month, 03:30 | Compresses and archives old records, then prunes only what's confirmed archived |
| Reconcile storage-quota counters | every 6 hours | Recomputes the cached storage-byte counter from the real total |
| Weekly backup health checks | Sundays, 05:00 | Runs the lightweight presence-and-signature check on backups not checked in the last week |
| The stuck-job watchdog | every hour | Force-fails any backup/restore stuck "in progress" for more than 24 hours |
| Clean up leftover scratch database schemas | every 5 minutes | Drops temporary comparison schemas older than 15 minutes |
| Dispatch monitoring snapshots | every 15 minutes | Captures a historical health snapshot for every eligible connection on Business+ |

A job is only removed from its queue *after* it finishes successfully — so if the worker process handling it crashes mid-task, the same task is picked back up rather than silently lost, but explicitly routed back through the normal retry/failure machinery rather than treated as a brand-new attempt with a reset retry count, specifically to stop a broken task from effectively getting unlimited attempts across repeated crashes. Every worker process also only pulls one task at a time off its queue, rather than grabbing a batch up front, so one worker can never end up hoarding several long jobs while others sit idle.

### The watchdog: unsticking a job nobody's watching anymore

A background sweep runs once every hour, checking for any backup or restore job still marked "in progress" after more than 24 hours — treated, in the system's own words, as "a mathematical impossibility" for anything actually still running, and therefore unambiguous proof the worker handling it crashed outright and never got the chance to update the record. Every such job is force-marked failed with a clear operator-facing message, and any lock it was holding on that connection is released — which is what actually re-enables the "back up" or "restore" buttons in the interface, since those are simply disabled whenever an active job is detected; nothing more elaborate than the corrected status needs to happen for things to unstick themselves.

### What happens when something goes wrong, from the outside

Every error response the product returns, no matter where it comes from, has exactly the same shape: a plain-language message, a short machine-readable code, optional structured detail, and a correlation identifier unique to that one request — the same identifier is attached to the server's own internal logs, so a person describing "I got an error" can have that exact request found and inspected, without needing to know anything technical themselves. Genuine, expected outcomes — something wasn't found, a conflict, a permission problem — are handled quietly and never flagged internally as a system failure. Anything truly unexpected is always logged with its full technical detail on the server side and reported to an error-tracking service, but the person only ever sees a generic, non-revealing "something went wrong, our team has been notified" — the real internal error text is never echoed back to whoever triggered it, so a bug can never accidentally leak internal detail through its own error message.

### The gate every request passes through, in order

Every incoming request passes through a fixed sequence of checks before it ever reaches the actual feature code: a same-origin policy check (evaluated outermost, deliberately, so that even an error thrown by every layer *inside* it still carries the right cross-origin headers, rather than showing up to a browser as an opaque, undebuggable failure); a body-size guard that rejects anything over 1 megabyte before it's even fully read off the wire (with one specific, larger allowance carved out for profile-picture uploads); the general rate limiter; a step that tags the request with a unique correlation identifier (reusing one the caller supplied, if any, or minting a fresh one); a simple response-time measurement; and finally a layer that stamps a fixed set of protective browser instructions onto every response — refusing to let the API's responses be interpreted as a webpage, denying camera/microphone/location access outright, and, in production, insisting on encrypted connections for an entire year going forward.

### Rate limiting, and how it stays fair even to someone who's logged in

Requests are rate-limited by identity when possible — a signed-in person is limited per-account, not merely per-network-address — and by network address otherwise. One detail matters more than it looks: the account-based key is only used for a token that's genuinely still valid; an expired token deliberately falls back to being limited by network address instead, specifically so a leaked-but-expired credential can't be used to burn through *someone else's* personal rate-limit budget on sensitive actions like login attempts or password resets as a way of locking them out. In production, if the shared counter store that backs rate limiting is unreachable at startup, the application refuses to start at all rather than silently limiting each server process independently with no shared view — a background check pings that store every 60 seconds for the life of the process specifically to catch and loudly report the moment it goes unhealthy, since a silent, ongoing failure there would otherwise degrade every rate limit on the platform with nobody ever finding out.

### Encryption keys, and how a rotation never breaks anything mid-flight

The same encryption approach used for a database connection string is available generally, and follows the identical rotation principle everywhere it's used: only one key is ever used to encrypt anything new, but every previously-trusted key remains valid for decrypting older material until someone deliberately retires it — so a key can be rotated by adding a new one, waiting for everything old to naturally cycle through, and only then removing the retired key, with nothing ever breaking in between. Every configured key is actually validated at the moment the application starts up, not the first time it's used — deliberately, so a malformed key fails loudly and immediately at boot rather than causing a confusing crash deep inside some unrelated request much later. In production, the fast temporary store itself is required to use an encrypted connection — even though the values placed in it (schema snapshots, connection details) are already separately encrypted before they ever get there, plenty of *other* things that pass through the same store along the way — rate-limit counters, password-reset tokens, feature-flag overrides — are not, so the transport itself has to be secured regardless.

---

## What Ties All of This Together

A handful of habits repeat across every domain above, and once they're visible, most of the product's behavior stops feeling like a pile of separate features and starts feeling like one coherent design.

**Show the consequence before doing the thing.** The exact SQL behind a schema change, a preview of what a bulk delete would remove, a full report of what a backup restore would overwrite — Calyphant consistently prefers to show the effect and let a person decide, rather than act first and let them find out afterward.

**Catch collisions instead of hiding them.** Two edits to the same row, two migrations touching the same table, a database that drifted outside the tool's own view of it — the instinct throughout is to stop, explain exactly what collided, and hand the decision to a human, never to silently pick a winner and never to just lock everything and make everyone wait.

**Risk earns extra scrutiny, on top of ordinary permission.** Having the right role to do something and it being safe to do *right now* are treated as genuinely separate questions — a risky structural change can require a second reviewer, a fresh backup already on hand, or a specific time window, layered on top of the basic "are you even allowed" check.

**The fast escape hatch never skips the paper trail.** Force-overriding the normal safety checks is always available to the people who genuinely need it in an emergency — but it always demands a stated reason, and it's always permanently recorded, down to the exact state of every other check at the moment it was overridden. Speed and accountability are never treated as opposing goals here.

**Fail loud, not quiet.** When a permission gap means some monitoring signal can't be read, the system says so plainly rather than pretending. When a live database can't be introspected reliably enough to trust, drift detection refuses to proceed on a guess. A stuck job gets force-unstuck by an hourly watchdog rather than left silently wedged forever.

**Nothing important just disappears.** Structural changes, administrative actions, conflict resolutions, force-applies — all of it lands in a permanent, append-only trail, so "what actually happened, and exactly when" is always something that can be looked up later, not something anyone has to trust from memory.

That's the mental model worth carrying away: not a list of features, but one coherent room built around a connected database, where every wall of it — the data itself, its structure, its backups, its health, its history, the people allowed near it — is kept honest by the same small set of habits, applied over and over, at every layer, down to the exact numbers.
