<template>
  <main class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
    <header>
      <h1 class="text-2xl sm:text-3xl font-heading font-semibold text-brand-charcoal mb-2">Calls</h1>
      <p class="text-sm text-neutral-body max-w-3xl">
        Paste notes from a call to pull out the person's goals, needs, objections and next steps. RingCentral
        calls are copied in every 3 days (time, direction and length only); use "Sync now" to bring them in right
        away. Match the ones nobody recognized under "Unmatched calls".
      </p>
      <div class="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          class="rounded-lg border border-neutral-border px-4 py-2 text-sm hover:bg-neutral-50 disabled:opacity-50"
          :disabled="syncing"
          @click="syncNow"
        >
          <font-awesome-icon v-if="syncing" icon="spinner" spin class="mr-1" />
          Sync now
        </button>
        <p v-if="syncMessage" class="text-sm text-neutral-body" role="status">{{ syncMessage }}</p>
      </div>
    </header>

    <!-- Manual fallback: paste notes -> extraction -->
    <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
      <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">
        {{ targetCall ? 'Add notes to a RingCentral call' : 'Log a call from your notes' }}
      </h2>
      <p class="text-sm text-neutral-body mb-4">
        Call recordings aren't transcribed automatically: our AI provider has no speech-to-text. Paste
        <strong>RingCentral's AI notes</strong> for the call (open the call in the RingCentral app and copy its AI
        notes) or <strong>your own notes</strong>. Only facts in your notes are extracted. Notes are deleted after
        90 days; the extracted summary is kept.
      </p>

      <form class="space-y-4" @submit.prevent="submit">
        <div v-if="targetCall" class="text-sm bg-neutral-50 border border-neutral-border rounded-lg px-4 py-3 flex items-center justify-between gap-3">
          <span>
            {{ formatDate(targetCall.occurred_at) }} · {{ targetCall.direction ?? 'call' }} ·
            {{ targetCall.subject_label ?? 'unmatched' }}
          </span>
          <button type="button" class="text-brand-primary hover:underline" @click="targetCall = null">Log a new call instead</button>
        </div>

        <div v-else>
          <label for="subject-search" class="block text-sm font-medium text-brand-charcoal mb-1">Who was the call with?</label>
          <p v-if="subject" class="text-sm mb-2">
            <span class="font-medium">{{ subject.label }}</span>
            <span class="text-neutral-muted"> · {{ kindLabel(subject.kind) }}{{ subject.detail ? ` · ${subject.detail}` : '' }}</span>
            <button type="button" class="ml-2 text-brand-primary hover:underline" @click="subject = null">Change</button>
          </p>
          <template v-else>
            <input
              id="subject-search"
              v-model="searchQuery"
              type="search"
              autocomplete="off"
              placeholder="Name, organization or email"
              class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm"
              @input="onSearchInput"
            >
            <ul v-if="searchResults.length" class="mt-2 border border-neutral-border rounded-lg divide-y divide-neutral-border bg-white">
              <li v-for="s in searchResults" :key="`${s.kind}-${s.id}`">
                <button type="button" class="w-full text-left px-3 py-2 text-sm hover:bg-neutral-50" @click="pickSubject(s)">
                  <span class="font-medium">{{ s.label }}</span>
                  <span class="text-neutral-muted"> · {{ kindLabel(s.kind) }}{{ s.detail ? ` · ${s.detail}` : '' }}</span>
                </button>
              </li>
            </ul>
          </template>
        </div>

        <div class="grid sm:grid-cols-3 gap-4">
          <fieldset>
            <legend class="block text-sm font-medium text-brand-charcoal mb-1">These notes are</legend>
            <label class="flex items-center gap-2 text-sm"><input v-model="notesKind" type="radio" value="ringcentral_ai_notes"> RingCentral AI notes</label>
            <label class="flex items-center gap-2 text-sm"><input v-model="notesKind" type="radio" value="manual_notes"> My own notes</label>
          </fieldset>
          <div v-if="!targetCall">
            <label for="call-direction" class="block text-sm font-medium text-brand-charcoal mb-1">Direction</label>
            <select id="call-direction" v-model="direction" class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm">
              <option :value="null">Not sure</option>
              <option value="outbound">I called them</option>
              <option value="inbound">They called us</option>
            </select>
          </div>
          <div v-if="!targetCall">
            <label for="call-time" class="block text-sm font-medium text-brand-charcoal mb-1">When (optional)</label>
            <input id="call-time" v-model="occurredAt" type="datetime-local" class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm">
          </div>
        </div>

        <div>
          <label for="call-notes" class="block text-sm font-medium text-brand-charcoal mb-1">Notes</label>
          <textarea
            id="call-notes"
            v-model="notes"
            rows="8"
            maxlength="20000"
            class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm"
            placeholder="Paste RingCentral's AI notes or type what was said: goals, needs, concerns, what you agreed to do next."
          />
        </div>

        <p v-if="formError" class="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3" role="alert">{{ formError }}</p>

        <button type="submit" class="btn-primary text-sm" :disabled="submitting || !canSubmit">
          <font-awesome-icon v-if="submitting" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
          {{ submitting ? 'Extracting…' : retryCallId ? 'Try the extraction again' : 'Extract' }}
        </button>
      </form>

      <!-- Extraction result -->
      <div v-if="result" class="mt-6 pt-6 border-t border-neutral-border space-y-4">
        <h3 class="text-base font-heading font-semibold text-brand-charcoal">What the notes say</h3>
        <dl class="grid sm:grid-cols-2 gap-4 text-sm">
          <div v-for="block in resultLists" :key="block.label">
            <dt class="font-medium text-brand-charcoal mb-1">{{ block.label }}</dt>
            <dd>
              <ul v-if="block.items.length" class="list-disc pl-5 space-y-1">
                <li v-for="item in block.items" :key="item">{{ item }}</li>
              </ul>
              <span v-else class="text-neutral-muted">Nothing in the notes</span>
            </dd>
          </div>
        </dl>
        <p v-if="result.extraction.droppedObjections" class="text-xs text-neutral-muted">
          {{ result.extraction.droppedObjections }} suggested objection(s) were left out because they weren't in your notes.
        </p>
        <div class="text-sm">
          <span class="font-medium text-brand-charcoal">Outcome:</span>
          <span class="text-neutral-muted"> suggested {{ dispositionLabel(result.extraction.suggestedDisposition) }}. Confirm one:</span>
          <div class="mt-2 flex flex-wrap gap-2">
            <button
              v-for="d in CALL_DISPOSITIONS"
              :key="d"
              type="button"
              class="rounded-full border px-3 py-1 text-xs"
              :class="savedDisposition === d ? 'bg-brand-primary text-white border-brand-primary' : 'border-neutral-border hover:bg-neutral-50'"
              @click="confirmDisposition(result.callId, d)"
            >
              {{ dispositionLabel(d) }}
            </button>
          </div>
          <p class="text-xs text-neutral-muted mt-2">"Not interested" and "Do not call" stop all future calls to this person.</p>
        </div>
        <p v-if="result.followUp" class="text-sm text-neutral-body">
          A follow-up email was drafted. It is not sent: review it under "Follow-up emails" below.
        </p>
      </div>
    </section>

    <!-- Post-call follow-up drafts: sent only when a rep approves -->
    <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
      <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">Follow-up emails</h2>
      <p class="text-sm text-neutral-body mb-4">
        Drafted after each extraction. Nothing is sent until you approve it. Edit freely; the email still can't contain
        prices, specific jobs or sponsorship promises, and it goes out with the unsubscribe link and postal address.
        Unsubscribed addresses are never emailed.
      </p>
      <p v-if="followUpError" class="text-sm text-red-700 mb-3" role="alert">{{ followUpError }}</p>
      <p v-if="!followUps.length" class="text-sm text-neutral-muted">No drafts waiting.</p>
      <div v-for="d in followUps" :key="d.id" class="border-t border-neutral-border py-4 space-y-2">
        <p class="text-xs text-neutral-muted">
          To {{ d.to_masked ?? 'unknown' }} · drafted {{ formatDate(d.created_at) }}
          <span v-if="d.used_fallback"> · standard text (the suggested draft broke a rule)</span>
          <span v-if="d.status === 'send_failed'" class="text-red-700"> · last send failed: {{ d.last_error }}</span>
        </p>
        <label class="block text-sm">
          <span class="sr-only">Subject</span>
          <input v-model="edits[d.id].subject" type="text" maxlength="200" class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm">
        </label>
        <label class="block text-sm">
          <span class="sr-only">Email text</span>
          <textarea v-model="edits[d.id].body" rows="7" maxlength="5000" class="w-full rounded-lg border border-neutral-border px-3 py-2 text-sm" />
        </label>
        <div class="flex gap-3">
          <button
            type="button"
            class="rounded-lg bg-brand-primary text-white px-4 py-2 text-sm disabled:opacity-50"
            :disabled="busyDraft === d.id"
            @click="approveFollowUp(d.id)"
          >
            <font-awesome-icon v-if="busyDraft === d.id" icon="spinner" spin class="mr-1" />
            Approve and send
          </button>
          <button type="button" class="text-sm text-neutral-muted hover:underline" :disabled="busyDraft === d.id" @click="discardFollowUp(d.id)">
            Discard
          </button>
        </div>
      </div>
    </section>

    <!-- Triage: unmatched RingCentral calls -->
    <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
      <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">Unmatched calls</h2>
      <p class="text-sm text-neutral-body mb-4">
        RingCentral calls whose number matched nobody (or more than one person). Pick who each was with.
      </p>
      <p v-if="listError" class="text-sm text-red-700 mb-3" role="alert">{{ listError }}</p>
      <p v-if="!triage.length" class="text-sm text-neutral-muted">No unmatched calls.</p>
      <table v-else class="w-full text-sm">
        <thead>
          <tr class="text-xs text-neutral-muted text-left">
            <th scope="col" class="pb-2 font-medium">When</th>
            <th scope="col" class="pb-2 font-medium">Call</th>
            <th scope="col" class="pb-2 font-medium">Number</th>
            <th scope="col" class="pb-2 font-medium">Recording</th>
            <th scope="col" class="pb-2 font-medium"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in triage" :key="c.id" class="border-t border-neutral-border align-top">
            <td class="py-2 pr-3">{{ formatDate(c.occurred_at) }}</td>
            <td class="py-2 pr-3">{{ c.direction ?? '—' }}, {{ formatDuration(c.duration_seconds) }}, {{ c.result ?? c.status }}</td>
            <td class="py-2 pr-3 tabular-nums">{{ c.counterpart_phone_masked ?? '—' }}</td>
            <td class="py-2 pr-3">{{ consentLabel(c) }}</td>
            <td class="py-2">
              <div v-if="assigningId === c.id" class="space-y-2 min-w-[16rem]">
                <input
                  v-model="assignQuery"
                  type="search"
                  :aria-label="`Search who the ${formatDate(c.occurred_at)} call was with`"
                  placeholder="Name, organization or email"
                  class="w-full rounded-lg border border-neutral-border px-2 py-1 text-sm"
                  @input="onAssignInput"
                >
                <ul class="border border-neutral-border rounded-lg divide-y divide-neutral-border bg-white">
                  <li v-for="s in assignResults" :key="`${s.kind}-${s.id}`">
                    <button type="button" class="w-full text-left px-2 py-1 text-sm hover:bg-neutral-50" @click="assign(c.id, s)">
                      {{ s.label }} <span class="text-neutral-muted">· {{ kindLabel(s.kind) }}</span>
                    </button>
                  </li>
                </ul>
                <button type="button" class="text-xs text-neutral-muted hover:underline" @click="assigningId = null">Cancel</button>
              </div>
              <button v-else type="button" class="text-brand-primary hover:underline" @click="startAssign(c.id)">Match to a person</button>
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <!-- Recent calls -->
    <section class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-6">
      <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-4">Recent calls</h2>
      <p v-if="!recent.length" class="text-sm text-neutral-muted">No calls yet.</p>
      <table v-else class="w-full text-sm">
        <thead>
          <tr class="text-xs text-neutral-muted text-left">
            <th scope="col" class="pb-2 font-medium">When</th>
            <th scope="col" class="pb-2 font-medium">With</th>
            <th scope="col" class="pb-2 font-medium">Call</th>
            <th scope="col" class="pb-2 font-medium">Next steps</th>
            <th scope="col" class="pb-2 font-medium">Outcome</th>
            <th scope="col" class="pb-2 font-medium"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in recent" :key="c.id" class="border-t border-neutral-border align-top">
            <td class="py-2 pr-3 whitespace-nowrap">{{ formatDate(c.occurred_at) }}</td>
            <td class="py-2 pr-3">{{ c.subject_label ?? 'Unmatched' }}</td>
            <td class="py-2 pr-3">
              {{ c.source === 'manual' ? 'Logged from notes' : `${c.direction ?? ''} ${formatDuration(c.duration_seconds)}` }}
              <span class="block text-xs text-neutral-muted">{{ consentLabel(c) }}</span>
            </td>
            <td class="py-2 pr-3">
              <ul v-if="c.extraction?.next_steps?.length" class="list-disc pl-4">
                <li v-for="s in c.extraction.next_steps" :key="s">{{ s }}</li>
              </ul>
              <span v-else class="text-neutral-muted">—</span>
            </td>
            <td class="py-2 pr-3">{{ c.disposition ? dispositionLabel(c.disposition) : '—' }}</td>
            <td class="py-2">
              <button v-if="!c.extraction" type="button" class="text-brand-primary hover:underline" @click="attachNotes(c)">Add notes</button>
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  adminCallsAPI,
  type AdminCallRow,
  CALL_DISPOSITIONS,
  type CallDisposition,
  type CallExtractionResult,
  type CallFollowUpDraft,
  type RingCentralSyncResult,
  type CallNotesKind,
  type CallSubjectKind,
  type CallSubjectOption,
} from '@/lib/adminCalls'

