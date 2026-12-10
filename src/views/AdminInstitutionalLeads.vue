<template>
  <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
    <header class="mb-8">
      <h1 class="text-2xl sm:text-3xl font-heading font-semibold text-brand-charcoal mb-2">
        Institutional Leads
      </h1>
      <p class="text-sm text-neutral-body max-w-2xl">
        The B2B/institutional sales pipeline: universities, employers, career partners, and
        workforce orgs, from both outbound connectors and inbound partner-page fills.
      </p>
    </header>

    <section
      v-if="counts"
      class="mb-6"
      aria-label="Leads per stage"
    >
      <div class="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
        <button
          v-for="s in INSTITUTIONAL_STAGES"
          :key="s"
          type="button"
          class="rounded-xl border px-3 py-2 text-left"
          :class="stageFilter === s ? 'border-brand-primary bg-brand-primary/5' : 'border-neutral-border bg-white'"
          :aria-pressed="stageFilter === s"
          @click="toggleStage(s)"
        >
          <div class="text-xs text-neutral-muted">
            {{ stageLabel(s) }}
          </div>
          <div class="text-lg font-semibold text-brand-charcoal">
            {{ counts.by_stage[s] ?? 0 }}
          </div>
        </button>
      </div>
      <p class="mt-2 text-xs text-neutral-muted">
        Proposals sent: {{ counts.proposals_sent }} · Won seats: {{ counts.won_seats }} ·
        WARN employers with a sponsorship history: {{ counts.real_sponsor_warn_leads }}
      </p>
    </section>

    <section class="bg-white rounded-2xl border border-neutral-border shadow-sm p-6 space-y-4">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div class="w-full sm:max-w-xs">
            <label
              for="search"
              class="block text-sm font-medium text-brand-charcoal mb-1"
            >
              Search by organization
            </label>
            <input
              id="search"
              v-model="search"
              type="search"
              class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm text-brand-charcoal placeholder-neutral-muted focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-brand-primary bg-white"
              placeholder="University of..."
              @keyup.enter="handleSearch"
            >
          </div>
          <div class="w-full sm:w-44">
            <label
              for="stage-filter"
              class="block text-sm font-medium text-brand-charcoal mb-1"
            >
              Stage
            </label>
            <select
              id="stage-filter"
              v-model="stageFilter"
              class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm text-brand-charcoal bg-white"
              @change="handleSearch"
            >
              <option value="">
                All
              </option>
              <option
                v-for="s in INSTITUTIONAL_STAGES"
                :key="s"
                :value="s"
              >
                {{ stageLabel(s) }}
              </option>
            </select>
          </div>
          <div class="w-full sm:w-44">
            <label
              for="category-filter"
              class="block text-sm font-medium text-brand-charcoal mb-1"
            >
              Category
            </label>
            <select
              id="category-filter"
              v-model="categoryFilter"
              class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm text-brand-charcoal bg-white"
              @change="handleSearch"
            >
              <option value="">
                All
              </option>
              <option
                v-for="c in CATEGORIES"
                :key="c"
                :value="c"
              >
                {{ c }}
              </option>
            </select>
          </div>
          <div class="w-full sm:w-44">
            <label
              for="source-filter"
              class="block text-sm font-medium text-brand-charcoal mb-1"
            >
              Source
            </label>
            <select
              id="source-filter"
              v-model="sourceFilter"
              class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm text-brand-charcoal bg-white"
              @change="handleSearch"
            >
              <option value="">
                All
              </option>
              <option
                v-for="s in SOURCES"
                :key="s"
                :value="s"
              >
                {{ s }}
              </option>
            </select>
          </div>
          <div class="w-full sm:w-40">
            <label
              for="has-contact-filter"
              class="block text-sm font-medium text-brand-charcoal mb-1"
            >
              Has contact
            </label>
            <select
              id="has-contact-filter"
              v-model="hasContactFilter"
              class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm text-brand-charcoal bg-white"
              @change="handleSearch"
            >
              <option value="">
                All
              </option>
              <option value="yes">
                Yes
              </option>
              <option value="no">
                No
              </option>
            </select>
          </div>
          <div class="w-full sm:w-56">
            <label
              for="sort-by"
              class="block text-sm font-medium text-brand-charcoal mb-1"
            >
              Sort by
            </label>
            <select
              id="sort-by"
              v-model="sortBy"
              class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm text-brand-charcoal bg-white"
              @change="handleSearch"
            >
              <option value="opportunity_score">
                Opportunity score (high to low)
              </option>
              <option value="created_at">
                Newest first
              </option>
            </select>
          </div>
        </div>
        <div class="flex items-end gap-3">
          <button
            type="button"
            class="btn-primary text-sm"
            :disabled="loading"
            @click="handleSearch"
          >
            {{ loading ? 'Searching…' : 'Search' }}
          </button>
          <p
            v-if="error"
            class="text-sm text-red-600"
          >
            {{ error }}
          </p>
        </div>
      </div>

      <div class="-mx-4 sm:-mx-6 lg:-mx-6 overflow-x-auto">
        <table class="min-w-full divide-y divide-neutral-border text-sm">
          <thead class="bg-neutral-bg">
            <tr>
              <th class="px-4 sm:px-6 py-3 text-left font-medium text-neutral-muted">
                Organization
              </th>
              <th class="px-4 sm:px-6 py-3 text-left font-medium text-neutral-muted">
                Category
              </th>
              <th class="px-4 sm:px-6 py-3 text-left font-medium text-neutral-muted">
                Score
              </th>
              <th class="px-4 sm:px-6 py-3 text-left font-medium text-neutral-muted">
                Stage
              </th>
              <th class="px-4 sm:px-6 py-3 text-left font-medium text-neutral-muted">
                Decision maker
              </th>
              <th class="px-4 sm:px-6 py-3 text-left font-medium text-neutral-muted">
                Contact
              </th>
              <th class="px-4 sm:px-6 py-3 text-left font-medium text-neutral-muted">
                Campaign
              </th>
              <th class="px-4 sm:px-6 py-3 text-right font-medium text-neutral-muted">
                Move stage
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-neutral-border">
            <tr
              v-for="lead in leads"
              :key="lead.id"
              :class="lead.status === 'bounced' ? 'bg-red-50/60' : undefined"
            >
              <td class="px-4 sm:px-6 py-3 align-top">
                <div class="font-medium text-brand-charcoal">
                  {{ lead.organization_name }}
                </div>
                <div class="text-xs text-neutral-muted">
                  {{ lead.source }}
                </div>
                <div
                  v-if="lead.sponsor_summary"
                  class="text-xs text-emerald-700 mt-1 max-w-[20rem]"
                >
                  {{ lead.sponsor_summary }}
                </div>
                <div class="flex gap-3">
                  <router-link
                    :to="`/admin/partner-dashboard/${lead.id}`"
                    class="text-xs text-brand-primary hover:underline"
                  >
                    Partner dashboard
                  </router-link>
                  <button
                    v-if="PROPOSAL_CATEGORIES.includes(lead.category)"
                    type="button"
                    class="text-xs text-brand-primary hover:underline disabled:opacity-50"
                    :disabled="proposalId === lead.id"
                    @click="downloadProposal(lead)"
                  >
                    <font-awesome-icon
                      v-if="proposalId === lead.id"
                      :icon="['fas', 'spinner']"
                      spin
                    />
                    Download proposal
                  </button>
                </div>
                <p
                  v-if="proposalError[lead.id]"
                  class="text-[11px] text-red-600 max-w-[20rem]"
                >
                  {{ proposalError[lead.id] }}
                  <router-link
                    to="/admin/email-approvals"
                    class="underline"
                  >Email Approvals</router-link>
                </p>
              </td>
              <td class="px-4 sm:px-6 py-3 align-top text-neutral-body">
                {{ lead.category }}
              </td>
              <td class="px-4 sm:px-6 py-3 align-top text-neutral-body">
                {{ lead.opportunity_score ?? '—' }}
              </td>
              <td class="px-4 sm:px-6 py-3 align-top">
                <span
                  class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium"
                  :class="institutionalLeadStageBadgeClass(lead.stage)"
                >
                  {{ stageLabel(lead.stage) }}
                </span>
                <div
                  v-if="lead.lost_reason"
                  class="text-[11px] text-neutral-muted mt-1"
                >
                  {{ lead.lost_reason.replace(/_/g, ' ') }}
                </div>
                <div
                  v-if="lead.stage_changed_at"
                  class="text-[11px] text-neutral-muted mt-1"
                >
                  since {{ new Date(lead.stage_changed_at).toLocaleDateString() }}
                </div>
                <div
                  v-if="lead.status === 'bounced' && lead.last_send_error"
                  class="text-[11px] text-red-700 mt-1 max-w-[16rem]"
                >
                  {{ lead.last_send_error }}
                </div>
              </td>
              <td class="px-4 sm:px-6 py-3 align-top">
                <div class="text-brand-charcoal">
                  {{ lead.decision_maker_name ?? '—' }}
                </div>
                <div
                  v-if="lead.decision_maker_title"
                  class="text-xs text-neutral-muted"
                >
                  {{ lead.decision_maker_title }}
                </div>
              </td>
              <td class="px-4 sm:px-6 py-3 align-top text-neutral-body">
                {{ lead.contact_email ?? '—' }}
              </td>
              <td class="px-4 sm:px-6 py-3 align-top text-neutral-body">
                {{ lead.campaign ?? '—' }}
              </td>
              <td class="px-4 sm:px-6 py-3 align-top">
                <div class="flex flex-col items-end gap-2">
                  <select
                    v-model="drafts[lead.id].stage"
                    :aria-label="`Stage for ${lead.organization_name}`"
                    class="w-full max-w-[9rem] rounded-lg border border-neutral-border px-2 py-1 text-xs"
                  >
                    <option
                      v-for="s in INSTITUTIONAL_STAGES"
                      :key="s"
                      :value="s"
                    >
                      {{ stageLabel(s) }}
                    </option>
                  </select>
                  <select
                    v-if="drafts[lead.id].stage === 'lost'"
                    v-model="drafts[lead.id].lostReason"
                    :aria-label="`Lost reason for ${lead.organization_name}`"
                    class="w-full max-w-[9rem] rounded-lg border border-neutral-border px-2 py-1 text-xs"
                  >
                    <option
                      :value="null"
                      disabled
                    >
                      Lost reason…
                    </option>
                    <option
                      v-for="r in INSTITUTIONAL_LOST_REASONS"
                      :key="r"
                      :value="r"
                    >
                      {{ r.replace(/_/g, ' ') }}
                    </option>
                  </select>
                  <input
                    v-model="drafts[lead.id].note"
                    type="text"
                    :aria-label="`Note for ${lead.organization_name}`"
                    placeholder="Note (optional)"
                    class="w-full max-w-[9rem] rounded-lg border border-neutral-border px-2 py-1 text-xs"
                  >
                  <button
                    type="button"
                    class="btn-primary text-xs"
                    :disabled="mutatingId === lead.id || !canSave(lead)"
                    @click="handleStageUpdate(lead)"
                  >
                    {{ mutatingId === lead.id ? 'Saving…' : 'Update' }}
                  </button>
                  <p
                    v-if="rowError[lead.id]"
                    class="text-[11px] text-red-600 text-right"
                  >
                    {{ rowError[lead.id] }}
                  </p>
                </div>
              </td>
            </tr>
            <tr v-if="!loading && leads.length === 0">
              <td
                colspan="8"
                class="px-4 sm:px-6 py-6 text-center text-sm text-neutral-body"
              >
                No institutional leads found.
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div
        v-if="total > pageSize"
        class="flex items-center justify-between pt-4 border-t border-neutral-border text-xs text-neutral-body"
      >
        <p>
          Showing
          {{ page * pageSize + 1 }}
          –
          {{ Math.min((page + 1) * pageSize, total) }}
          of
          {{ total }}
          leads
        </p>
        <div class="flex gap-2">
          <button
            type="button"
            class="px-3 py-1 rounded-md border border-neutral-border text-xs"
            :disabled="page === 0 || loading"
            @click="goToPage(page - 1)"
          >
            Previous
          </button>
          <button
            type="button"
            class="px-3 py-1 rounded-md border border-neutral-border text-xs"
            :disabled="(page + 1) * pageSize >= total || loading"
            @click="goToPage(page + 1)"
          >
            Next
          </button>
        </div>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import {
  adminAPI,
  INSTITUTIONAL_LOST_REASONS,
  INSTITUTIONAL_STAGES,
  institutionalLeadStageBadgeClass,
  type AdminInstitutionalLeadRow,
  type InstitutionalLeadStage,
  type InstitutionalLostReason,
  type InstitutionalPipelineCounts,
} from '@/lib/admin'

