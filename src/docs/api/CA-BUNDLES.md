# TLS Trust Store — Where User-Database CAs Come From

**Audience**: operators deploying Calyphant, security engineers reviewing our
TLS posture. Not a frontend contract doc.

This file exists because "point `EXTRA_CA_BUNDLE_PATH` at a PEM" begs the
question: which PEM, and where does it come from? The answer is per-provider.
Read the table, run the fetcher, set the env, done.

---

## The one-minute version

```bash
# Since Stage 2, shipped provider bundles auto-attach — you do NOT need to
# put shared/ca_bundles/aws_rds_global.pem on EXTRA_CA_BUNDLE_PATH any more.
# Use the env var only for CAs Calyphant can't ship: internal roots,
# per-instance Cloud SQL bundles, per-service Aiven bundles, self-signed
# dev CAs.
export EXTRA_CA_BUNDLE_PATH="/etc/ssl/internal-root.pem"
# or, combining several:
export EXTRA_CA_BUNDLE_PATH="/etc/ssl/internal-root.pem:/etc/ssl/cloud-sql-instance.pem"

# Restart — verify-full connections trust the union of:
#   (system store) + (EXTRA_CA_BUNDLE_PATH bundles) + (shipped provider
#   bundle when the host's provider matches).
```

Colon-separated (Unix PATH-style). Each path must exist and be a file — boot
refuses to start otherwise (a mis-typed path silently falling back to the
system store would look identical to "verify-full works" and mask the
misconfig).

Bundles under `shared/ca_bundles/` are shipped in the repo; the loader
resolves them by provider automatically for the corresponding hostnames.
Refresh them with `python3 scripts/fetch_provider_ca_bundles.py` before an
upstream rotation window closes.

---

## Per-provider matrix

| Provider | Needs a bundle? | How to get it |
| --- | --- | --- |
| **Neon** | No | Chains to public roots already in every modern system store. |
| **Supabase** | No | Same — public roots. |
| **Render** | No | Public roots. |
| **Railway** | No | Public roots. |
| **Aiven** | Per-service | Per Aiven service; download from the Aiven web console (Service → Overview → CA certificate). Not shippable — different services get different CAs. Point `EXTRA_CA_BUNDLE_PATH` at the per-service PEM, or use Aiven's global CA if your account has it. |
| **AWS RDS** | **Yes — shipped, auto-attached** | `shared/ca_bundles/aws_rds_global.pem`. Loaded automatically for every `*.rds.amazonaws.com` host on `verify-ca`/`verify-full` — no `EXTRA_CA_BUNDLE_PATH` entry needed. Refresh with `python3 scripts/fetch_provider_ca_bundles.py aws_rds`. Source: [`https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`](https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem). Covers all regions, current + legacy roots (rds-ca-2019, rds-ca-rsa2048-g1, rds-ca-rsa4096-g1, …). |
| **Google Cloud SQL** | Per-instance | Per-instance server CA. Download from the Cloud SQL instance page (Connections → Security → Server CA certificate → DOWNLOAD CERTIFICATE), save as `.pem`, append its path to `EXTRA_CA_BUNDLE_PATH`. Not shippable — every instance issues its own CA. |
| **Azure Database for PostgreSQL** | Usually no | Chains to DigiCert Global Root G2, which is in every modern system store. If your image is older, fetch DigiCert G2 from `https://www.digicert.com/kb/digicert-root-certificates.htm` and add it. |
| **Self-hosted / on-prem** | Yes, yours | You run the CA. Save its root cert as PEM, add its path to `EXTRA_CA_BUNDLE_PATH`. |
| **Self-signed dev/staging** | Yes, yours | Save the DB's own cert as PEM (`openssl x509 -in server.crt -out server.pem -outform PEM`), add its path. `verify-full` will only match if the cert's SAN matches the DSN's hostname; use `verify-ca` if you're binding to `localhost` and can't add a matching SAN. |

---

## What the fetcher does (and doesn't)

`scripts/fetch_provider_ca_bundles.py`:

- Downloads each provider's canonical public bundle URL.
- Refuses to overwrite the shipped file if the fetched cert count is below a
  per-provider floor. A provider outage returning a truncated PEM cannot
  silently degrade what we ship.
- Writes to `shared/ca_bundles/<provider>.pem`.
- Prints one line per bundle: `OK` or `FAIL` with the reason.

It does NOT:

- Auth to any provider (Aiven, Cloud SQL). Those need operator credentials
  and per-instance data — outside this script's scope. Follow the matrix.
- Update the running app. Refresh the file, then either restart the app or
  wait for the next deploy — the bundle is read at boot.
- Rotate scheduling. Run it manually before an announced provider rotation,
  or wire it into a CI job.

---

## When system store is enough

If every DB you connect to is on Neon / Supabase / Render / Railway / Azure
(and your OS is modern), you don't need `EXTRA_CA_BUNDLE_PATH` at all. The
system store carries the public roots those providers chain to. `verify-full`
just works.

The moment you add an RDS DB, an on-prem DB, an Aiven service, or a
Cloud SQL instance, you need to feed us the right CA.

---

## Rotation cadence

Providers announce CA rotations 6-24 months out. When a rotation lands:

1. Read the provider's rotation announcement.
2. Run `python3 scripts/fetch_provider_ca_bundles.py <provider>`.
3. Commit the refreshed bundle. The bump is a diff of ~30-100 lines and
   should get a code review comment naming the rotation event so future
   readers understand why the file changed.
4. Deploy. Existing connections keep working (both old and new roots are in
   the bundle during the overlap window).

For providers we don't ship (Aiven, Cloud SQL), the operator refreshes their
own PEM on rotation and updates `EXTRA_CA_BUNDLE_PATH` if the filename
changes.

---

## Where this fits in the roadmap

Stage 1 — operator-level. One env var, colon-separated paths, applies
platform-wide. Boot-validated. Shipped.

Stage 2 — per-provider auto-attach. Providers listed in
`_PROVIDER_CA_BUNDLES` (currently just AWS RDS) get their shipped bundle
loaded automatically when the URL's host matches, no env var required.
Shipped.

Stage 3 — per-connection uploaded CA. `POST /connections/{id}/ca-bundle`
attaches a per-connection PEM; `require_ca_bundle_pinned` on the
workspace refuses `verify-full` connects that fall back to the OS
store. Shipped.

Stage 4 (this) — workspace-level CA bundle.
`POST /workspaces/{id}/ca-bundle` attaches a workspace-wide PEM that
layers between the shipped provider bundle and the per-connection
bundle. Final load order:
system → `EXTRA_CA_BUNDLE_PATH` → shipped provider bundle → workspace
bundle → per-connection bundle. Every layer is additive; each just
adds trust anchors it never replaces. Shipped.