const subject = ref<CallSubjectOption | null>(null)
const searchQuery = ref('')
const searchResults = ref<CallSubjectOption[]>([])
const notesKind = ref<CallNotesKind>('ringcentral_ai_notes')
const direction = ref<'inbound' | 'outbound' | null>(null)
const occurredAt = ref('')
const notes = ref('')
const targetCall = ref<AdminCallRow | null>(null)
const retryCallId = ref<string | null>(null)
const submitting = ref(false)
const formError = ref<string | null>(null)
const result = ref<{ callId: string; extraction: CallExtractionResult; followUp: { id: string } | null } | null>(null)
const followUps = ref<CallFollowUpDraft[]>([])
const edits = ref<Record<string, { subject: string; body: string }>>({})
const followUpError = ref<string | null>(null)
const busyDraft = ref<string | null>(null)
const syncing = ref(false)
const syncMessage = ref<string | null>(null)
const savedDisposition = ref<CallDisposition | null>(null)

const triage = ref<AdminCallRow[]>([])
const recent = ref<AdminCallRow[]>([])
const listError = ref<string | null>(null)
const assigningId = ref<string | null>(null)
const assignQuery = ref('')
const assignResults = ref<CallSubjectOption[]>([])

const canSubmit = computed(() => notes.value.trim().length >= 20 && (targetCall.value || retryCallId.value || subject.value))

