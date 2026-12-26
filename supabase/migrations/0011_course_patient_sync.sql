-- Course patients from admin.ephia.de ("EPHIA-Kurse verbinden").
--
-- A Dozent:in treats the Proband:innen of their own course days and documents
-- them here. Once they connect this account to their profile in
-- admin.ephia.de, every booking on one of their course days arrives as a
-- patient, and a cancelled booking takes its patient away again.
--
-- The server cannot write patients: they are encrypted with the MEK, which
-- only the Dozent:in's browser holds. So admin.ephia.de drops each booking
-- into an inbox, encrypted to a key pair that belongs to this account:
--
--   public key   profiles.course_sync_public_key (RSA-OAEP 3072, SPKI)
--   private key  profiles.course_sync_private_key, encrypted with the MEK
--
-- The browser decrypts an inbox entry, stores the patient under the MEK like
-- any other patient and clears the entry's ciphertext. A revoked entry makes
-- the browser delete the patient it created, unless that patient has been
-- worked on. EPHIA can put entries in but cannot read the patient file.
--
-- Linking: the app writes the SHA-256 of a one-time code into the profile;
-- the Dozent:in types the code into admin.ephia.de, which redeems it through
-- the API (POST /api/course-sync/link, shared secret) and gets user id and
-- public key back.
--
-- Idempotent: safe to run twice.

alter table public.profiles
  add column if not exists course_sync_public_key text,
  add column if not exists course_sync_private_key text,
  add column if not exists course_sync_private_key_iv text,
  add column if not exists course_sync_code_hash text,
  add column if not exists course_sync_code_expires_at timestamptz,
  add column if not exists course_sync_linked_at timestamptz;

comment on column public.profiles.course_sync_public_key is 'RSA-OAEP public key (SPKI, base64) that admin.ephia.de encrypts course patients to';
comment on column public.profiles.course_sync_private_key is 'Its private key (PKCS8), AES-GCM encrypted with the MEK';
comment on column public.profiles.course_sync_code_hash is 'SHA-256 (base64url) of the one-time link code; cleared when redeemed';
comment on column public.profiles.course_sync_linked_at is 'Set by the API when admin.ephia.de redeemed the code; null = not connected';

create index if not exists profiles_course_sync_code_idx
  on public.profiles (course_sync_code_hash) where course_sync_code_hash is not null;

create table if not exists public.course_patient_inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ref text not null,                       -- booking reference from admin.ephia.de, opaque here
  tag text not null,                       -- changes whenever the entry's content changes
  wrapped_key text,                        -- RSA-OAEP(public key, AES key), label = user id
  iv text,
  ciphertext text,                         -- AES-256-GCM(JSON), AAD = "<user id>|<ref>"; null once imported
  course_day date not null,                -- admin.ephia.de manages the entry up to and including this day
  revoked_at timestamptz,                  -- booking cancelled, moved away or reassigned
  imported_tag text,                       -- tag of the content the browser last imported
  imported_at timestamptz,
  patient_id uuid,                         -- patients.id the entry went into
  created_patient boolean not null default false,  -- false: merged into a patient that was already there
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, ref)
);

create index if not exists course_patient_inbox_user_idx on public.course_patient_inbox (user_id, course_day);

alter table public.course_patient_inbox enable row level security;

-- The account reads its own entries, marks them imported and removes them.
-- Inserts and revocations come from the API (service role).
drop policy if exists "own course inbox: read" on public.course_patient_inbox;
create policy "own course inbox: read" on public.course_patient_inbox
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "own course inbox: update" on public.course_patient_inbox;
create policy "own course inbox: update" on public.course_patient_inbox
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own course inbox: delete" on public.course_patient_inbox;
create policy "own course inbox: delete" on public.course_patient_inbox
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.course_patient_inbox from anon, authenticated;
grant select, delete on public.course_patient_inbox to authenticated;
grant update (wrapped_key, iv, ciphertext, imported_tag, imported_at, patient_id, created_patient, updated_at)
  on public.course_patient_inbox to authenticated;
grant select, insert, update, delete on public.course_patient_inbox to service_role;

-- Live updates in the open app (Supabase Realtime, filtered by RLS).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'course_patient_inbox'
     ) then
    alter publication supabase_realtime add table public.course_patient_inbox;
  end if;
end $$;
