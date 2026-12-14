# Day 6 sales copilot demo (2026-12-15)

Built on `growth/day6-sales-copilot`. Nothing is deployed or pushed.

- **Step 1:** the call schema, the shared call extraction (on midium), and the manual fallback form at `/admin/calls`.
- **Step 2:** `ringcentral-sync`, which copies call metadata only. It ran every 15 minutes when built; since 2026-12-15 it runs every 3 days (`growth_settings.ringcentral_sync_interval_hours`, default 72), with a "Sync now" button on `/admin/calls`.
- **Steps 3–5:** extraction fixes, the priority call queue at `/admin/call-queue` with approved call scripts, post-call follow-up drafts, and the sales-call funnel on the growth dashboard.

This page shows five realistic call notes run against midium, each with a review of whether the extraction is faithful to the notes. It then summarizes what the queue, scripts, follow-ups and funnel do and how they're tested.

## Decisions this build follows

| Decision | Where |
|---|---|
| Outbound calls are metadata only until the outbound recording announcement is on (Nick is turning it on in RingCentral admin). | `_shared/ringcentral-calls.ts` (`recordingConsent`) |
| **No speech-to-text.** midium's cloud API (`api.midium.dev/v1`) has no audio endpoint: `/audio/transcriptions` returns 404 for every model, the same as a made-up route. Its docs list transcription only for the local Mac engine. So transcription is off, and the manual form is the main path: reps paste RingCentral's in-app AI notes or their own notes. The form says this. | `/admin/calls` |
| Notes and transcripts are kept 90 days, then deleted automatically. | `call_transcripts.expires_at` and `purge_expired_call_transcripts()`, run by every `ringcentral-sync` |
| Nullable E.164 `phone` columns on `prospects` and `institutional_leads`. | migration `20261218120000` |
| Queue limits: 3 attempts per 14 days, at least 2 days apart, and a permanent stop after `not_interested` or `do_not_call`. | Step 4 (the queue). This build stores the disposition those rules need. |

**midium model:** chat works only with the cloud tier names. `lite` works (midium serves it as "Gemma 4 26B A4B"); `balanced` and `frontier` return "This model is not available". Hosted `LLM_MODEL_WHY_FIT` is already `lite`, checked by comparing secret digests. `admin-calls` uses `LLM_MODEL_CALL_EXTRACTION`, falling back to `LLM_MODEL_WHY_FIT`, then `lite`.

## How the manual fallback works

1. The rep picks the person: a prospect, an organization lead, or a user.
2. They paste the notes and say whether these are RingCentral AI notes or their own notes.
3. They click **Extract**.

Behind the scenes, `admin-calls`:
- creates a `calls` row with source `manual`;
- stores the notes in `call_transcripts` for 90 days;
- makes one call to midium, inside the request (no background work);
- writes a `call_extractions` row and one `objections` row per objection.

**Guards on the extraction:**
- An objection is kept only if its quote appears in the notes. Anything else is dropped and counted, so the model can't invent objections.
- Lists are deduplicated and capped, and categories and dispositions must come from the fixed lists.
- If midium fails, the call and notes stay saved and the rep retries on the same call.

The rep then confirms the outcome (the disposition). "Not interested" and "do not call" will stop the queue from calling that person again.

## Extraction changes (prompt `call-extraction-v2`)

| v1 problem | v2 change |
|---|---|
| The model rated its own confidence at 1 for every call. | Confidence is now computed by rules (`ruleConfidence`). 40% is how many of goals, needs, objections and next steps are filled. 30% is the share of objection quotes found verbatim in the notes. 30% is note length (full at 600 characters). The model is no longer asked. |
| "Would relocate to Dallas" was listed as a goal. | A new `preferences` list holds location, relocation, remote and schedule (`call_extractions.preferences`). Goals exclude them. |
| Timing held dates the person never set ("after Jan 31", "fall"). | Timing is filled only when the person says when they want to buy, decide or start. Job start dates, process-driven dates (RFP, budget, approval rules), our dates and follow-up dates are excluded. |