// category/source are plain-text columns (no DB enum) - lists mirror
// submit-partner-lead's VALID_CATEGORIES and the outbound connector scripts' `source` values.
const CATEGORIES = ['university', 'employer', 'career_partner', 'workforce_org']
const SOURCES = ['college_scorecard', 'warn', 'apollo_career_partner', 'landing_page_form']

const stageLabel = (s: string) => s.replace(/_/g, ' ')
// Categories with a proposal template (_shared/proposal-template.ts PROPOSAL_CATEGORIES).
const PROPOSAL_CATEGORIES = ['employer', 'university', 'career_partner']

const search = ref('')
const stageFilter = ref<InstitutionalLeadStage | ''>('')
const categoryFilter = ref('')
const sourceFilter = ref('')
const hasContactFilter = ref<'' | 'yes' | 'no'>('')
const sortBy = ref<'created_at' | 'opportunity_score'>('opportunity_score')
const loading = ref(false)
const error = ref<string | null>(null)
const leads = ref<AdminInstitutionalLeadRow[]>([])
const counts = ref<InstitutionalPipelineCounts | null>(null)
const page = ref(0)
const pageSize = 25
const total = ref(0)
const mutatingId = ref<string | null>(null)
const proposalId = ref<string | null>(null)
const proposalError = reactive<Record<string, string>>({})
const rowError = reactive<Record<string, string>>({})
const drafts = reactive<
  Record<string, { stage: InstitutionalLeadStage; lostReason: InstitutionalLostReason | null; note: string }>
