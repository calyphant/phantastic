# USP candidates per domain

Drawn from `src/docs/api/*.md`. Each line is a benefit, not a feature: what having it means for the person, with no mechanism or jargon. Duplicates are merged and each lives in the section where it matters most. The next step is picking 3 to 6 per domain (4 or more for migrations and monitoring).

A tag in brackets marks a claim that only holds on some plans, so a page doesn't promise it to everyone.

Domains are in the order you gave: schema, tables, migrations, monitoring, AI, query, backup, connection. Security comes last: it is not a domain but runs through all of them.

## 1. Schema

- **S1. See it, then decide.** Every change, whether typed or made by clicking, shows exactly what will run and becomes a tracked step you can review, apply later and undo. Nothing touches your database until you say so.
- **S2. Risk, named plainly.** Each change tells you whether it is harmless, might fail on a full table, removes data, or changes who can see what.
- **S3. Nothing destructive by accident.** Anything that removes data or weakens security shows its reach, then needs a second, deliberate yes for that exact change.
- **S4. The whole team on one picture.** Teammates' changes appear in your view as they happen, and if the structure moved since you opened it, you hear before your change lands.
- **S5. Tomorrow's schema, today.** See how the database will look once everything queued is applied, next to how it looks now.
- **S6. Spot the difference anywhere.** Compare two databases, a database and a script, or a database and any backup, with the risky differences called out.
- **S7. Access rules without the syntax.** Decide who can see which rows from a form, and reopen the rule later in the same form.

## 2. Tables

- **T1. Your live data, as easy as a spreadsheet.** Browse and edit rows directly, without exporting, editing and importing back.
- **T2. Two people, one row, no lost work.** You see who is editing a row, and if it changed under you, you see which values differ instead of overwriting them.
- **T3. Take it back.** A recent row edit can be put back the way it was.
- **T4. Bulk edits land whole or not at all.** Preview every row's change, then the batch either fully applies or nothing changes.
- **T5. A "no" you can act on.** When the database refuses, you get the reason in plain words, pointed at the column, and a way forward instead of an error code.
- **T6. Import even when the table isn't ready.** Bring in a file, and if the table or some columns are missing you're offered them as a change to review first.
- **T7. One consistent moment.** The rows and the totals you see always come from the same point in time, even while data is changing.
- **T8. Take your data with you.** Export as CSV or JSON, with sensitive columns still masked.

## 3. Migrations

- **M1. A history you can walk back.** Every change is a step you can roll back or rewind to an earlier point, after seeing what going back would remove.
- **M2. Collisions caught early.** Two changes that touch the same thing are flagged before either reaches the database, with ways to settle it.
- **M3. Branches for your schema.** Try an idea on its own branch, compare it, then merge or rebase, the way you do with code.
- **M4. A second pair of eyes when it counts.** Require sign-off on risky changes, split big ones into pieces people can review, and nobody approves their own.
- **M5. Change in quiet hours.** Keep risky changes to the maintenance windows you choose, while safe ones can go any time.
- **M6. One change at a time.** When someone is applying, everyone sees it and waits. Two changes, or a change and a restore, never run on the same database at once.
- **M7. Environments that stay in step.** Move a tested set of changes from staging to production after checking it hasn't drifted, and bring hand-made changes into the history instead of losing track.
- **M8. A blocked button tells you what's next.** "Apply the earlier step first", "ask for approval", "take a backup", rather than a dead end.

## 4. Monitoring

- **Mo1. One score, broken down.** A single health reading for your database, split by area, so you know where to look first. [Business]
- **Mo2. Problems arrive with a fix.** Findings come with an action built from what was measured, which you preview, confirm and then see the before and after. [Business]
- **Mo3. See trouble coming.** A month of history shows slow drift, and runway warnings tell you how long before the database runs out of room it needs. [history: Business]
- **Mo4. Indexes from your real workload.** Suggestions built from your slowest queries, applied as tracked changes you can reverse. [Business]
- **Mo5. Find the waste.** Unused indexes, swollen tables and tables read the slow way, surfaced and ranked, so you remove things with evidence.
- **Mo6. See who's waiting on whom.** Blocked work and long-running transactions, out in the open.
- **Mo7. Every number explained.** Each reading says what healthy looks like and what to do. If one check can't run, the rest still report and you're told why.

## 5. AI

- **A1. Ask in plain words.** Describe what you want and get SQL written for your actual tables.
- **A2. Understand anything on screen.** What a query does, what a table is for, what a result is telling you, and how to fix an error.
- **A3. Faster queries, honestly flagged.** Suggestions to speed a query up, with a clear warning when one would change data.
- **A4. The AI never acts alone.** What it suggests becomes a change you review and apply, labelled as AI-made in your history.
- **A5. A conversation that remembers.** A chat per database keeps its context, so you don't re-explain your schema every turn.
- **A6. Untangle clashing changes.** It explains why two changes collide and spots when a "drop and add" was really a rename.
- **A7. Know what you have left.** Your remaining allowance is always visible, and requests turned away up front don't count against it.

