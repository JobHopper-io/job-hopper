# Day 6 sales copilot: steps 1–2 demo (2026-12-15)

Steps 1 and 2 of the sales copilot design are built on `growth/day6-sales-copilot`. Nothing is deployed.

- **Step 1:** the call schema, the shared call extraction (on midium), and the manual fallback form at `/admin/calls`.
- **Step 2:** `ringcentral-sync`, which copies call metadata only, every 15 minutes.

This page proves the acceptance test. Five realistic call notes were run locally through the manual fallback against midium. Each case shows the extracted goals, needs, objections and next steps, with a review of whether they're faithful to the notes.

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

## The five calls

All names, numbers and organizations are fictional. Every run returned HTTP 200 in 2–5 seconds, and no objection quote failed the verbatim check.

**Prompt change from the first run:** `target_role` had picked up the contact's own job title ("Director of Career Services") and the laid-off staff ("warehouse and dispatch staff"). The prompt now limits it to the job a job seeker wants. The results below are from the re-run.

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

**Extracted:**

- **Goals:** 
  - get an offer from an employer that will sponsor an H-1B before March 14
- **Needs:** 
  - only see roles at companies with a history of sponsoring H-1B
  - know whether Job-Hopper shows which employers filed H-1B petitions recently
- **Objections:** 
  - job_quality_freshness: “I'm not sure the sponsorship data is current, last year a company on a list I bought had stopped sponsoring.”
  - price: “she would rather start on the free plan”
- **Next steps:** 
  - Sam to email Priya the sponsor-filter walkthrough today
  - Priya to set up her profile with the sponsorship filter on and try the free plan this week
  - Follow-up call scheduled for Thursday at 3pm to review her first matches
- **Other:** targetRole: data analyst or junior data scientist; sponsorshipContext: on F-1 OPT, STEM OPT extension application is in, current OPT ends March 14; timing: needs an offer before March 14; buyingIntent: medium; suggestedDisposition: follow_up

**Review:** Faithful. Every item traces to the notes, including both concerns (data freshness, cost). The visa context and the March 14 deadline are right.

## Recent graduate