const resultLists = computed(() => {
  const e = result.value?.extraction
  if (!e) return []
  return [
    { label: 'Goals', items: e.goals },
    { label: 'Needs', items: e.needs },
    { label: 'Preferences', items: e.preferences },
    { label: 'Objections', items: e.objections.map((o) => `${o.category.replace(/_/g, ' ')}: "${o.quote}"`) },
    { label: 'Next steps', items: e.nextSteps },
    {
      label: 'Other details',
      items: [
        e.targetRole && `Target role: ${e.targetRole}`,
        e.sponsorshipContext && `Sponsorship: ${e.sponsorshipContext}`,
        e.timing && `Timing: ${e.timing}`,
        e.buyingIntent && `Buying intent: ${e.buyingIntent}`,
        e.promisedFollowUp && `We promised: ${e.promisedFollowUp}`,
      ].filter((x): x is string => Boolean(x)),
    },
    { label: 'Recommended next action', items: e.recommendedNextAction ? [e.recommendedNextAction] : [] },
  ]
})

let searchTimer: ReturnType<typeof setTimeout> | undefined
function debouncedSearch(query: string, into: typeof searchResults) {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(async () => {
    if (query.trim().length < 2) {
      into.value = []
      return
    }
    const { data } = await adminCallsAPI.search(query)
    into.value = data?.subjects ?? []
  }, 250)
}
const onSearchInput = () => debouncedSearch(searchQuery.value, searchResults)
const onAssignInput = () => debouncedSearch(assignQuery.value, assignResults)

