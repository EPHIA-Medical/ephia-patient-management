# Moving the database to Germany (Frankfurt, eu-central-1)

Status: **prepared, not done.** Until the last step is finished the data is in Ireland
(eu-west-1), and the AVV, the Datenschutzerklärung and any answer to customers must say so.

Supabase cannot change the region of a project. The data has to move to a new project.
Based on Supabase's guide "Backup and Restore using the CLI" (read December 2026); check it
again before you start. Nothing here has been run yet, so do a rehearsal first.

## What has to survive

| What | Why |
|---|---|
| `auth.users` with the same ids and password hashes | The ids link every row, and the escrow blobs are bound to them (RSA-OAEP label). The password also unwraps the data key. |
| `profiles` complete (`encrypted_mek`, salts, `escrow_*`, `mek_check*`) | Without the wrapped key a practice cannot read its own data. |
| `patients`, `behandlungen`, `documents`, `treatment_photos`, `vouchers`, `activity_log` | Copied as ciphertext, never decrypted. |
| Acceptances (`avv_*`, `agb_*`, `hv_waivers`) | Proof with original timestamps. The data restore runs with triggers off, so the timestamps stay. |

Sessions do not survive: everyone signs in again with the same password.

## Who can do this

Someone with owner access to the Supabase organisation, Railway and this repository. Keep
connection strings and keys out of chats, tickets and the repository. The dump files hold
password hashes and wrapped keys: store them on an encrypted disk, delete them afterwards.

## 1. Rehearsal (no effect on users)

1. Create a new project in the same organisation, region **Central EU (Frankfurt)**,
   same Postgres major version, same plan (daily backups).
2. Enable the extensions that are enabled in the old project (at least `pgcrypto` and `pg_cron`).
   The daily cleanup job is a row in `cron.job`: run migration 0009 again after the restore and
   check `select jobname, schedule from cron.job;`.
3. Dump the old project. `OLD_DB_URL` and `NEW_DB_URL` come from Connect → Session pooler.

   ```bash
   supabase db dump --db-url "$OLD_DB_URL" -f roles.sql --role-only
   supabase db dump --db-url "$OLD_DB_URL" -f schema.sql
   supabase db dump --db-url "$OLD_DB_URL" -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
   ```

   (The guide writes `--remote=`, older CLI versions `--db-url`. Check `supabase db dump --help`.)
4. Restore into the new project:

   ```bash
   psql --single-transaction --variable ON_ERROR_STOP=1 \
     --file roles.sql --file schema.sql \
     --command 'SET session_replication_role = replica' \
     --file data.sql --dbname "$NEW_DB_URL"
   ```
5. Triggers and policies on the `auth` and `storage` schemas are **not** in the dump. List
   them in the old project and recreate them (likely the trigger that creates a profile at signup):

   ```sql
   select tgrelid::regclass, tgname, pg_get_triggerdef(oid) from pg_trigger
    where not tgisinternal and tgrelid::regclass::text ~ '^(auth|storage)\.';
   select * from pg_policies where schemaname in ('auth', 'storage');
   ```
6. Compare both projects: row counts of every table above and of `auth.users`, plus

   ```sql
   select md5(string_agg(id::text || encrypted_password, ',' order by id)) from auth.users;
   select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r';
   select tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2;
   ```
7. Run the frontend locally with the new URL and anon key and sign in with a **test account**:
   old patient opens, document opens, photo opens, new document saves, export works.
8. Write down how long steps 3 to 6 took. That is the length of the maintenance window.

## 2. Before the day

- Tell the practices in Textform (AVV 11.3): what moves, when the app is down, sign in again.
- New AVV version: 7.1 "Region Frankfurt", Anhang 2 "Deutschland (AWS eu-central-1)",
  Anhang 3 Ziffer 5 "Rechenzentrum in Deutschland". Needs a new `AVV_VERSION`, a migration with
  the new SHA-256 in `avv_versions`, and every account accepts again at the next login.
  Let the lawyer check Anhang 2 in the same round, see "Open points".
- New project, Authentication: Site URL, redirect URLs, OTP expiration, password rules,
  rate limits as in the old project. "Send Email" hook → `https://api.pms.ephia.de/api/auth/email-hook`
  with its own new secret.
- Pull request with the new values in `src/lib/supabase/client.js`. The CSP of the opening page
  follows from there (`vite.config.js`). Do not merge yet.

## 3. The day

1. Empty the new project (or create it again) after the rehearsal.
2. Dump roles and schema, **then** stop writes in the old project, then dump the data. In this
   order, because otherwise the revoked rights end up in the dump. Open browser tabs keep
   talking to the old project, so this step is what prevents lost entries:

   ```sql
   revoke insert, update, delete on all tables in schema public from anon, authenticated;
   ```

   Also stop the Railway service (it writes with the service role) and disable signups.
3. Restore, recreate the triggers from 1.5, compare as in 1.6.
4. Files of protected links (bucket `document-shares`): copy them with the storage script from the
   Supabase guide. Links that were not copied would open and then fail to load.
5. Railway: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_EMAIL_HOOK_SECRET`. Keep
   `SHARE_KEY_SECRET` unchanged, otherwise existing links cannot be opened. Start the service,
   check `/api/health`.
6. Merge the pull request, wait for the deployment, repeat the test from 1.7 on invoicing.ephia.de,
   including "Passwort vergessen?" and one protected link.
7. Release the new AVV version.

**Way back:** until the first practice has saved something in the new project, revert the pull
request and the Railway variables and restore the rights in the old project:

```sql
grant insert, update, delete on all tables in schema public to authenticated;
```

This is broader than the original grants on some tables (e.g. `document_shares`,
`treatment_photos`). Take the exact grants from `schema.sql` instead if you need the way back.

## 4. Afterwards

- Keep the old project read-only for 14 days, then delete it. Only then is no copy left in Ireland.
- Replace the old project reference in `api/README.md`, `api/.env.example`, `docs/auth-emails.md`,
  `docs/escrow-recovery-plan.md` and `.strix/accepted-risks.md`.
- Delete the dump files.

## Open points

- "Daten in Deutschland" describes where the database is stored. Supabase, Inc. stays the
  processor, and protected links and mails pass through Railway and Resend. Check their regions
  before using the sentence in marketing.
- AVV 1.1 names Railway and Resend (Anhang 2, Ziffer 7.3). Resend stores mail content in the
  USA whatever sending region is chosen, so "Daten in Deutschland" will never cover the mails.
