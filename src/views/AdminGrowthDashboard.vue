<template>
  <main class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
    <header class="mb-8 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="text-2xl sm:text-3xl font-heading font-semibold text-brand-charcoal mb-2">
          Growth Command Center
        </h1>
        <p class="text-sm text-neutral-body max-w-3xl">
          Real numbers only: every figure below is a live query. Where there's no data source yet
          (visitors, reply rate, calls booked, bulk-license/recovered revenue), it says so instead
          of showing a fabricated placeholder.
        </p>
      </div>
      <button
        type="button"
        class="btn-primary text-sm whitespace-nowrap"
        :disabled="loading"
        @click="loadReport"
      >
        <font-awesome-icon
          v-if="loading"
          :icon="['fas', 'spinner']"
          spin
          class="mr-2"
          aria-hidden="true"
        />
        {{ loading ? 'Refreshing…' : 'Refresh' }}
      </button>
    </header>

    <p v-if="loadError" class="mb-6 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
      {{ loadError }}
    </p>

    <p v-else-if="loading && !report" class="text-sm text-neutral-body">
      Loading…
    </p>

    <div v-else-if="report" class="space-y-8">
      <!-- Sender safety: 7-day bounce / complaint rates -->
      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Sender safety (last 7 days)
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Bounce and spam-complaint rates over emails sent. Pause sending above 2% bounces or 0.1%
          complaints: past those, inbox providers start filtering every email from this domain.
        </p>
        <p
          v-for="row in sendSafetyRows.filter((r) => r.bounceWarning || r.complaintWarning)"
          :key="`warn-${row.label}`"
          role="alert"
          class="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3"
        >
          <font-awesome-icon :icon="['fas', 'exclamation-triangle']" class="mr-2" aria-hidden="true" />
          {{ row.label }}:
          <span v-if="row.bounceWarning">bounce rate {{ formatRate(row.bounceRate) }} is above 2%.</span>
          <span v-if="row.complaintWarning">complaint rate {{ formatRate(row.complaintRate) }} is above 0.1%.</span>
          Pause these sends and check the list before sending more.
        </p>
        <table class="w-full text-sm">
          <thead>
            <tr class="text-xs text-neutral-muted">
              <th scope="col" class="pb-2 text-left font-medium">Stream</th>
              <th scope="col" class="pb-2 text-right font-medium">Sent</th>
              <th scope="col" class="pb-2 text-right font-medium">Bounces</th>
              <th scope="col" class="pb-2 text-right font-medium">Complaints</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in sendSafetyRows" :key="row.label" class="border-t border-neutral-border">
              <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal">{{ row.label }}</th>
              <td class="py-2 pr-4 text-right tabular-nums">{{ row.sent.toLocaleString() }}</td>
              <td class="py-2 pr-4 text-right tabular-nums" :class="row.bounceWarning ? 'text-red-700 font-semibold' : 'text-brand-charcoal'">
                {{ formatRate(row.bounceRate) }} <span class="text-xs text-neutral-muted">({{ row.bounced }})</span>
              </td>
              <td class="py-2 text-right tabular-nums" :class="row.complaintWarning ? 'text-red-700 font-semibold' : 'text-brand-charcoal'">
                {{ formatRate(row.complaintRate) }} <span class="text-xs text-neutral-muted">({{ row.complained }})</span>
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <!-- Day 1 baseline: segments + outbound funnel -->
      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          User segments
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Signed-up users, excluding partner staff, license billing contacts and admins. Segments
          overlap. Same definitions as the Day 1 audit (docs/growth/day1-audit.md).
        </p>
        <table class="w-full text-sm">
          <tbody>
            <tr v-for="row in segmentRows" :key="row.label" class="border-t border-neutral-border first:border-t-0">
              <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal">{{ row.label }}</th>
              <td class="py-2 pr-4 text-right tabular-nums font-medium text-brand-charcoal">{{ row.value.toLocaleString() }}</td>
              <td class="py-2 text-xs text-neutral-muted">{{ row.hint }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Outbound funnel
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Each step is an all-time count of its own, not a cohort followed through, so steps
          don't have to shrink in order.
        </p>
        <table class="w-full text-sm">
          <tbody>
            <tr v-for="row in funnelRows" :key="row.label" class="border-t border-neutral-border first:border-t-0">
              <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal">{{ row.label }}</th>
              <td class="py-2 pr-4 text-right tabular-nums font-medium text-brand-charcoal">{{ row.value.toLocaleString() }}</td>
              <td class="py-2 text-xs text-neutral-muted">{{ row.hint }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Recovery emails
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          People per segment, counted from their first recovery email. Came back: active in the app after
          it. Paid: completed a checkout within 30 days of it.
        </p>
        <div class="-mx-4 sm:-mx-6 overflow-x-auto">
          <table class="min-w-full text-sm">
            <thead>
              <tr class="text-xs text-neutral-muted">
                <th scope="col" class="px-4 sm:px-6 py-2 text-left font-medium">Segment</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Sent</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Delivered</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Came back</th>
                <th scope="col" class="px-4 sm:px-6 py-2 text-right font-medium">Paid in 30 days</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in report.recoveryFunnel" :key="row.segment" class="border-t border-neutral-border">
                <th scope="row" class="px-4 sm:px-6 py-2 text-left font-normal text-brand-charcoal">{{ row.label }}</th>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.sent.toLocaleString() }}</td>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.delivered.toLocaleString() }}</td>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.cameBack.toLocaleString() }}</td>
                <td class="px-4 sm:px-6 py-2 text-right tabular-nums">{{ row.paid30d.toLocaleString() }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Campaigns and A/B variants
        </h2>
        <p class="text-sm text-neutral-body mb-2">
          Job-seeker outreach per campaign and subject-line variant. Sent and delivered count emails; replies,
          positive replies, signups and paid count people, from their first email in that campaign and variant.
        </p>
        <p class="text-sm text-neutral-body mb-5">
          Wait until each variant has about 100 sends before comparing them: below that, differences are
          mostly chance. Nothing here picks a winner; that's a decision for a person.
        </p>
        <div class="-mx-4 sm:-mx-6 overflow-x-auto">
          <table class="min-w-full text-sm">
            <thead>
              <tr class="text-xs text-neutral-muted">
                <th scope="col" class="px-4 sm:px-6 py-2 text-left font-medium">Campaign</th>
                <th scope="col" class="px-2 py-2 text-left font-medium">Variant</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Sent</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Delivered</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Replies</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Positive</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Signups</th>
                <th scope="col" class="px-4 sm:px-6 py-2 text-right font-medium">Paid</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in report.campaignVariants" :key="`${row.campaign}|${row.variant}`" class="border-t border-neutral-border">
                <th scope="row" class="px-4 sm:px-6 py-2 text-left font-normal text-brand-charcoal">
                  {{ row.name }}<span v-if="row.locked" class="ml-2 text-xs text-neutral-muted">(locked)</span>
                </th>
                <td class="px-2 py-2 text-left uppercase">{{ row.variant ?? '-' }}</td>
                <td class="px-2 py-2 text-right tabular-nums">
                  {{ row.sent.toLocaleString() }}<span v-if="row.sent > 0 && row.sent < 100" class="ml-1 text-xs text-neutral-muted">(too few)</span>
                </td>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.delivered.toLocaleString() }}</td>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.replies.toLocaleString() }}</td>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.positiveReplies.toLocaleString() }}</td>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.signups.toLocaleString() }}</td>
                <td class="px-4 sm:px-6 py-2 text-right tabular-nums">{{ row.paid.toLocaleString() }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Reverse recruiting
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Job shortlists sent to approved job seekers. Each step is its own all-time count, not a
          cohort. Only ready shortlists (3-5 open jobs) are sent.
        </p>
        <table class="w-full text-sm">
          <tbody>
            <tr v-for="row in reverseRecruitingRows" :key="row.label" class="border-t border-neutral-border first:border-t-0">
              <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal">{{ row.label }}</th>
              <td class="py-2 pr-4 text-right tabular-nums font-medium text-brand-charcoal">{{ row.value.toLocaleString() }}</td>
              <td class="py-2 text-xs text-neutral-muted">{{ row.hint }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Job alerts
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Public /job-alerts subscribers (double opt-in). All-time counts. Sending is off until
          growth_settings.job_alerts_auto_send is on and the template is approved.
        </p>
        <table class="w-full text-sm">
          <tbody>
            <tr v-for="row in jobAlertRows" :key="row.label" class="border-t border-neutral-border first:border-t-0">
              <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal">{{ row.label }}</th>
              <td class="py-2 pr-4 text-right tabular-nums font-medium text-brand-charcoal">{{ row.value.toLocaleString() }}</td>
              <td class="py-2 text-xs text-neutral-muted">{{ row.hint }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Free tools
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Interview check, job search health check and JD decoder. All-time counts. Emails = full results
          unlocked; signups = utm_source of the tool or the same email; paid = active subscription now.
        </p>
        <div class="-mx-4 sm:-mx-6 overflow-x-auto">
          <table class="min-w-full text-sm">
            <thead>
              <tr class="text-xs text-neutral-muted">
                <th scope="col" class="px-4 sm:px-6 py-2 text-left font-medium">Tool</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Started</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Completed</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Emails</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Opt-ins</th>
                <th scope="col" class="px-2 py-2 text-right font-medium">Signups</th>
                <th scope="col" class="px-4 sm:px-6 py-2 text-right font-medium">Paid</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in report.freeTools" :key="row.tool" class="border-t border-neutral-border">
                <th scope="row" class="px-4 sm:px-6 py-2 text-left font-normal text-brand-charcoal">{{ FREE_TOOL_LABELS[row.tool] }}</th>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.started.toLocaleString() }}</td>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.completed.toLocaleString() }}</td>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.emails.toLocaleString() }}</td>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.marketingOptIns.toLocaleString() }}</td>
                <td class="px-2 py-2 text-right tabular-nums">{{ row.signups.toLocaleString() }}</td>
                <td class="px-4 sm:px-6 py-2 text-right tabular-nums">{{ row.paid.toLocaleString() }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Referrals
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          People who signed up through a referral link (/r/CODE), by who shared it. All-time counts.
          A reward becomes eligible 30 days after the first payment with no refund or cancellation,
          and only once a reward amount is set; approve it on
          <router-link to="/admin/referrals" class="text-brand-primary hover:underline">Referrals</router-link>.
        </p>
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-xs text-neutral-muted">
                <th scope="col" class="py-2 pr-4 font-medium">Metric</th>
                <th scope="col" class="py-2 pr-4 text-right font-medium">Users</th>
                <th scope="col" class="py-2 pr-4 text-right font-medium">Ambassadors</th>
                <th scope="col" class="py-2 font-medium"><span class="sr-only">Notes</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in referralRows" :key="row.label" class="border-t border-neutral-border">
                <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal">{{ row.label }}</th>
                <td class="py-2 pr-4 text-right tabular-nums font-medium text-brand-charcoal">{{ row.user.toLocaleString() }}</td>
                <td class="py-2 pr-4 text-right tabular-nums font-medium text-brand-charcoal">{{ row.ambassador.toLocaleString() }}</td>
                <td class="py-2 text-xs text-neutral-muted">{{ row.hint }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          B2B pipeline
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Institutional leads by sales stage, now. Proposals sent counts leads that ever reached that stage;
          won seats are seats on active licenses. Move leads on
          <router-link to="/admin/institutional-leads" class="text-brand-primary hover:underline">Institutional Leads</router-link>.
        </p>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-5">
          <StatTile label="Proposals sent" :value="report.b2bPipeline.proposalsSent" />
          <StatTile label="Won seats" :value="report.b2bPipeline.wonSeats" />
          <StatTile label="WARN employers with sponsorship history" :value="report.b2bPipeline.realSponsorWarnLeads" />
        </div>
        <table class="w-full text-sm">
          <tbody>
            <tr v-for="row in b2bStageRows" :key="row.stage" class="border-t border-neutral-border first:border-t-0">
              <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal capitalize">{{ row.label }}</th>
              <td class="py-2 pr-4 text-right tabular-nums font-medium text-brand-charcoal">{{ row.value.toLocaleString() }}</td>
              <td class="py-2 text-xs text-neutral-muted">{{ row.hint }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Organic: SEO, QR and widget
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          SEO page views come from the static pages' beacon (bots skipped). Signups are first touch by
          utm_source; SEO also counts signups that landed on an SEO page without a utm tag. Page detail is on
          <router-link to="/admin/seo-performance" class="text-brand-primary hover:underline">SEO Performance</router-link>.
        </p>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-5">
          <StatTile label="SEO page views, 30 days" :value="report.organic.seoViews30d" />
          <StatTile label="SEO page views, all time" :value="report.organic.seoViewsTotal" />
          <StatTile
            v-for="row in report.organic.signupsBySource"
            :key="row.source"
            :label="`${row.source.toUpperCase()} signups (30 days: ${row.last30d})`"
            :value="row.total"
          />
        </div>
        <div class="grid gap-6 sm:grid-cols-2">
          <table class="w-full text-sm">
            <caption class="text-left text-xs font-semibold text-neutral-muted mb-2">QR campaigns (scans are indicative)</caption>
            <thead>
              <tr class="text-xs text-neutral-muted">
                <th scope="col" class="py-1 pr-4 text-left font-medium">Campaign</th>
                <th scope="col" class="py-1 pr-4 text-right font-medium">Scans (30d)</th>
                <th scope="col" class="py-1 text-right font-medium">Signups</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in report.organic.qrCampaigns" :key="row.campaign" class="border-t border-neutral-border">
                <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal">{{ row.campaign }}</th>
                <td class="py-2 pr-4 text-right tabular-nums">{{ row.scans.toLocaleString() }} ({{ row.scans30d.toLocaleString() }})</td>
                <td class="py-2 text-right tabular-nums">{{ row.signups.toLocaleString() }}</td>
              </tr>
              <tr v-if="!report.organic.qrCampaigns.length"><td colspan="3" class="py-2 text-neutral-muted">No scans yet.</td></tr>
            </tbody>
          </table>
          <table class="w-full text-sm">
            <caption class="text-left text-xs font-semibold text-neutral-muted mb-2">Top SEO pages, 30 days</caption>
            <tbody>
              <tr v-for="row in report.organic.seoTopPages30d" :key="row.urlPath" class="border-t border-neutral-border first:border-t-0">
                <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal break-all">{{ row.urlPath }}</th>
                <td class="py-2 text-right tabular-nums">{{ row.views.toLocaleString() }}</td>
              </tr>
              <tr v-if="!report.organic.seoTopPages30d.length"><td class="py-2 text-neutral-muted">No views in the last 30 days.</td></tr>
            </tbody>
          </table>
        </div>
        <p v-if="report.organic.widgetHosts.length" class="text-xs text-neutral-muted mt-4">
          Widget signups by site:
          {{ report.organic.widgetHosts.map((h) => `${h.host} ${h.signups}`).join(', ') }}
        </p>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Sales calls
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Completed calls with a known person, then a meeting or demo within 14 days (organizations reaching the
          meeting stage or later) and payment within 30 days (a completed checkout, or the organization won).
          Totals: {{ report.callFunnel.totals.calls.toLocaleString() }} calls,
          {{ report.callFunnel.totals.meetings.toLocaleString() }} meetings, {{ report.callFunnel.totals.paid.toLocaleString() }} paid.
        </p>
        <div class="grid lg:grid-cols-3 gap-6">
          <table v-for="group in callFunnelGroups" :key="group.title" class="w-full text-sm">
            <caption class="text-left text-xs font-medium text-neutral-muted mb-2">{{ group.title }}</caption>
            <thead>
              <tr class="text-xs text-neutral-muted text-left">
                <th scope="col" class="pb-1 font-medium"><span class="sr-only">{{ group.title }}</span></th>
                <th scope="col" class="pb-1 font-medium text-right">Calls</th>
                <th scope="col" class="pb-1 font-medium text-right">Meeting</th>
                <th scope="col" class="pb-1 font-medium text-right">Paid</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="!group.rows.length"><td colspan="4" class="py-2 text-neutral-muted">No calls yet.</td></tr>
              <tr v-for="row in group.rows" :key="row.key" class="border-t border-neutral-border">
                <th scope="row" class="py-1.5 pr-2 text-left font-normal text-brand-charcoal">{{ row.key.replace(/_/g, ' ') }}</th>
                <td class="py-1.5 text-right tabular-nums">{{ row.calls }}</td>
                <td class="py-1.5 text-right tabular-nums">{{ row.meetings }}</td>
                <td class="py-1.5 text-right tabular-nums">{{ row.paid }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Resume Reality Check
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          The free public check at /resume-check. All-time counts, not a cohort. Signups are accounts tagged
          utm_source resume_check or using an email captured by a check.
        </p>
        <table class="w-full text-sm">
          <tbody>
            <tr v-for="row in resumeCheckRows" :key="row.label" class="border-t border-neutral-border first:border-t-0">
              <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal">{{ row.label }}</th>
              <td class="py-2 pr-4 text-right tabular-nums font-medium text-brand-charcoal">{{ row.value.toLocaleString() }}</td>
              <td class="py-2 text-xs text-neutral-muted">{{ row.hint }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Closed jobs
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Apply links checked in the background, by each job's latest check. Hiding closed jobs
          from feeds is <strong>{{ report.closedJobs.hidingOn ? 'on' : 'off' }}</strong>
          (growth_settings.hide_closed_jobs).
        </p>
        <table class="w-full text-sm">
          <tbody>
            <tr v-for="row in closedJobRows" :key="row.label" class="border-t border-neutral-border first:border-t-0">
              <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal">{{ row.label }}</th>
              <td class="py-2 pr-4 text-right tabular-nums font-medium text-brand-charcoal">{{ row.value.toLocaleString() }}</td>
              <td class="py-2 text-xs text-neutral-muted">{{ row.hint }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Cancellations
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          From Stripe, recorded since 2026-11-23. {{ report.cancellations.churn30d.canceledNoDate.toLocaleString() }}
          earlier cancellations have no date or reason.
        </p>
        <table class="w-full text-sm">
          <tbody>
            <tr v-for="row in cancellationRows" :key="row.label" class="border-t border-neutral-border first:border-t-0">
              <th scope="row" class="py-2 pr-4 text-left font-normal text-brand-charcoal">{{ row.label }}</th>
              <td class="py-2 pr-4 text-right tabular-nums font-medium text-brand-charcoal">{{ row.value.toLocaleString() }}</td>
              <td class="py-2 text-xs text-neutral-muted">{{ row.hint }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <!-- Acquisition (institutional outbound) -->
      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Acquisition (institutional)
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Outbound B2B lead generation — discovery volume, not work-in-progress. Full pipeline on
          <router-link to="/admin/institutional-leads" class="text-brand-primary hover:underline">
            Institutional Leads
          </router-link>.
        </p>
        <dl class="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
          <StatTile
            label="Leads discovered"
            :value="report.acquisition.totalLeads"
            hint="all sources, any status"
          />
          <StatTile
            label="Qualified organizations"
            :value="report.acquisition.qualifiedOrganizations"
            hint="opportunity score ≥ 50"
          />
          <StatTile
            label="Emails sent"
            :value="report.acquisition.emailsSent"
            hint="outbound send log, not failed or blocked"
          />
          <StatTile
            label="Replies"
            :value="report.funnel.replies"
            :hint="`${report.funnel.positiveReplies} positive`"
          />
        </dl>

        <p class="text-xs font-medium text-neutral-muted mb-3">
          Leads discovered by source
        </p>
        <HorizontalBarChart
          v-if="leadsBySourceRows.length > 0"
          :rows="leadsBySourceRows"
        />
        <ChartEmptyState v-else message="No leads discovered yet." />

        <p class="text-xs text-neutral-muted mt-5 pt-4 border-t border-neutral-border">
          {{ report.acquisition.emailsSent.toLocaleString() }} of
          {{ report.acquisition.totalLeads.toLocaleString() }} discovered leads have been emailed so far
          ({{ formatPct(emailSendRate) }}) — the rest are undiscovered work, not yet contacted. Calls booked:
          not tracked anywhere.
        </p>
      </section>

      <!-- B2C -->
      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          B2C
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Consumer signups and conversion. Per-channel breakdown on
          <router-link to="/admin/acquisition-channels" class="text-brand-primary hover:underline">
            Acquisition Channels
          </router-link>; per-user detail on
          <router-link to="/admin/user-lifecycle" class="text-brand-primary hover:underline">
            User Report
          </router-link>.
        </p>
        <dl class="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
          <StatTile
            label="New — last 24h"
            :value="report.b2c.newSignups.last24h"
            hint="registrations by created_at"
          />
          <StatTile
            label="New — last 7d"
            :value="report.b2c.newSignups.last7d"
            hint="registrations by created_at"
          />
          <StatTile
            label="Conversion rate"
            :value="formatPct(report.b2c.conversionRate)"
            hint="active paid ÷ confirmed registrations"
          />
          <StatTile
            label="New paid (by date)"
            not-tracked
            hint="no subscription start timestamp"
          />
        </dl>
        <p class="text-xs text-neutral-muted mb-6 -mt-3">
          Visitors / pre-signup analytics: not captured.
        </p>

        <p class="text-xs font-medium text-neutral-muted mb-3">
          Conversion pipeline: registrations → activated → paid
        </p>
        <HorizontalBarChart :rows="b2cFunnelRows" :max-value="report.b2c.totalSignups" />
      </section>

      <!-- Institutional -->
      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Institutional
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          Pipeline health and conversion from lead to paying org.
        </p>
        <dl class="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-6">
          <StatTile
            label="Active opportunities"
            :value="report.institutional.activeOpportunities"
            hint="discovered, not dead/bounced — not the same as worked (see Acquisition above)"
          />
          <StatTile
            label="Trial organizations"
            :value="report.institutional.trialOrganizations"
            hint="active trial grant, not expired"
          />
          <StatTile
            label="Closed accounts"
            :value="report.institutional.closedAccounts"
            hint="paid subscriber referred by a lead"
          />
        </dl>

        <p class="text-xs font-medium text-neutral-muted mb-3">
          Proposed seats by recommended package (active leads) — scope estimate, not a dollar pipeline
          value: no per-seat pricing exists yet
        </p>
        <HorizontalBarChart
          v-if="seatPipelineRows.length > 0"
          :rows="seatPipelineRows"
        />
        <ChartEmptyState v-else message="No recommended-package data on active leads yet." />
      </section>

      <!-- Revenue -->
      <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
          Revenue
        </h2>
        <p class="text-sm text-neutral-body mb-5">
          From real subscriptions/subscription_product — active (paying) subscriptions only.
        </p>
        <dl class="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
          <StatTile label="New MRR" :value="formatCents(report.revenue.mrrCents)" />
          <StatTile
            label="Annual revenue"
            :value="formatCents(report.revenue.annualizedRevenueCents)"
            hint="annualized MRR, not invoiced total"
          />
          <StatTile
            label="Bulk-license revenue"
            not-tracked
            hint="no bulk licensing built yet"
          />
          <StatTile
            label="Recovered revenue"
            not-tracked
            hint="no revenue amounts; see Recovery emails for paid within 30 days"
          />
        </dl>
        <p class="text-xs text-neutral-muted pt-4 border-t border-neutral-border">
          Churn: {{ report.revenue.churnedCount }} churned users ({{ formatPct(report.revenue.churnRate) }} of all
          signups) — canceled-only subscription, same definition as the "Churned" category on
          <router-link to="/admin/user-lifecycle" class="text-brand-primary hover:underline">
            User Report
          </router-link>.
        </p>
      </section>
    </div>

    <div class="mt-8">
      <router-link
        to="/admin/dashboard"
        class="inline-flex items-center justify-center rounded-lg border border-neutral-border px-4 py-2 text-sm font-medium text-brand-charcoal hover:bg-neutral-bg"
      >
        Back to admin
      </router-link>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { adminAPI, b2cFunnelChartRows, INSTITUTIONAL_STAGES, leadsBySourceChartRows, type GrowthDashboardReport } from '@/lib/admin'
import StatTile from '@/components/GrowthStatTile.vue'
import HorizontalBarChart from '@/components/HorizontalBarChart.vue'
import ChartEmptyState from '@/components/ChartEmptyState.vue'

// Ordinal ramp, light -> dark, single hue (brand.primary #2F6ECC) - validated with
// scripts/validate_palette.js --ordinal (dataviz skill): monotone lightness, all
// adjacent steps clear the CVD floor, light end clears the surface-contrast floor.
const ORDINAL_RAMP = ['#8FB8E8', '#5B8FDB', '#2F6ECC', '#1F4E99']
// Matches OPPORTUNITY_BUCKETS in scripts/college-scorecard-connector.mjs / warn-connector.mjs.
const SEAT_PACKAGE_ORDER = ['25 seats', '25-100 seats', '100-500 seats', '500-1000 seats']

const loading = ref(false)
const loadError = ref<string | null>(null)
const report = ref<GrowthDashboardReport | null>(null)

const emailSendRate = computed(() => {
  if (!report.value || report.value.acquisition.totalLeads === 0) return 0
  return report.value.acquisition.emailsSent / report.value.acquisition.totalLeads
})

const sendSafetyRows = computed(() => {
  if (!report.value) return []
  const { outreach, recovery } = report.value.sendSafety7d
  return [
    { label: 'Outreach', ...outreach },
    { label: 'Recovery', ...recovery },
  ]
})

const segmentRows = computed(() => {
  const s = report.value?.segments
  if (!s) return []
  return [
    { label: 'Registered', value: s.registered, hint: 'signed-up users' },
    { label: 'Email confirmed', value: s.confirmed, hint: '' },
    { label: 'Email not confirmed', value: s.unconfirmed, hint: '' },
    { label: 'Confirmed, not onboarded', value: s.confirmedNotOnboarded, hint: '' },
    { label: 'Resume uploaded', value: s.resumeUploaded, hint: '' },
    { label: 'Onboarded, no resume', value: s.onboardedNoResume, hint: '' },
    { label: 'Inactive 30 days', value: s.inactive30d, hint: 'onboarded; overstated before 2026-10-16 (no activity data)' },
    { label: 'Abandoned checkout', value: s.abandonedCheckoutProxy, hint: 'proxy: started checkout, no subscription; no date' },
    { label: 'Active paid', value: s.activePaid, hint: '' },
    { label: 'Trialing', value: s.trialing, hint: 'not yet paid' },
    { label: 'Past due', value: s.pastDue, hint: '' },
    { label: 'Cancelled', value: s.cancelled, hint: 'no active or trial subscription left' },
    { label: 'Sponsored seats', value: s.sponsoredSeats, hint: 'trial grant or university license' },
  ]
})

const funnelRows = computed(() => {
  const f = report.value?.funnel
  if (!f) return []
  return [
    { label: 'Leads discovered', value: f.leadsDiscovered, hint: `${f.institutionalLeads} organizations + ${f.prospects} people` },
    { label: 'Prospects reviewed', value: f.prospectsReviewed, hint: 'approved or rejected in /admin/prospects' },
    { label: 'Prospects approved', value: f.prospectsApproved, hint: '' },
    { label: 'Outbound sent', value: f.outboundSent, hint: 'handed to Mailtrap' },
    { label: 'Delivered', value: f.outboundDelivered, hint: 'Mailtrap delivery event' },
    { label: 'Replies', value: f.replies, hint: 'all inbound replies' },
    { label: 'Positive replies', value: f.positiveReplies, hint: 'Interested, Meeting requested, More information' },
    { label: 'Signups from outbound', value: f.outboundSignups, hint: 'utm_source email_outbound, or matched to a lead' },
    { label: 'Paid from outbound', value: f.outboundPaid, hint: 'active subscription' },
  ]
})

const resumeCheckRows = computed(() => {
  const r = report.value?.resumeCheck
  if (!r) return []
  return [
    { label: 'Checks started', value: r.started, hint: `${r.started30d} in the last 30 days` },
    { label: 'Completed', value: r.completed, hint: `${r.failed} failed (unreadable file or AI unavailable)` },
    { label: 'Emails captured', value: r.emailsCaptured, hint: `${r.marketingOptIns} opted in to marketing email` },
    { label: 'Signups', value: r.signups, hint: 'utm_source resume_check or a captured email' },
    { label: 'Paid', value: r.paid, hint: 'of those signups, active subscription now' },
  ]
})

const FREE_TOOL_LABELS: Record<GrowthDashboardReport['freeTools'][number]['tool'], string> = {
  interview_check: 'Interview check',
  health_check: 'Job search health check',
  jd_decoder: 'JD decoder',
}

const reverseRecruitingRows = computed(() => {
  const r = report.value?.reverseRecruiting
  if (!r) return []
  return [
    { label: 'Shortlists built', value: r.built, hint: `${r.ready} ready, ${r.tooFew} too few jobs` },
    { label: 'Viewed', value: r.viewed, hint: 'shortlists opened at least once' },
    { label: 'Clicked', value: r.clicked, hint: `shortlists with an Apply click (${r.clicks} clicks)` },
    { label: 'Signups', value: r.signups, hint: 'utm_campaign reverse_recruiting' },
  ]
})

const jobAlertRows = computed(() => {
  const j = report.value?.jobAlerts
  if (!j) return []
  return [
    { label: 'Active subscribers', value: j.active, hint: `${j.pending} pending confirmation, ${j.unsubscribed} unsubscribed` },
    { label: 'Alerts sent', value: j.alertsSent, hint: `${j.jobsSent} jobs in total` },
    { label: 'Apply clicks', value: j.clicks, hint: 'tracked through the shortlist click link' },
    { label: 'Signups', value: j.signups, hint: 'same email as a subscriber, or utm_source job_alerts' },
    { label: 'Paid', value: j.paid, hint: 'completed checkout after subscribing' },
  ]
})

const b2bStageRows = computed(() => {
  const p = report.value?.b2bPipeline
  if (!p) return []
  const lost = Object.entries(p.lostByReason).map(([r, n]) => `${r.replace(/_/g, ' ')} ${n}`).join(', ')
  return INSTITUTIONAL_STAGES.map((stage) => ({
    stage,
    label: stage.replace(/_/g, ' '),
    value: p.byStage[stage] ?? 0,
    hint: stage === 'lost' && lost ? lost : '',
  }))
})

const referralRows = computed(() => {
  const list = report.value?.referrals
  if (!list) return []
  const user = list.find((r) => r.kind === 'user')
  const amb = list.find((r) => r.kind === 'ambassador')
  if (!user || !amb) return []
  const amountHint = (set: boolean) => (set ? 'set' : 'not set')
  return [
    { label: 'Link clicks', user: user.clicks, ambassador: amb.clicks, hint: 'visits to /r/CODE; indicative only' },
    { label: 'Signups', user: user.signups, ambassador: amb.signups, hint: 'excludes self-referrals' },
    { label: 'Paid', user: user.paid, ambassador: amb.paid, hint: 'first paid invoice' },
    { label: 'Cancelled', user: user.cancelled, ambassador: amb.cancelled, hint: 'subscription ended' },
    { label: 'Rejected as self-referral', user: user.rejectedSelf, ambassador: amb.rejectedSelf, hint: 'same person, email, Stripe customer or card' },
    {
      label: 'Eligible rewards',
      user: user.eligible,
      ambassador: amb.eligible,
      hint: `waiting for approval; reward amount: users ${amountHint(user.rewardAmountSet)}, ambassadors ${amountHint(amb.rewardAmountSet)}`,
    },
    { label: 'Approved rewards', user: user.approved, ambassador: amb.approved, hint: 'paid out by hand' },
  ]
})

const callFunnelGroups = computed(() => {
  const f = report.value?.callFunnel
  if (!f) return []
  return [
    { title: 'By rep', rows: f.byRep },
    { title: 'By audience', rows: f.byAudience },
    { title: 'By objection', rows: f.byObjection },
  ]
})

const closedJobRows = computed(() => {
  const c = report.value?.closedJobs
  if (!c) return []
  return [
    { label: 'Jobs checked', value: c.checked, hint: 'at least one check' },
    { label: 'Open', value: c.open, hint: 'latest check open or likely open' },
    { label: 'Closed', value: c.closed, hint: 'platform said closed, or two page checks 20+ hours apart' },
    { label: 'Confirming', value: c.confirming, hint: 'one page check said closed; waiting for a second' },
    { label: 'Unverified', value: c.unverified, hint: 'never counts as closed' },
    ...c.closedByHost.map((h) => ({ label: `Closed: ${h.host}`, value: h.count, hint: 'by apply-link host' })),
    {
      label: c.hidingOn ? "Hidden from users' feeds" : "Would be hidden from users' feeds",
      value: c.wouldHideUsers,
      hint: `${c.wouldHideMatches.toLocaleString()} matches`,
    },
  ]
})

const cancellationRows = computed(() => {
  const c = report.value?.cancellations
  if (!c) return []
  return [
    { label: 'Canceled, last 30 days', value: c.churn30d.canceled, hint: 'cancellation requested in the last 30 days' },
    { label: 'Ended', value: c.churn30d.ended, hint: 'of those, subscription already ended' },
    { label: 'Ending at period end', value: c.churn30d.pendingPeriodEnd, hint: 'of those, still running until period end' },
    ...c.byFeedback.map((f) => ({
      label: `Reason: ${f.feedback === 'none' ? 'no feedback' : f.feedback.replace(/_/g, ' ')}`,
      value: f.count,
      hint: 'all time, Stripe portal feedback',
    })),
  ]
})

const leadsBySourceRows = computed(() => (report.value ? leadsBySourceChartRows(report.value) : []))

const b2cFunnelRows = computed(() => (report.value ? b2cFunnelChartRows(report.value) : []))

const seatPipelineRows = computed(() => {
  if (!report.value) return []
  const byPackage = new Map(report.value.institutional.seatPipelineByPackage.map((r) => [r.recommendedPackage, r.leadCount]))
  const rows = SEAT_PACKAGE_ORDER.filter((pkg) => byPackage.has(pkg)).map((pkg, i) => ({
    label: pkg,
    value: byPackage.get(pkg) ?? 0,
    colorHex: ORDINAL_RAMP[i] ?? ORDINAL_RAMP[ORDINAL_RAMP.length - 1],
  }))
  // Defensive: any package label outside the known tier order (shouldn't happen given
  // the connectors' fixed bucket list) still shows, just without the ordinal color story.
  const known = new Set(SEAT_PACKAGE_ORDER)
  for (const [pkg, count] of byPackage) {
    if (!known.has(pkg)) rows.push({ label: pkg, value: count, colorHex: '#9CA3AF' })
  }
  return rows
})

/** Two decimals, so the 0.1% complaint limit is readable. */
function formatRate(rate: number): string {
  return `${(rate * 100).toFixed(2)}%`
}

function formatPct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

async function loadReport() {
  loading.value = true
  loadError.value = null
  try {
    const { data, error } = await adminAPI.getGrowthDashboardReport()
    if (error) {
      loadError.value = error.message
      return
    }
    if (!data) {
      loadError.value = 'No data returned from server.'
      return
    }
    report.value = data
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Failed to load report'
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void loadReport()
})
</script>
