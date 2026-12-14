<template>
  <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
    <header class="mb-8">
      <h1 class="text-2xl sm:text-3xl font-heading font-semibold text-brand-charcoal mb-2">
        Admin Dashboard
      </h1>
    </header>

    <section class="mb-8 rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
      <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
        Daily summary
      </h2>
      <p class="text-sm text-neutral-body mb-4">
        Plain-language read of the growth numbers — generated from the live report only, no
        outside data. Anything it can't back with a real figure it says so.
      </p>

      <p v-if="summaryLoading" class="text-sm text-neutral-body">
        <font-awesome-icon :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
        Generating…
      </p>
      <p
        v-else-if="summaryError"
        class="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-3"
      >
        {{ summaryError }}
      </p>
      <div v-else-if="summaryParagraphs.length" class="space-y-3 text-sm text-brand-charcoal">
        <p v-for="(para, i) in summaryParagraphs" :key="i">
          <template v-for="(seg, j) in para" :key="j">
            <strong v-if="seg.bold">{{ seg.text }}</strong>
            <template v-else>{{ seg.text }}</template>
          </template>
        </p>
      </div>
    </section>

    <section
      v-if="glance"
      class="mb-8 grid grid-cols-2 lg:grid-cols-4 gap-4"
    >
      <router-link
        to="/admin/institutional-leads"
        class="rounded-2xl border border-neutral-border bg-white/60 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-5 py-4 block"
      >
        <GrowthStatTile
          label="Leads discovered"
          :value="glance.acquisition.totalLeads.toLocaleString()"
          :icon="['fas', 'arrow-up-right-dots']"
          :meter-pct="qualifiedRate"
          :meter-caption="qualifiedCaption"
        />
      </router-link>
      <router-link
        to="/admin/institutional-leads"
        class="rounded-2xl border border-neutral-border bg-white/60 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-5 py-4 block"
      >
        <GrowthStatTile
          label="Emails sent"
          :value="glance.acquisition.emailsSent.toLocaleString()"
          :icon="['fas', 'paper-plane']"
          :meter-pct="contactRate"
          :meter-caption="contactCaption"
        />
      </router-link>
      <router-link
        to="/admin/user-lifecycle"
        class="rounded-2xl border border-neutral-border bg-white/60 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-5 py-4 block"
      >
        <GrowthStatTile
          label="Paid subscribers"
          :value="glance.b2c.paidSubscribers.toLocaleString()"
          :icon="['fas', 'crown']"
          :meter-pct="conversionRate"
          :meter-caption="conversionCaption"
        />
      </router-link>
      <router-link
        to="/admin/growth-dashboard"
        class="rounded-2xl border border-neutral-border bg-white/60 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-5 py-4 block"
      >
        <GrowthStatTile
          label="New MRR"
          :value="formatCents(glance.revenue.mrrCents)"
          :icon="['fas', 'sack-dollar']"
        />
      </router-link>
    </section>
    <p
      v-else-if="glanceError"
      class="mb-8 text-xs text-neutral-muted"
    >
      Growth summary unavailable right now.
    </p>

    <section
      v-if="glance"
      class="mb-8 grid gap-4 sm:gap-6 lg:grid-cols-2"
    >
      <div class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-xs font-medium uppercase tracking-wide text-neutral-muted">
            Leads discovered by source
          </h2>
          <router-link
            to="/admin/growth-dashboard"
            class="text-xs text-brand-primary hover:underline whitespace-nowrap"
          >
            Full detail →
          </router-link>
        </div>
        <HorizontalBarChart
          v-if="leadsBySourceRows.length > 0"
          :rows="leadsBySourceRows"
        />
        <ChartEmptyState v-else message="No leads discovered yet." />
      </div>

      <div class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-xs font-medium uppercase tracking-wide text-neutral-muted">
            Registrations → activated → paid
          </h2>
          <router-link
            to="/admin/growth-dashboard"
            class="text-xs text-brand-primary hover:underline whitespace-nowrap"
          >
            Full detail →
          </router-link>
        </div>
        <HorizontalBarChart :rows="b2cFunnelRows" :max-value="glance.b2c.totalSignups" />
      </div>
    </section>

    <section class="mb-8 rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
      <div class="flex items-center justify-between mb-4">
        <h2 class="text-xs font-medium uppercase tracking-wide text-neutral-muted">
          Recent institutional leads
        </h2>
        <router-link
          to="/admin/institutional-leads"
          class="text-xs text-brand-primary hover:underline whitespace-nowrap"
        >
          View all →
        </router-link>
      </div>

      <div class="-mx-6 overflow-x-auto">
        <table class="min-w-full divide-y divide-neutral-border text-sm">
          <thead class="bg-neutral-bg">
            <tr>
              <th class="px-6 py-2.5 text-left font-medium text-neutral-muted">
                Organization
              </th>
              <th class="px-6 py-2.5 text-left font-medium text-neutral-muted">
                Category
              </th>
              <th class="px-6 py-2.5 text-left font-medium text-neutral-muted">
                Score
              </th>
              <th class="px-6 py-2.5 text-left font-medium text-neutral-muted">
                Stage
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-neutral-border">
            <tr
              v-for="lead in recentLeads"
              :key="lead.id"
            >
              <td class="px-6 py-2.5 text-brand-charcoal font-medium">
                {{ lead.organization_name }}
              </td>
              <td class="px-6 py-2.5 text-neutral-body">
                {{ lead.category }}
              </td>
              <td class="px-6 py-2.5 text-neutral-body">
                {{ lead.opportunity_score ?? '—' }}
              </td>
              <td class="px-6 py-2.5">
                <span
                  class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium"
                  :class="institutionalLeadStageBadgeClass(lead.stage)"
                >
                  {{ lead.stage }}
                </span>
              </td>
            </tr>
            <tr v-if="!recentLeadsLoading && recentLeads.length === 0">
              <td
                colspan="4"
                class="px-6 py-6 text-center text-neutral-body"
              >
                No institutional leads yet.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <h2 class="text-xs font-medium uppercase tracking-wide text-neutral-muted mb-4">
      More admin tools
    </h2>
    <section class="grid gap-4 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
      <router-link
        v-if="isSuperAdmin"
        to="/admin/admin-management"
        class="group rounded-2xl border border-neutral-border bg-white/60 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Admin Management
        </h2>
        <p class="text-sm text-neutral-body">
          View users and manage who has admin access.
        </p>
      </router-link>

      <router-link
        to="/admin/employer-review"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Employer Review
        </h2>
        <p class="text-sm text-neutral-body">
          Approve, reject, or suspend employer accounts for Recruiter-Visible Mode.
        </p>
      </router-link>

      <router-link
        to="/admin/dashboard-banner"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Dashboard banner
        </h2>
        <p class="text-sm text-neutral-body">
          Schedule a temporary message on the user dashboard (maintenance, releases, etc.).
        </p>
      </router-link>

      <router-link
        to="/admin/announcements"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          System Announcements
        </h2>
        <p class="text-sm text-neutral-body">
          Write and send an update email to every subscribed user.
        </p>
      </router-link>

      <router-link
        to="/admin/job-matching-algorithm"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Job Matching Algorithm
        </h2>
        <p class="text-sm text-neutral-body">
          Configure and monitor the algorithm that powers job matches.
        </p>
      </router-link>

      <router-link
        to="/admin/test-emails"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Test emails
        </h2>
        <p class="text-sm text-neutral-body">
          Send sample transactional emails to a user for QA (job digests, subscription, announcements).
        </p>
      </router-link>

      <router-link
        to="/admin/settings"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          System Settings
        </h2>
        <p class="text-sm text-neutral-body">
          Global configuration: freemium usage counters and related toggles.
        </p>
      </router-link>

      <router-link
        to="/admin/user-lifecycle"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          User Report
        </h2>
        <p class="text-sm text-neutral-body">
          Onboarding, freemium, trials, active subscriptions, and churned users.
        </p>
      </router-link>

      <router-link
        to="/admin/seo-performance"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          SEO Page Performance
        </h2>
        <p class="text-sm text-neutral-body">
          Views, signups, and paying conversions for each static SEO page.
        </p>
      </router-link>

      <router-link
        to="/admin/prospects"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Prospect Review
        </h2>
        <p class="text-sm text-neutral-body">
          Review classified job-seeker prospects: approve, reject or mark do-not-contact.
        </p>
      </router-link>

      <router-link
        to="/admin/calls"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Calls
        </h2>
        <p class="text-sm text-neutral-body">
          Paste call notes to extract goals, needs, objections and next steps; match RingCentral calls to people.
        </p>
      </router-link>

      <router-link
        to="/admin/call-queue"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Call queue
        </h2>
        <p class="text-sm text-neutral-body">
          Who to call next and why, with an approved script for each person; start a call from here.
        </p>
      </router-link>

      <router-link
        to="/admin/email-approvals"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Email Approvals
        </h2>
        <p class="text-sm text-neutral-body">
          Preview and approve recovery and outreach email wording. Unapproved emails are held, not sent.
        </p>
      </router-link>

      <router-link
        to="/admin/referrals"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Referrals
        </h2>
        <p class="text-sm text-neutral-body">
          Approve or reject eligible referral rewards and ambassador applications. Payouts are made by hand.
        </p>
      </router-link>

      <router-link
        to="/admin/institutional-leads"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Institutional Leads
        </h2>
        <p class="text-sm text-neutral-body">
          View, filter, and manage the B2B/institutional sales pipeline.
        </p>
      </router-link>

      <router-link
        to="/admin/partners"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Partners
        </h2>
        <p class="text-sm text-neutral-body">
          University pilots and licenses: seats, student domains, staff access, and engagement.
        </p>
      </router-link>

      <router-link
        to="/admin/acquisition-channels"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Acquisition Channels
        </h2>
        <p class="text-sm text-neutral-body">
          Signups and paying conversions by first-touch channel (SEO, paid, direct).
        </p>
      </router-link>

      <router-link
        to="/admin/growth-dashboard"
        class="group rounded-2xl border border-neutral-border bg-white/40 hover:bg-white shadow-sm hover:shadow-md transition-all duration-150 px-6 py-5 block"
      >
        <h2 class="text-base font-heading font-semibold text-brand-charcoal mb-1">
          Growth Command Center
        </h2>
        <p class="text-sm text-neutral-body">
          Acquisition, B2C, institutional, and revenue metrics in one view — real numbers only.
        </p>
      </router-link>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { profileAPI } from '@/lib/profile'
