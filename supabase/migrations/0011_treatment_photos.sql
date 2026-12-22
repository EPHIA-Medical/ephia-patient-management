-- Fotos zur Behandlungsdokumentation (vorher, nachher, Verlauf)
--
-- Run this in the Supabase SQL editor BEFORE the matching frontend goes live.
-- It is idempotent: safe to run more than once.
--
-- One row per photo. Uploaded Aufklärungsbögen use the same table, cut into parts
-- (consentUpload.files in the encrypted document).
-- `data` is AES-256-GCM ciphertext made in the practice's browser
-- (same key as the documents); the server never sees an image. What the photo shows
-- and when it was added is inside the encrypted document (treatmentDoc.photos).
-- Rows cannot be changed or deleted on their own: a photo removed from a Behandlungsdoku
-- stays visible in its change history (§ 630f Abs. 1 BGB). They go with the document.

do $$
declare
  doc_id_type text;
begin
  -- documents predates these migrations, so take the type of its key from the database
  select format_type(a.atttypid, a.atttypmod) into doc_id_type
    from pg_attribute a
   where a.attrelid = 'public.documents'::regclass and a.attname = 'id' and not a.attisdropped;

  execute format($t$
    create table if not exists public.treatment_photos (
      id uuid not null,
      user_id uuid not null references auth.users (id) on delete cascade,
      document_id %s not null references public.documents (id) on delete cascade,
      created_at timestamptz not null default now(),
      data text not null check (length(data) < 3000000),
      iv text not null,
      primary key (user_id, id)
    )$t$, doc_id_type);
end $$;

create index if not exists treatment_photos_document_idx on public.treatment_photos (document_id);

alter table public.treatment_photos enable row level security;

revoke all on public.treatment_photos from anon, authenticated;
grant select, insert on public.treatment_photos to authenticated;

drop policy if exists treatment_photos_select_own on public.treatment_photos;
create policy treatment_photos_select_own on public.treatment_photos
  for select to authenticated using (auth.uid() = user_id);

-- The document has to belong to the same account
drop policy if exists treatment_photos_insert_own on public.treatment_photos;
create policy treatment_photos_insert_own on public.treatment_photos
  for insert to authenticated with check (
    auth.uid() = user_id
    and exists (select 1 from public.documents d where d.id = document_id and d.user_id = auth.uid())
  );
