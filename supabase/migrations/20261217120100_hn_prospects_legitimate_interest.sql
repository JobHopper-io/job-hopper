-- HN "Who wants to be hired" prospects in the US: outreach on legitimate interest.
-- approved by Nick 2026-12-14 (docs/growth/nick-approvals-2026-12-14.md)
--
-- US only (CAN-SPAM allows opt-out commercial email). Only rows still at 'none': an
-- opted_in or opted_out prospect keeps its status. Non-US / unknown-country HN prospects
-- stay 'none'. prospect_send_eligibility still checks email, do_not_contact, country and
-- suppression. One-off data change; prospects imported later need the same decision.
update public.prospects
set consent_status = 'legitimate_interest'
where source = 'hn_who_wants_to_be_hired'
  and upper(btrim(country)) = 'US'
  and consent_status = 'none';
