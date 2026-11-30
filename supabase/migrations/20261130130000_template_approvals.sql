-- Marketing/outreach email template approvals. A template (keyed as in
-- supabase/functions/_shared/email-template-registry.ts, = email_events.template_key) may
-- be sent only while a row exists for its key AND its current content hash: the hash
-- covers the template's wording, so any change needs a new approval. Rows are never
-- updated; re-approving a new wording adds a row. Approvals are written by the
-- admin-email-approvals edge function (service role) after its admin check; nothing here
-- is readable or writable with a user JWT.

create table public.template_approvals (
  id uuid primary key default gen_random_uuid(),
  template_key text not null,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  -- null only for the legacy seed rows below (no recorded approver).
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz not null default now(),
  note text check (note is null or length(note) <= 500),
  unique (template_key, content_hash)
);

alter table public.template_approvals enable row level security;
-- No policies: service role only.

comment on table public.template_approvals is
  'Approval per (email template key, content hash). Only the current hash counts; see _shared/email-template-registry.ts.';

-- Templates already live before approvals existed: recovery stage 1 for every segment and
-- institutional outreach stage 1 per category. Hashes are those templates' wording as of
-- this migration (a test keeps them equal to the registry). Everything else (recovery
-- stage 2, institutional stages 2-4, all job-seeker stages) starts unapproved.
insert into public.template_approvals (template_key, content_hash, note) values
  ('recovery_abandoned_checkout_s1', '5d3377f408cb35a5f6a9f5f818689ac677e765b2eb6ebc68feeaf98cb36a3ca1', 'legacy, already live'),
  ('recovery_cancelled_s1', 'dc6983cad4f89855723d96cca8ffa0b5c17c265217139533d52477d189918ddb', 'legacy, already live'),
  ('recovery_heavy_free_usage_s1', 'a4717da352034b4676ef8ecc191967e10fa45fac5fcbc7555d1449d942b5dd24', 'legacy, already live'),
  ('recovery_visa_focused_no_conversion_s1', '95e8ece5cb36fd86dc3541bca4f6816a20f23fe6402c429f69e4ca9e662382c9', 'legacy, already live'),
  ('recovery_onboarded_no_resume_s1', 'ebf2ba00eeb2d35480db3ac318fe5d87887999a065f4bf211fbbb72f0466c214', 'legacy, already live'),
  ('recovery_activated_never_paid_s1', '9ab81e121e7cbf814d30b30a5512225f775b892ef19c09682106b3880cc98ae3', 'legacy, already live'),
  ('recovery_no_login_30d_s1', '01dcdd02c4638691ce53c11058e04305733b59ff791f33b23330e9dd472eee26', 'legacy, already live'),
  ('recovery_never_activated_s1', 'f56a3020a3fd5e623c6207ffe70fabbc72c5a4a7068a53e9b9920e8d7a13f91c', 'legacy, already live'),
  ('outreach_university_s1', 'e1cffdeb3c53e9320ef5639261445a8b62ccd1a4faa671005595ee9c6de9effb', 'legacy, already live'),
  ('outreach_employer_s1', '998902f1817d9a6866918f55aa200118e724691d7587dc9dd97c6869cd642a48', 'legacy, already live'),
  ('outreach_career_partner_s1', 'b8343f0df42285233b40ecea6eb2736d6e5776f26c29b610910191d75afc5e7c', 'legacy, already live')
on conflict (template_key, content_hash) do nothing;