**Input** (Rep's own notes, inbound):

> Marcus Lee called in after seeing the campus QR poster. Graduated Dec 2026 (CS, UT Austin). No internship, one class project in React. Wants a junior frontend dev job in Austin, would relocate to Dallas. Mostly applying on LinkedIn Easy Apply, ~100 apps, 2 phone screens, no offers. Feels his resume isn't getting past filters. Asked if we review resumes. Told him the Resume Reality Check is free. He said his parents are covering rent until summer so money is tight but he could do one month of Core if it gets him interviews. Not sure he believes the matches will be better than LinkedIn. Next: he'll run the resume check tonight, I'll send him 5 junior frontend matches tomorrow and check in Monday.

**Extracted:**

- **Goals:** 
  - junior frontend dev job in Austin
  - relocate to Dallas
- **Needs:** 
  - resume review
- **Objections:** 
  - unclear_value: “Not sure he believes the matches will be better than LinkedIn”
  - price: “money is tight”
- **Next steps:** 
  - he'll run the resume check tonight
  - I'll send him 5 junior frontend matches tomorrow
  - check in Monday
- **Other:** targetRole: junior frontend dev; buyingIntent: low; suggestedDisposition: follow_up

**Review:** Mostly faithful. One slip: "relocate to Dallas" is listed as a goal, but the notes only say he *would* relocate. The prompt now says openness isn't a goal, and this one still got through. "Interviews" isn't listed as a need, although the notes imply it. Both objections are quoted verbatim.

## HR contact at a company with layoffs

**Input** (Rep's own notes, outbound):

> Spoke with Dana Whitfield, HR Director at Brightline Logistics. They filed a WARN notice: 240 warehouse and dispatch staff in Round Rock laid off effective Jan 31. They want to offer some outplacement help but the budget was set before the layoff was announced. Their current outplacement vendor charges per person and only covers salaried staff, so hourly workers get nothing. Dana wants something all 240 can use, ideally in Spanish too, and needs to show the CFO usage numbers after 30 days. Objections: budget - "anything over 10k needs CFO sign-off and he's not in a spending mood"; also asked whether we have warehouse/logistics jobs or mostly tech. Agreed next steps: I send a one-page proposal for a 250-seat license with a 30-day usage report by Wednesday; Dana will bring it to the CFO meeting on Dec 19.

**Extracted:**

- **Goals:** 
  - offer some outplacement help
- **Needs:** 
  - something all 240 can use
  - ideally in Spanish too
  - show the CFO usage numbers after 30 days
- **Objections:** 
  - price: “anything over 10k needs CFO sign-off and he's not in a spending mood”
  - missing_capability: “asked whether we have warehouse/logistics jobs or mostly tech”
- **Next steps:** 
  - I send a one-page proposal for a 250-seat license with a 30-day usage report by Wednesday
  - Dana will bring it to the CFO meeting on Dec 19
- **Other:** timing: after Jan 31; buyingIntent: medium; suggestedDisposition: follow_up

**Review:** Faithful. The needs list (all 240 staff incl. hourly, Spanish, 30-day usage numbers for the CFO) matches the notes closely. Timing reads "after Jan 31", but the notes say the layoffs are effective Jan 31, a small paraphrase.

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

**Extracted:**

- **Goals:** 
  - improve the employment rate reported 6 months after graduation
  - give international students better leads on sponsoring employers
- **Needs:** 
  - work alongside Handshake, not replace it
  - data privacy review by the university IT security team
- **Objections:** 
  - other: “purchases over $25,000 require an RFP, which would push the start to fall”
- **Next steps:** 
  - Send the security and privacy documentation to Elena by Friday
  - Elena will check whether a 500-seat pilot for international students fits under the RFP threshold
  - Demo for the advisor team proposed for the week of January 12
- **Other:** sponsorshipContext: 1,800 international students, many needing sponsorship after graduation; timing: fall; buyingIntent: medium; suggestedDisposition: follow_up

**Review:** Faithful, with one judgment call. The RFP threshold is the objection, and the IT privacy review is listed as a need rather than an objection, which is defensible. Timing "fall" is the *consequence* of an RFP, not Elena's stated timing, so it's slightly misleading.

## Not-interested caller

**Input** (Rep's own notes, outbound):

> Called Tom Becker (from HN who-wants-to-be-hired list). He picked up but said he accepted a PM offer last week and starts in January. Not looking anymore. Asked us to take him off the call list and not call again. Polite. No follow-up.

**Extracted:**

- **Goals:** none
- **Needs:** none
- **Objections:** 
  - already_employed: “accepted a PM offer last week and starts in January”
- **Next steps:** none
- **Other:** buyingIntent: none; suggestedDisposition: do_not_call

**Review:** Correct: do_not_call (he asked not to be called again), no goals, needs or next steps, and the already_employed objection is quoted.

## Overall

**Faithful:** goals, needs, objections and next steps in all five cases contain nothing that isn't in the notes. Next steps are near-verbatim, with dates kept. Dispositions are right: four `follow_up` and one `do_not_call`.

**Weak spots:**
- **Confidence:** every extraction returned confidence 1, so the score is meaningless with this model. Don't use it to rank anything.
- **"Openness" as a goal:** one case still lists something the person is merely open to as a goal.
- **Timing:** this field is the loosest. It sometimes holds a consequence ("fall" because of an RFP) rather than the person's own timeline.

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

1. Run `db push` for `20261218120000_sales_copilot_calls.sql`. Main's `20261212120000` and `20261213120000` are still missing on hosted, so this needs `--include-all` or the temporary-copy approach.
2. Set the `RINGCENTRAL_SERVER_URL`, `RINGCENTRAL_CLIENT_ID`, `RINGCENTRAL_CLIENT_SECRET` and `RINGCENTRAL_JWT` secrets on hosted. None are set yet; until they are, the sync skips RingCentral and only purges expired notes.
3. Deploy `admin-calls`, `ringcentral-sync` and `run-scheduled-jobs`. `ringcentral-sync` is in `RECURRING_CHAINS`, so the watchdog seeds it.
4. Deploy the frontend for `/admin/calls`.

## Reproduce locally

- **Unit tests:** `deno test --node-modules-dir=none --allow-env --allow-read supabase/functions/_shared/__tests__/` (the call-extraction, admin-calls and ringcentral-calls tests).
- **SQL test:** `supabase/tests/sales_copilot_calls.test.sql`; its header has the command.
- **Demo:** serve `admin-calls` with `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL_CALL_EXTRACTION=lite` set, then POST `{action: 'log', subject, notes, notesKind}` as a local admin.