>({})

const resetDraft = (lead: AdminInstitutionalLeadRow) => {
  drafts[lead.id] = { stage: lead.stage, lostReason: lead.lost_reason, note: '' }
}

const canSave = (lead: AdminInstitutionalLeadRow) => {
  const d = drafts[lead.id]
  if (!d) return false
  if (d.stage === 'lost' && !d.lostReason) return false
  return d.stage !== lead.stage || (d.stage === 'lost' && d.lostReason !== lead.lost_reason)
}

const fetchCounts = async () => {
  const { data } = await adminAPI.getInstitutionalPipelineCounts()
  counts.value = data
}

const fetchLeads = async () => {
  loading.value = true
  error.value = null

  try {
    const { data, error: apiError } = await adminAPI.listInstitutionalLeads({
      search: search.value.trim() || undefined,
      stage: stageFilter.value || undefined,
      category: categoryFilter.value || undefined,
      source: sourceFilter.value || undefined,
      hasContact: hasContactFilter.value ? hasContactFilter.value === 'yes' : undefined,
      sortBy: sortBy.value,
      sortAscending: false,
      limit: pageSize,
      offset: page.value * pageSize,
    })

    if (apiError) {
      error.value = apiError.message
      return
    }

    leads.value = data?.leads ?? []
    total.value = data?.total ?? leads.value.length
    leads.value.forEach(resetDraft)
  } finally {
    loading.value = false
  }
}