## The five calls

All names, numbers and organizations are fictional. These are the final v2 results, from `extractCall` and `draftFollowUp` (the code `admin-calls` runs) on midium `lite`. No objection quote failed the verbatim check.

## Job seeker who needs visa sponsorship

**Input** (RingCentral AI notes, outbound):

> Summary
> Call with Priya Raman about her job search. Priya finished a master's in business analytics in May and is on F-1 OPT. Her STEM OPT extension application is in, but her current OPT ends March 14, so she needs an offer from an employer that will sponsor an H-1B before then. She is targeting data analyst or junior data scientist roles, open to remote or Texas. She has applied to about 60 jobs since August and said most postings never say whether they sponsor, so she wastes time on companies that reject her at the visa question.
> 
> Key points
> - Wants to only see roles at companies with a history of sponsoring H-1B.
> - Asked whether Job-Hopper shows which employers filed H-1B petitions recently.
> - Concern: "I'm not sure the sponsorship data is current, last year a company on a list I bought had stopped sponsoring."
> - Concern about cost while not earning: said she would rather start on the free plan.
> 
> Action items
> - Sam to email Priya the sponsor-filter walkthrough today.
> - Priya to set up her profile with the sponsorship filter on and try the free plan this week.
> - Follow-up call scheduled for Thursday at 3pm to review her first matches.

**Extracted (v2):**

- **Goals:** 
  - get an offer from an employer that will sponsor an H-1B
- **Needs:** 
  - to see which employers filed H-1B petitions recently
- **Preferences:** 
  - remote
  - Texas
- **Objections:** 
  - unclear_value: “I'm not sure the sponsorship data is current, last year a company on a list I bought had stopped sponsoring.”
  - price: “she would rather start on the free plan”
- **Next steps:** 
  - Sam to email Priya the sponsor-filter walkthrough today
  - Priya to set up her profile with the sponsorship filter on and try the free plan this week
  - Follow-up call scheduled for Thursday at 3pm to review her first matches
- **Other:** targetRole: data analyst or junior data scientist; sponsorshipContext: on F-1 OPT, STEM OPT extension application is in, current OPT ends March 14; timing: needs an offer from an employer that will sponsor an H-1B before March 14; buyingIntent: low; promisedFollowUp: Thursday at 3pm; suggestedDisposition: follow_up
- **Confidence (rules):** 1

**Follow-up draft** (pending approval, not sent):

> Hi Priya, thank you for speaking with us today. To recap, you are looking for remote roles in Texas and want to identify employers who have recently filed H-1B petitions.
> 
> As discussed, Sam will email you the sponsor-filter walkthrough today. Please set up your profile with the sponsorship filter enabled and try our free plan this week. We look forward to our follow-up call this Thursday at 3pm to review your first matches.
> 
> The Job-Hopper team

**Review:** Faithful, and "open to remote or Texas" now sits under preferences. The needs list is shorter than v1's: "only see roles at sponsoring companies" is folded into the goal. Timing ("before March 14") is her own deadline, so it stays. One change from v1: the data-freshness concern is now categorized unclear_value instead of job_quality_freshness; the quote is still verbatim.

**Draft review:** The draft says "remote roles in Texas", but she said remote *or* Texas. The rep would fix that before approving.

## Recent graduate