function pickSubject(s: CallSubjectOption) {
  subject.value = s
  searchResults.value = []
  searchQuery.value = ''
}

function attachNotes(c: AdminCallRow) {
  targetCall.value = c
  retryCallId.value = null
  result.value = null
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

async function submit() {
  if (!canSubmit.value) return
  submitting.value = true
  formError.value = null
  result.value = null
  savedDisposition.value = null
  const existingCallId = targetCall.value?.id ?? retryCallId.value
  const res = existingCallId
    ? await adminCallsAPI.extract(existingCallId, notes.value, notesKind.value)
    : await adminCallsAPI.logCall({
        subject: { kind: subject.value!.kind, id: subject.value!.id },
        notes: notes.value,
        notesKind: notesKind.value,
        direction: direction.value,
        occurredAt: occurredAt.value ? new Date(occurredAt.value).toISOString() : null,
      })
  submitting.value = false
  if (res.error || !res.data) {
    formError.value = res.error?.message ?? 'Extraction failed'
    if (res.callId) retryCallId.value = res.callId
    return
  }
  result.value = res.data
  retryCallId.value = null
  targetCall.value = null
  await loadLists()
}

async function confirmDisposition(callId: string, d: CallDisposition) {
  const { error } = await adminCallsAPI.setDisposition(callId, d)
  if (error) formError.value = error.message
  else {
    savedDisposition.value = d
    await loadLists()
  }
}

function startAssign(callId: string) {
  assigningId.value = callId
  assignQuery.value = ''
  assignResults.value = []
}

async function assign(callId: string, s: CallSubjectOption) {
  const { error } = await adminCallsAPI.assign(callId, { kind: s.kind, id: s.id })
  if (error) listError.value = error.message
  assigningId.value = null
  await loadLists()
}

async function loadLists() {
  const [t, r, f] = await Promise.all([adminCallsAPI.list('triage'), adminCallsAPI.list('recent'), adminCallsAPI.followUps()])
  listError.value = t.error?.message ?? r.error?.message ?? null
  triage.value = t.data?.calls ?? []
  recent.value = r.data?.calls ?? []
  if (f.error) followUpError.value = f.error.message
  followUps.value = f.data?.drafts ?? []
  // Keep the rep's unsaved edits; start new drafts from their stored text.
  edits.value = Object.fromEntries(followUps.value.map((d) => [d.id, edits.value[d.id] ?? { subject: d.subject, body: d.body }]))
}

function describeSync(r: RingCentralSyncResult): string {
  if (r.skipped === 'not_configured') return 'RingCentral isn\'t connected yet, so there was nothing to sync.'
  const parts = [`${r.inserted ?? 0} new`, `${r.updated ?? 0} updated`]
  if (r.claimed) parts.push(`${r.claimed} matched to calls started from the queue`)
  if (r.unmatched) parts.push(`${r.unmatched} need matching below`)
  return `Synced ${r.fetched ?? 0} calls: ${parts.join(', ')}.`
}

async function syncNow() {
  syncing.value = true
  syncMessage.value = null
  const { data, error } = await adminCallsAPI.syncNow()
  syncing.value = false
  syncMessage.value = error ? error.message : data ? describeSync(data.result) : null
  if (!error) await loadLists()
}

async function approveFollowUp(id: string) {
  busyDraft.value = id
  followUpError.value = null
  const { error } = await adminCallsAPI.approveFollowUp(id, edits.value[id].subject, edits.value[id].body)
  busyDraft.value = null
  if (error) followUpError.value = error.message
  await loadLists()
}

async function discardFollowUp(id: string) {
  busyDraft.value = id
  const { error } = await adminCallsAPI.discardFollowUp(id)
  busyDraft.value = null
  if (error) followUpError.value = error.message
  await loadLists()
}

const KIND_LABELS: Record<CallSubjectKind, string> = { prospect: 'Prospect', institutional_lead: 'Organization', profile: 'User' }
const kindLabel = (k: CallSubjectKind) => KIND_LABELS[k]

const DISPOSITION_LABELS: Record<CallDisposition, string> = {
  interested: 'Interested',
  follow_up: 'Follow up',
  not_interested: 'Not interested',
  do_not_call: 'Do not call',
  wrong_number: 'Wrong number',
}
const dispositionLabel = (d: CallDisposition | null) => (d ? DISPOSITION_LABELS[d] : 'none')

function consentLabel(c: AdminCallRow): string {
  if (c.source === 'manual') return 'Notes pasted'
  if (c.source === 'queue' && c.status === 'scheduled') return 'Started from the queue'
  if (!c.has_recording) return 'Not recorded'
  if (c.transcript_status === 'manual_notes') return 'Recorded · notes added'
  return c.recording_consent ? 'Recorded with announcement' : 'Recorded, no announcement (not processed)'
}

const formatDate = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
function formatDuration(s: number | null): string {
  if (s === null) return ''
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

onMounted(loadLists)
</script>
