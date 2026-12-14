<template>
  <main class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
    <header>
      <h1 class="text-2xl sm:text-3xl font-heading font-semibold text-brand-charcoal mb-2">Call queue</h1>
      <p class="text-sm text-neutral-body max-w-3xl">
        People with a phone number worth calling now, highest priority first: follow-ups promised on past calls,
        recent positive replies, lead stage and score, and revenue-recovery segment. Nobody appears who is
        unsubscribed, marked do-not-contact, said no on a past call, was called 3 times in 14 days, or was called in
        the last 2 days. "Start call" logs the call before you dial so the RingCentral sync attaches to it; add your
        notes afterwards on the <router-link to="/admin/calls" class="text-brand-primary hover:underline">Calls</router-link> page.
      </p>
    </header>

    <p v-if="error" class="text-sm text-red-700" role="alert">{{ error }}</p>
    <p v-if="loading" class="text-sm text-neutral-muted">
      <font-awesome-icon icon="spinner" spin class="mr-1" /> Loading the queue…
    </p>

    <template v-else>
      <p v-if="excludedSummary" class="text-xs text-neutral-muted">Not shown: {{ excludedSummary }}.</p>
      <p v-if="!rows.length" class="text-sm text-neutral-muted">Nobody to call right now.</p>

      <section
        v-for="r in rows"
        :key="`${r.subject.kind}-${r.subject.id}`"
        class="rounded-2xl border border-neutral-border bg-white/60 shadow-sm px-6 py-5 grid md:grid-cols-2 gap-6"
      >
        <div class="space-y-2 text-sm">
          <h2 class="text-base font-heading font-semibold text-brand-charcoal">
            {{ r.name ?? r.organization ?? 'Unnamed' }}
            <span v-if="r.name && r.organization" class="font-normal text-neutral-muted">· {{ r.organization }}</span>
          </h2>
          <p class="text-neutral-muted">
            {{ KIND_LABELS[r.subject.kind] }} · {{ r.phoneMasked }}<span v-if="r.emailMasked"> · {{ r.emailMasked }}</span>
          </p>
          <ul class="list-disc pl-5 space-y-1">
            <li v-for="w in r.why" :key="w">{{ w }}</li>
          </ul>
          <p class="text-neutral-muted">
            Last contact: {{ r.lastContactAt ? formatDate(r.lastContactAt) : 'never' }} · {{ r.attempts14d }} of 3 calls in 14 days
          </p>
          <div v-if="started[key(r)]" class="rounded-lg bg-neutral-50 px-3 py-2">
            Call logged. <a :href="`tel:${started[key(r)]}`" class="text-brand-primary hover:underline">Dial now</a>,
            then add your notes on the <router-link to="/admin/calls" class="text-brand-primary hover:underline">Calls</router-link> page.
          </div>
          <button
            v-else
            type="button"
            class="rounded-lg bg-brand-primary text-white px-4 py-2 text-sm disabled:opacity-50"
            :disabled="busy === key(r)"
            @click="startCall(r)"
          >
            <font-awesome-icon v-if="busy === key(r)" icon="spinner" spin class="mr-1" />
            Start call
          </button>
        </div>

        <div class="text-sm">
          <h3 class="font-medium text-brand-charcoal mb-2">Script: {{ r.script.label }}</h3>
          <pre v-if="r.script.text" class="whitespace-pre-wrap font-sans text-neutral-body">{{ r.script.text }}</pre>
          <p v-else-if="r.script.state === 'not_approved'" class="text-neutral-muted">
            This script isn't approved for its current wording yet. Approve it on the
            <router-link to="/admin/email-approvals" class="text-brand-primary hover:underline">approvals</router-link> page.
          </p>
          <p v-else class="text-neutral-muted">Script withheld: the details we hold for this person broke a script rule.</p>
        </div>
      </section>
    </template>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { adminCallQueueAPI, type CallQueueExclusion, type CallQueueRow } from '@/lib/adminCallQueue'
import type { CallSubjectKind } from '@/lib/adminCalls'

const rows = ref<CallQueueRow[]>([])
const excluded = ref<Partial<Record<CallQueueExclusion, number>>>({})
const loading = ref(true)
const error = ref<string | null>(null)
const busy = ref<string | null>(null)
const started = ref<Record<string, string>>({})

const KIND_LABELS: Record<CallSubjectKind, string> = { prospect: 'Prospect', institutional_lead: 'Organization', profile: 'User' }
const EXCLUSION_LABELS: Record<CallQueueExclusion, string> = {
  suppressed: 'unsubscribed',
  do_not_contact: 'do not contact',
  stopped: 'said no on a call',
  ineligible: 'not eligible for outreach',
  no_segment: 'no recovery segment',
  max_attempts: '3 calls in 14 days',
  too_soon: 'called in the last 2 days',
}

const excludedSummary = computed(() =>
  (Object.entries(excluded.value) as [CallQueueExclusion, number][])
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${EXCLUSION_LABELS[k]}`)
    .join(', '),
)

const key = (r: CallQueueRow) => `${r.subject.kind}-${r.subject.id}`
const formatDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { dateStyle: 'medium' })

async function load() {
  loading.value = true
  const { data, error: err } = await adminCallQueueAPI.list()
  loading.value = false
  error.value = err?.message ?? null
  rows.value = data?.rows ?? []
  excluded.value = data?.excluded ?? {}
}

async function startCall(r: CallQueueRow) {
  busy.value = key(r)
  error.value = null
  const { data, error: err } = await adminCallQueueAPI.startCall(r.subject)
  busy.value = null
  if (err || !data) {
    error.value = err?.message ?? 'Could not start the call'
    return
  }
  started.value = { ...started.value, [key(r)]: data.phone }
}

onMounted(load)
</script>