import {
  adminAPI,
  b2cFunnelChartRows,
  institutionalLeadStageBadgeClass,
  leadsBySourceChartRows,
  type AdminInstitutionalLeadRow,
  type GrowthDashboardReport,
} from '@/lib/admin'
import GrowthStatTile from '@/components/GrowthStatTile.vue'
import HorizontalBarChart from '@/components/HorizontalBarChart.vue'
import ChartEmptyState from '@/components/ChartEmptyState.vue'

const isSuperAdmin = ref(false)
const glance = ref<GrowthDashboardReport | null>(null)
const glanceError = ref(false)
const recentLeads = ref<AdminInstitutionalLeadRow[]>([])
const recentLeadsLoading = ref(true)

const summaryLoading = ref(true)
const summaryError = ref<string | null>(null)
const summaryText = ref<string | null>(null)

// LLM returns bold-labelled sections like "**Users** ...". Split on blank lines into
// paragraphs, then on `**` into alternating normal/bold segments.
const summaryParagraphs = computed(() =>
  (summaryText.value ?? '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => p.split('**').map((text, idx) => ({ text, bold: idx % 2 === 1 }))),
)

const leadsBySourceRows = computed(() => (glance.value ? leadsBySourceChartRows(glance.value) : []))
const b2cFunnelRows = computed(() => (glance.value ? b2cFunnelChartRows(glance.value) : []))

function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

function formatPct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`
}

// Real proportions of a whole already in the report - never a fabricated trend
// (there's no historical/snapshot table to derive one from).
const qualifiedRate = computed(() => {
  if (!glance.value || glance.value.acquisition.totalLeads === 0) return 0
  return glance.value.acquisition.qualifiedOrganizations / glance.value.acquisition.totalLeads
})
const qualifiedCaption = computed(() => {
  if (!glance.value) return ''
  return `${formatPct(qualifiedRate.value)} qualified (score ≥ 50)`
})

const contactRate = computed(() => {
  if (!glance.value || glance.value.acquisition.totalLeads === 0) return 0
  return glance.value.acquisition.emailsSent / glance.value.acquisition.totalLeads
})
const contactCaption = computed(() => {
  if (!glance.value) return ''
  return `${formatPct(contactRate.value)} of discovered leads contacted`
})

const conversionRate = computed(() => glance.value?.b2c.conversionRate ?? 0)
const conversionCaption = computed(() => {
  if (!glance.value) return ''
  return `${formatPct(conversionRate.value)} of registrations converted`
})

async function loadSummary(data: GrowthDashboardReport) {
  summaryLoading.value = true
  summaryError.value = null
  summaryText.value = null
  try {
    const { summary, error } = await adminAPI.getGrowthSummary(data)
    if (error) {
      summaryError.value = error.message
      return
    }
    summaryText.value = summary
  } catch (err) {
    summaryError.value = err instanceof Error ? err.message : 'Failed to generate summary'
  } finally {
    summaryLoading.value = false
  }
}

onMounted(async () => {
  try {
    isSuperAdmin.value = await profileAPI.hasRole('super_admin')
  } catch (error) {
    console.error('Error checking super_admin role in AdminDashboard:', error)
    isSuperAdmin.value = false
  }

  const { data, error } = await adminAPI.getGrowthDashboardReport()
  if (error || !data) {
    glanceError.value = true
    summaryError.value = 'Growth report unavailable — no summary.'
    summaryLoading.value = false
  } else {
    glance.value = data
    void loadSummary(data)
  }

  try {
    const { data: leadsData } = await adminAPI.listInstitutionalLeads({
      sortBy: 'created_at',
      sortAscending: false,
      limit: 5,
    })
    recentLeads.value = leadsData?.leads ?? []
  } finally {
    recentLeadsLoading.value = false
  }
})
</script>