## 6. Query

- **Q1. Big results, safely.** Large results stream in as they're read and huge ones are capped, so a careless query can't freeze your browser or your database. Bigger plans allow more.
- **Q2. Stop means stop.** Cancel or close the tab and the query actually ends on the database. Only you can stop yours.
- **Q3. See how it will run, harmlessly.** Inspect a query's plan with real timings, and nothing it does is kept.
- **Q4. Charts that understand your columns.** Turn a result into a chart that knows which columns are numbers, dates or categories.
- **Q5. Private history, shared favourites.** Your past queries are yours alone; saved queries are there for the whole team.

## 7. Backup

- **B1. Private by choice.** Keep backups in your own storage account, under your own bill, and they come back to you straight from there. Each backup remembers where it lives, so moving storage never strands one.
- **B2. Backups proven to restore.** Every backup is checked weekly, and you can run a real restore into a throwaway database before the day you need it.
- **B3. Restore only what you need, the way you need it.** Pick the tables, see the differences first, and if the structure moved on since the backup, you're shown how to bring the two together.
- **B4. An undo point before anything risky.** A snapshot comes first before a restore, and you hold a copy. Risky migrations can require a fresh backup too.
- **B5. Set it and forget it.** Scheduled backups from simple presets like "daily at 2 AM". [Team and above]
- **B6. Stop or resume at any step.** Cancel a restore whenever you like, or pick it up again after closing the tab.
- **B7. Tamper-evident files.** A backup brought back in is checked to be yours and unaltered.

## 8. Connection

- **C1. Tested before saved.** Nothing is stored until the connection works, and on connect you learn what the database lets you do. Read-only stays read-only everywhere.
- **C2. Fluent in your host.** Recognises where your database lives and handles its quirks. A database that sleeps when idle is given time to wake, can be kept awake, and every connection shows whether it is up, asleep or unreachable. [keep-alive on paid plans]
- **C3. Encryption as strong as you require.** Upgrade to a verified encrypted connection in one click, bring your own certificate authority, and let owners require both on every connection in the workspace.
- **C4. History from the first minute.** The moment you connect, the current structure becomes the starting point of its change history.

## 9. Security (across the product)

- **Sec1. Support can't see your data, and only gets in when you say.** Access needs a one-time code from an owner or admin, is time-boxed and revocable at any moment, and even then shows counts and states, never names, queries, data or credentials.
- **Sec2. Roles that mean something.** Owners, admins, editors and viewers each get what their role allows. A role change takes effect at once, on every open tab.
- **Sec3. Share without handing over the keys.** Share links are read-only, can expire, can be limited to a number of uses, and can be revoked.
- **Sec4. Your database password, sealed.** Connection details are stored encrypted, never shown again, scrubbed when you remove a connection, and can't be pointed at private network addresses.
- **Sec5. Your account, defended.** Sign-in tokens never reach page scripts, a stolen sign-in that is reused ends the session everywhere, you can sign out of every device at once, and recovery checks it's really you.
- **Sec6. Sensitive stays sensitive.** Mark a column sensitive and it is masked on screen, in exports, in downloads and before anything reaches the AI. Sorting and filtering can't reveal it.
- **Sec7. An audit trail you can trust.** Who did what and when, with before and after, including every time someone pushed past a safeguard, in a history you can prove wasn't edited.
- **Sec8. Exposure at a glance.** One view shows which tables are open to whom and which ones deserve a closer look.
- **Sec9. Every workspace is sealed off.** Access to one workspace never opens another.

## Picked

The selling points each domain page tells, in page order. Plan tags follow the API docs: monitoring starts at Team and its health score, history and fixes at Business (monitoring.md, "Tier Gating"), so every monitoring point carries a badge; scheduled backups (B5) start at Team.

| Domain     | Picks                   |
| ---------- | ----------------------- |
| Schema     | S1, S2, S3, S4, S6      |
| Tables     | T1, T2, T4, T5, T6      |
| Migrations | M1, M2, M3, M4, M6      |
| Monitoring | Mo1, Mo2, Mo3, Mo5, Mo7 |
| AI         | A1, A2, A4, A5          |
| Query      | Q1, Q2, Q3, Q5          |
| Backup     | B1, B2, B3, B4, B5      |
| Connection | C1, C2, C3, C4          |

Left out, and why:

- S5 and S7 are strong but narrower than the five above; S7 also leans on knowing what row-level access is.
- T3 is covered by T2 and M1; T7 is a guarantee people only miss once it breaks; T8 sits better with Security (Sec6).
- M5, M7 and M8 suit teams already deep in the product; they make good second-screen material.
- Mo4 is folded into Mo2 (a suggestion with a fix); Mo6 is a specialist view.
- A3, A6 and A7 are true but small next to the four kept.
- Q4 is a nice touch rather than a reason to choose.
- B6 and B7 are reassurance rather than reasons; B1 leads, as agreed.
- Sec3, Sec5, Sec8 and Sec9 are true but read as table stakes next to the five kept.
