# Short video scripts (Day 13)

Six scripts of 45–60 seconds each (about 110–150 spoken words). Each follows the same shape: a **hook** (0–5 s), the **value** (5–45 s), and a **CTA** (last 10 s).

## Claims rules

These apply to every script and every edit:

- Never promise a job, an interview, or visa sponsorship. Job-Hopper shows listings and a Low/Medium/High sponsorship **signal**. For some employers that signal comes from public LCA filings, which show intent to file, not approvals; for the rest it's inferred from the job details. It never guarantees that an employer will sponsor.
- Numbers on screen must come from the live product on the recording day (for example, the open-role count on the linked SEO page). Don't reuse a number from an old take.
- "Free" means the Free plan as it exists on the recording day. Check `/pricing` before recording.
- Don't name real employers, and don't show a real user's data on screen. Use the demo account (see the John Smith demo notes). Before recording, clear any matches the cron added.

Every landing URL carries `utm_source=video&utm_medium=social&utm_campaign=<script id>`. Signups are then attributed first-touch, like every other channel.

---

## 1. IT and software (`video-it`)

**Landing:** `https://job-hopper.io/jobs/engineering?utm_source=video&utm_medium=social&utm_campaign=video-it`

**Hook (on camera):** "You've sent 200 applications for software roles, and half of them were never going to sponsor you."

**Value:**
- "Most job boards don't tell you whether an employer has ever sponsored a visa, so you find out after the interview."
- (Screen: the engineering listing page, then the match view in the demo account.)
- "Job-Hopper matches your resume to open roles and shows a sponsorship signal for each employer: from their public H-1B labor condition filings where we have them, and from the job details where we don't. It's a signal, not a promise, but it tells you where to spend your applications first."
- "It also flags listings that look stale, so you stop applying to jobs that were filled months ago."

**CTA:** "Upload your resume, see your matches. Link below."

## 2. New graduates (`video-graduates`)

**Landing:** `https://job-hopper.io/international-students?utm_source=video&utm_medium=social&utm_campaign=video-graduates`

**Hook:** "Graduating on a student visa? The clock on your job search started before your last exam."

**Value:**
- "Graduate job searches eat time, and time is the one thing your visa doesn't give you."
- (Screen: onboarding, from resume upload to the first matches.)
- "Job-Hopper reads your resume, matches you to entry-level roles, and shows which employers have sponsored people before. You can also practice interview questions for a specific job."
- "We can't get you hired. We can help you skip the listings that were never a fit."

**CTA:** "Start free at the link. Bring your resume."

## 3. Marketing (`video-marketing`)

**Landing:** `https://job-hopper.io/?utm_source=video&utm_medium=social&utm_campaign=video-marketing`

**Hook:** "Marketing job posts all say 'fast-paced' and 'data-driven'. Here's how to tell which ones are worth your time."

**Value:**
- "Three checks before you apply: Is the posting still live? Does your resume actually match the role? Has this employer sponsored before, if you need that?"
- (Screen: one match with its why-fit bullets and skills gap.)
- "Job-Hopper runs those checks for you. It shows why a role fits your resume and what's missing, so you can tailor your resume or move on."

**CTA:** "Try it with your resume. Link below."

## 4. Business and operations (`video-business`)

**Landing:** `https://job-hopper.io/jobs/operations?utm_source=video&utm_medium=social&utm_campaign=video-business`

**Hook:** "Business and operations roles are everywhere. The ones that fit you are harder to find."

**Value:**
- "Operations is one of the biggest categories we track, and that's exactly the problem: too many listings."
- (Screen: the operations listing page with its live count, then filtering by location in the app.)
- "Job-Hopper narrows it to roles that match your experience and location, and shows sponsorship signals and posting freshness for each one."

**CTA:** "See the open roles near you at the link."

## 5. Remote work (`video-remote`)

**Landing:** `https://job-hopper.io/?utm_source=video&utm_medium=social&utm_campaign=video-remote`

**Hook:** "'Remote' on a job post doesn't always mean remote for you."

**Value:**
- "Some remote roles are US-only, some need you in a time zone, and some quietly expect you in the office."
- (Screen: the remote filter in the app, then one listing's details.)
- "Job-Hopper tags remote roles and matches them to your resume, so you can compare them side by side. We're honest that remote roles are a smaller share of what's open."

**CTA:** "Set your preferences and see what's out there. Link below."

## 6. Career changers (`video-career-change`)

**Landing:** `https://job-hopper.io/?utm_source=video&utm_medium=social&utm_campaign=video-career-change`

**Hook:** "Switching careers? Your resume is telling employers the wrong story."

**Value:**
- "When you change fields, job boards match you to your old job titles."
- (Screen: the skills gap for one match in the demo account.)
- "Job-Hopper shows why a role fits and which skills are missing, so you can see which transferable skills to lead with. Then practice the interview questions for that role."
- "No shortcut, but you'll know where you stand before you apply."

**CTA:** "Upload your resume and see your matches. Link below."

---

## HeyGen workflow (once access exists)

1. Record or choose one avatar and one voice. Keep the same pair across all six videos.
2. Paste each script's hook, value and CTA as separate scenes. Keep each scene under 20 seconds, so a bad take only costs one scene.
3. Record the screen inserts yourself from the demo account (see the John Smith demo notes) and upload them as B-roll. HeyGen shouldn't generate product UI.
4. Add burned-in captions. Most short video is watched muted.
5. Before export, check every on-screen number and claim against the claims rules above.
6. Export 9:16 for Reels, TikTok and Shorts, and 1:1 for LinkedIn. Use the landing URL with its UTM in the post's link or bio link.
7. Track results on `/admin/growth-dashboard`: video signups show up under `utm_source=video`, by campaign.

## Cost comparison (placeholder)

Fill this in once HeyGen pricing and the first month of results are known.

| | Video (HeyGen) | Text (SEO pages, posts) |
|---|---|---|
| Tool cost per month | _TBD (HeyGen plan)_ | $0 (static pages at build time) |
| Time per piece | _TBD (script + edit + review)_ | _TBD_ |
| Pieces per month | _TBD_ | 598 listing pages (generated) |
| Views, 30 days | _TBD (platform analytics)_ | `/admin/growth-dashboard` → SEO page views |
| Signups, 30 days | `utm_source=video` | `utm_source=seo` |
| Cost per signup | _TBD_ | _TBD_ |