**Input** (Rep's own notes, inbound):

> Marcus Lee called in after seeing the campus QR poster. Graduated Dec 2026 (CS, UT Austin). No internship, one class project in React. Wants a junior frontend dev job in Austin, would relocate to Dallas. Mostly applying on LinkedIn Easy Apply, ~100 apps, 2 phone screens, no offers. Feels his resume isn't getting past filters. Asked if we review resumes. Told him the Resume Reality Check is free. He said his parents are covering rent until summer so money is tight but he could do one month of Core if it gets him interviews. Not sure he believes the matches will be better than LinkedIn. Next: he'll run the resume check tonight, I'll send him 5 junior frontend matches tomorrow and check in Monday.

**Extracted (v2):**

- **Goals:** 
  - get interviews
- **Needs:** 
  - resume review
- **Preferences:** 
  - Austin
  - relocate to Dallas
- **Objections:** 
  - unclear_value: “Not sure he believes the matches will be better than LinkedIn”
  - price: “money is tight”
- **Next steps:** 
  - he'll run the resume check tonight
  - I'll send him 5 junior frontend matches tomorrow
  - check in Monday
- **Other:** targetRole: junior frontend dev; buyingIntent: low; promisedFollowUp: Monday; suggestedDisposition: follow_up
- **Confidence (rules):** 1

**Follow-up draft** (pending approval, not sent):

> Hi Marcus,
> 
> It was great speaking with you earlier! To recap, you are looking to secure more interviews and are interested in a resume review. You are currently based in Austin but are open to relocating to Dallas.
> 
> As discussed, please run your resume check tonight. I will send over five junior frontend matches tomorrow, and we will check in again this Monday.
> 
> Best regards,
> 
> The Job-Hopper team

**Review:** Fixed. "Relocate to Dallas" moved from goals to preferences, next to Austin. Timing is empty, which is correct because he gave no timeline of his own. The goal now reads "get interviews", which the notes support ("if it gets him interviews"). Both objections are quoted verbatim.

**Draft review:** It repeats the rep's own promise of "five junior frontend matches". That is in the notes, but it's the kind of line the rules discourage. The guard missed it in this run because it only knew digits ("5 matches"). It now also catches number words and up to two describing words in between, so this draft would fall back to the safe text.

## HR contact at a company with layoffs

**Input** (Rep's own notes, outbound):

> Spoke with Dana Whitfield, HR Director at Brightline Logistics. They filed a WARN notice: 240 warehouse and dispatch staff in Round Rock laid off effective Jan 31. They want to offer some outplacement help but the budget was set before the layoff was announced. Their current outplacement vendor charges per person and only covers salaried staff, so hourly workers get nothing. Dana wants something all 240 can use, ideally in Spanish too, and needs to show the CFO usage numbers after 30 days. Objections: budget - "anything over 10k needs CFO sign-off and he's not in a spending mood"; also asked whether we have warehouse/logistics jobs or mostly tech. Agreed next steps: I send a one-page proposal for a 250-seat license with a 30-day usage report by Wednesday; Dana will bring it to the CFO meeting on Dec 19.

**Extracted (v2):**

- **Goals:** 
  - offer some outplacement help
- **Needs:** 
  - something all 240 can use
  - ideally in Spanish too
  - show the CFO usage numbers after 30 days
- **Preferences:** none
- **Objections:** 
  - other: “anything over 10k needs CFO sign-off and he's not in a spending mood”
- **Next steps:** 
  - I send a one-page proposal for a 250-seat license with a 30-day usage report by Wednesday
  - Dana will bring it to the CFO meeting on Dec 19
- **Other:** buyingIntent: medium; suggestedDisposition: follow_up
- **Confidence (rules):** 1

**Follow-up draft** (pending approval, not sent):

> Hi Dana,
> 
> Thank you for the call today. It was great discussing how Job-Hopper can support your team.
> 
> As discussed, I will send over a one-page proposal for a 250-seat license by Wednesday. This will include details on providing support in Spanish for all 240 users and our commitment to sharing usage numbers with your CFO after 30 days. I understand you will present this at your CFO meeting on December 19.
> 
> Best regards,
> 
> The Job-Hopper team

**Review:** Fixed. Timing is now empty: v1 said "after Jan 31", which was the layoff date, not Dana's buying timeline. The CFO sign-off threshold is now an `other` objection (v1: price). Needs are close to verbatim.

**Draft review:** "Details on providing support in Spanish for all 240 users" reads as a commitment we never made: Dana *wants* Spanish. The rule guard can't catch this. It's the main reason drafts need a person to approve them.

## University career office

**Input** (RingCentral AI notes, outbound):

> Summary
> Call with Dr. Elena Ortiz, Director of Career Services at Lakeview State University. About 31,000 students; roughly 1,800 international students, many needing sponsorship after graduation. The office has 6 advisors and uses Handshake for postings. Elena's goal for spring is to improve the employment rate reported 6 months after graduation and to give international students better leads on sponsoring employers.
> 
> Discussion
> - Elena liked the sponsorship-history filter and the advisor dashboard showing which students are active.
> - She said any new tool has to work alongside Handshake, not replace it.
> - Procurement: purchases over $25,000 require an RFP, which would push the start to fall.
> - Data privacy review by the university IT security team is required before any student data is shared.
> 
> Next steps
> - Send the security and privacy documentation to Elena by Friday.
> - Elena will check whether a 500-seat pilot for international students fits under the RFP threshold.
> - Demo for the advisor team proposed for the week of January 12.

**Extracted (v2):**

- **Goals:** 
  - improve the employment rate reported 6 months after graduation
  - give international students better leads on sponsoring employers
- **Needs:** 
  - a tool that works alongside Handshake
- **Preferences:** none
- **Objections:** 
  - other: “purchases over $25,000 require an RFP, which would push the start to fall”
  - other: “Data privacy review by the university IT security team is required before any student data is shared”
- **Next steps:** 
  - Send the security and privacy documentation to Elena by Friday
  - Elena will check whether a 500-seat pilot for international students fits under the RFP threshold
  - Demo for the advisor team proposed for the week of January 12
- **Other:** sponsorshipContext: 1,800 international students, many needing sponsorship after graduation; timing: fall; buyingIntent: medium; suggestedDisposition: follow_up
- **Confidence (rules):** 1

**Follow-up draft** (pending approval, not sent):

> Hi Elena,
> 
> Thank you for speaking with us today. It was great to learn about your goals to improve six-month post-graduation employment rates and provide better leads for international students. We understand you are looking for a tool to complement Handshake.
> 
> As discussed, we will send our security and privacy documentation to you by Friday. You will then check if a 500-seat pilot for international students fits within your RFP threshold. We also look forward to a potential demo for your advisor team the week of January 12.
> 
> The Job-Hopper team

**Review:** Goals, needs and next steps are faithful, and both blockers (the RFP threshold and the IT privacy review) are now quoted as objections. **Still wrong:** timing is "fall", which is the consequence of an RFP, not Elena's own timeline. The v2 prompt names this case explicitly, and `lite` still fills it in. Treat timing as a hint, not a fact.

**Draft review:** Accurate, with no claims beyond the notes.

## Not-interested caller

**Input** (Rep's own notes, outbound):

> Called Tom Becker (from HN who-wants-to-be-hired list). He picked up but said he accepted a PM offer last week and starts in January. Not looking anymore. Asked us to take him off the call list and not call again. Polite. No follow-up.

**Extracted (v2):**

- **Goals:** none
- **Needs:** none
- **Preferences:** none
- **Objections:** 
  - already_employed: “accepted a PM offer last week”
- **Next steps:** none
- **Other:** buyingIntent: none; suggestedDisposition: do_not_call
- **Confidence (rules):** 0.52

**Follow-up draft:** none (do_not_call).

**Review:** Correct: do_not_call, no goals, needs or next steps, and the already_employed objection is quoted. Timing is empty. In an intermediate run, "starts in January" (his new job's start date) leaked in as timing; the final prompt names that case. No follow-up draft is created after do_not_call.

## Overall

**Fixed by v2:**
- Confidence varies with the notes: 1.0 for the four detailed calls, 0.52 for the short not-interested call.
- Relocation and location are now preferences.
- Timing is empty for Marcus, Dana and Tom, where v1 filled it for Dana.

**Still weak:**
- **Timing:** Elena's "fall" (an RFP consequence) gets through even though the prompt names that case. Treat timing as a hint, not a fact.
- **Category drift:** run to run, the same quote can land in a neighbouring category (Priya's data concern: job_quality_freshness, then unclear_value). Each quote is always verbatim.
- **Follow-up drafts** stay close to the notes but can restate a want as a commitment (Dana's Spanish support) or blur "or" into "and" (Priya). The rule guard catches prices, counted jobs or matches (in digits or words) and sponsorship promises, not these. That's why nothing is sent without a rep's approval.

## Priority call queue (`/admin/call-queue`)

**Who's in it** (`call_queue_facts()`, migration `20261218130000`). Everyone must have a phone number:
- prospects that pass `prospect_send_eligibility`;
- organization leads in stage replied, meeting or negotiating;
- users in a revenue-recovery segment.

**Who's left out** (`_shared/call-queue.ts`, first match wins; the page shows a count per reason):
1. the email is on the marketing suppression list;
2. the person is marked do-not-contact;
3. any past call ended not_interested or do_not_call. This is permanent and covers a prospect and the user it signed up as;
4. a prospect who isn't eligible for outreach, or a user who is no longer in a recovery segment;
5. 3 outbound calls in the last 14 days;
6. an outbound call in the last 2 days.

**Ranking** (points, highest first; ties go to whoever was contacted longest ago):

| Signal | Points |
|---|---|
| A follow-up is due from a past call (disposition follow_up or interested, or a promise in the extraction) | 40 |
| Positive reply in the last 14 days | 30 |
| Lead stage: negotiating, meeting, replied | 25, 20, 15 |
| Recovery segment (abandoned checkout highest, never activated lowest) | 20 down to 6 |
| Latest `lead_scores` intent score | score × 0.5 (at most 50) |

Each row shows who, why they're in the queue, the last contact (latest of call, email and reply) and the calls in the last 14 days.

**Start call** checks the rules again at that moment. It then creates the `calls` row (source `queue`, status `scheduled`, outbound, the person's number) before the rep dials, and returns a `tel:` link. When `ringcentral-sync` sees an outbound RingCentral call to the same number between 30 minutes before and 5 minutes after the row's time, it fills in that row instead of adding a new one (`claimed` in the sync result). Pasting notes on a started call marks it completed, even if RingCentral never reports it.

## Call scripts

There's one fixed script for each audience: job seeker, recent graduate, international/sponsorship, employer (HR, layoffs), university and career partner (`_shared/call-scripts.ts`).

- **Approval:** each script is registered in the template approval queue as `call_script_<audience>`. The queue shows a script only while its current wording is approved; none are approved yet.
- **Slots:** filled only from data we hold: name, organization, target role, segment, the last agreed next step, and handler lines for objections raised on past calls. A line whose slot has no data is left out.
- **Guard:** a slot value with a price, invented jobs or a sponsorship promise (the reply-assist `draftProblems` rules) is dropped. If the finished script still breaks a rule, it's withheld.

## Post-call follow-up drafts

After each extraction, `admin-calls` drafts one follow-up email:
- **Prompt:** the reply-assist `draftSystemPrompt` rules, fed only the extracted facts.
- **Guard:** `draftProblems` checks the draft; if it breaks a rule, a fixed safe text is used instead.
- **Storage:** `call_followup_drafts`, status `pending_approval`.

No draft is made after not_interested, do_not_call or wrong_number, or when there is no email address.

**Approval:**
- The rep edits the draft on `/admin/calls` and clicks **Approve and send**.
- The edited text is checked against the same rules again.
- The draft then moves atomically to `sending`, so it can't be sent twice.

**Sending:** `sendEmail` as marketing, with the suppression check, a signed unsubscribe link and the postal address (it refuses if `OUTBOUND_POSTAL_ADDRESS` is unset). It goes from "Job-Hopper Team" with Reply-To `partnerships@job-hopper.co`. A failed send stays approvable. Nothing else sends a draft.

## Sales-call funnel (growth dashboard)

`call_funnel_counts()` counts completed calls with a known person:
- **Meeting or demo within 14 days:** an organization lead reached meeting, proposal_sent, negotiating or won.
- **Paid within 30 days:** a completed checkout by the user (or the prospect's signed-up user), or the lead was won.

Calls are grouped by rep (who logged or started the call, otherwise the RingCentral extension), by audience, and by objection category. A call with two objections counts in both, and `none` means no objections.

## Step 2: `ringcentral-sync`, run locally once

Read-only against production RingCentral, writing to the local DB:
- It fetched 34 voice calls from the last 7 days.
- All 29 recorded outbound calls were marked `recording_consent = false` (`outbound_announcement_off`, `transcript_status = no_consent`).
- 5 calls were unrecorded.
- All 34 went to triage, because the local DB has no real phone numbers to match against.
- A second run inserted nothing.
- A call with the anon key was refused (401).

Those local rows were deleted afterwards because they hold real phone numbers.

**The announcement can't be backdated.** RingCentral reports only the current setting, so the sync records when it first sees the outbound announcement on (`ringcentral_sync_state.outbound_announcement_since`). Outbound calls made before that stay "no consent", even when they're re-read later.

## To deploy (not done)

**RingCentral sync interval (branch `growth/ringcentral-sync-interval`):**
- Push migration `20261219120000_ringcentral_sync_interval.sql`, which adds `growth_settings.ringcentral_sync_interval_hours` (default 72, allowed 1–720).
- Deploy `ringcentral-sync`, `run-scheduled-jobs` and `admin-calls`, plus the frontend for the "Sync now" button.
- **If `ringcentral-sync` is already running on hosted:** its pending `scheduled_jobs` row still has the old 15-minute `run_at`. That run reads the new setting and schedules the next one 72 hours out, so no manual change is needed.
- **The watchdog:** it re-seeds a chain only when it has no pending or running row. A pending run days ahead counts as healthy, so the 3-day gap never re-seeds or alerts.
- **Changing the interval later:** `update growth_settings set ringcentral_sync_interval_hours = 24 where id = 1;`. It takes effect when the next run schedules the one after it. Values outside 1–720, or a failed read, fall back to 72.
- **What each run covers:** everything since the last saved position plus a 1-day overlap, in pages of 1,000 (RingCentral rate-limits the call log). A window over 100,000 calls fails without saving its position, so no calls are skipped.

**Day 6:**

1. Run `db push` for `20261218120000_sales_copilot_calls.sql` and `20261218130000_call_queue.sql`. Main's `20261212120000` and `20261213120000` are still missing on hosted, so this needs `--include-all` or the temporary-copy approach.
2. Set the `RINGCENTRAL_SERVER_URL`, `RINGCENTRAL_CLIENT_ID`, `RINGCENTRAL_CLIENT_SECRET` and `RINGCENTRAL_JWT` secrets on hosted. Until they're set, the sync skips RingCentral and only purges expired notes, and queue-started calls complete only when notes are pasted.
3. Set `OUTBOUND_POSTAL_ADDRESS` on hosted (follow-ups refuse to send without it).
4. Deploy `admin-calls`, `admin-call-queue`, `ringcentral-sync`, `run-scheduled-jobs` and `admin-growth-dashboard`.
5. Deploy the frontend for `/admin/calls`, `/admin/call-queue` and the dashboard section.
6. Approve the six call scripts on `/admin/email-approvals`.

## Reproduce locally

- **Unit tests:** `deno test --node-modules-dir=none --allow-env --allow-read supabase/functions/_shared/__tests__/`. The relevant files are call-extraction, admin-calls (follow-ups), call-queue (exclusions, ranking, start_call), call-scripts (approval gating, guard) and ringcentral-calls.
- **SQL tests:** `supabase/tests/sales_copilot_calls.test.sql` and `supabase/tests/call_queue.test.sql` (queue-call claim, queue facts, funnel counts); each header has the command.
- **Demo:** with `LLM_BASE_URL` and `LLM_API_KEY` set, call `extractCall` with model `lite`, then `draftFollowUp`, on each note above. Or serve `admin-calls` with `LLM_MODEL_CALL_EXTRACTION=lite` and POST `{action: 'log', subject, notes, notesKind}` as a local admin.