const handleSearch = async () => {
  page.value = 0
  await fetchLeads()
}

const toggleStage = async (s: InstitutionalLeadStage) => {
  stageFilter.value = stageFilter.value === s ? '' : s
  await handleSearch()
}

const goToPage = async (newPage: number) => {
  if (newPage < 0) return
  page.value = newPage
  await fetchLeads()
}

const handleStageUpdate = async (lead: AdminInstitutionalLeadRow) => {
  const d = drafts[lead.id]
  if (!canSave(lead)) return

  mutatingId.value = lead.id
  rowError[lead.id] = ''

  try {
    const { data, error: apiError } = await adminAPI.setInstitutionalLeadStage(
      lead.id,
      d.stage,
      d.stage === 'lost' ? d.lostReason : null,
      d.note.trim() || null,
    )
    if (apiError) {
      rowError[lead.id] = apiError.message
      return
    }
    if (!data) return

    const idx = leads.value.findIndex((l) => l.id === lead.id)
    if (idx !== -1) leads.value[idx] = data
    resetDraft(data)
    void fetchCounts()
  } finally {
    mutatingId.value = null
  }
}

// HTML download; print it to PDF from the browser if a PDF is needed.
const downloadProposal = async (lead: AdminInstitutionalLeadRow) => {
  proposalId.value = lead.id
  proposalError[lead.id] = ''
  try {
    const { data, error: apiError } = await adminAPI.getInstitutionalProposal(lead.id)
    if (apiError || !data) {
      proposalError[lead.id] = apiError?.message ?? 'Could not build the proposal'
      return
    }
    const url = URL.createObjectURL(new Blob([data.html], { type: 'text/html' }))
    const a = document.createElement('a')
    a.href = url
    a.download = data.filename
    a.click()
    URL.revokeObjectURL(url)
  } finally {
    proposalId.value = null
  }
}

onMounted(() => {
  void fetchCounts()
  void fetchLeads()
})
</script>
