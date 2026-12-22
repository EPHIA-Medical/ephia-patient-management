-- AVV version 1.1: Railway and Resend as Unterauftragnehmer, Ziffer 7.3 (E-Mails to patients).
--
-- Run this in the Supabase SQL editor BEFORE the matching frontend goes live. Without this
-- row the acceptance of version 1.1 is refused and nobody gets past the sign-in screen.
-- Adding it early is harmless: the old frontend keeps asking for version 1.0.
-- Idempotent: safe to run twice. Acceptances of version 1.0 stay as they are.

insert into public.avv_versions (version, document_sha256)
  values ('1.1', '21a746693178523dbfdd5e70e1f03f0833814c32fc942a527d50c33d50999114')
  on conflict (version) do update set document_sha256 = excluded.document_sha256;
