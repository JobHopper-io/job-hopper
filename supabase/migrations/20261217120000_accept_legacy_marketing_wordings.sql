-- Count the two legacy bundled signup wordings as marketing email consent.
-- approved by Nick 2026-12-14
--
-- Only people with a consent_records grant in one of these wordings are affected: the
-- 20261121120000 backfill gave one to email signups from 2026-03-05 on. Anyone who signed
-- up before 2026-03-05 has no consent row and stays not consented. A later revoke
-- (unsubscribe, toggle off) still wins: current_marketing_consent() reads the latest row.
-- To undo: delete these two rows from accepted_marketing_wordings.
insert into public.accepted_marketing_wordings (wording_version, note) values
  ('legacy_bundled_v0', 'Legacy bundled signup wording (2026-07-29 on). approved by Nick 2026-12-14'),
  ('legacy_bundled_v0_mar2026', 'Legacy bundled signup wording (2026-03-05 to 2026-07-28). approved by Nick 2026-12-14')
on conflict (wording_version) do nothing;
