<script setup lang="ts">
import { ref } from 'vue'
import FreeToolCta from '@/components/FreeToolCta.vue'
import FreeToolEmailGate from '@/components/FreeToolEmailGate.vue'
import { freeToolsAPI, type JdResult } from '@/lib/freeTools'

// Free job description decoder. Sponsorship: only sentences quoted from the posting; we
// never guess whether an employer sponsors.
type Preview = { summary: string; counts: Record<string, number> }
const jd = ref('')
const runId = ref<string | null>(null)
const preview = ref<Preview | null>(null)
const result = ref<JdResult | null>(null)
const sponsorshipNote = ref<string | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)
const SECTIONS = [
  ['must_haves', 'Must-haves'],
  ['nice_to_haves', 'Nice-to-haves'],
  ['hidden_requirements', 'Hidden requirements'],
  ['red_flags', 'Red flags to ask about'],
] as const

async function submit() {
  busy.value = true
  error.value = null
  if (!runId.value) {
    const s = await freeToolsAPI.start('jd_decoder')
    if (s.ok) runId.value = s.runId
    else error.value = s.error
  }
  if (runId.value) {
    const r = await freeToolsAPI.submit<Preview>(runId.value, { jobDescription: jd.value })
    if (r.ok) preview.value = r.preview
    else error.value = r.error
  }
  busy.value = false
}

async function unlock(email: string, consent: boolean) {
  busy.value = true
  error.value = null
  const r = await freeToolsAPI.unlock<JdResult>(runId.value!, email, consent)
  if (r.ok) {
    result.value = r.result
    sponsorshipNote.value = r.sponsorshipNote ?? null
  } else error.value = r.error
  busy.value = false
}

function reset() {
  jd.value = ''
  runId.value = null
  preview.value = null
  result.value = null
  error.value = null
}
</script>

<template>
  <div class="min-h-screen bg-neutral-bg py-12 px-4 sm:px-6 lg:px-8">
    <div class="max-w-2xl mx-auto space-y-6">
      <header>
        <h1 class="text-3xl font-heading font-bold text-brand-charcoal mb-2">Job description decoder</h1>
        <p class="text-neutral-body">Paste a job posting to see what is essential, what is a bonus, what is implied and what to ask about. Free, no account needed.</p>
      </header>

      <form v-if="!preview" class="card p-8 space-y-4" @submit.prevent="submit">
        <label class="block">
          <span class="block text-sm font-medium text-brand-charcoal mb-2">Job description</span>
          <textarea v-model="jd" rows="12" required minlength="200" maxlength="20000" class="input w-full" placeholder="Paste the full posting" />
        </label>
        <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
        <button type="submit" class="btn-primary w-full" :disabled="busy">
          <font-awesome-icon v-if="busy" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
          Decode it
        </button>
      </form>

      <template v-else>
        <section class="card p-8">
          <h2 class="text-lg font-semibold text-brand-charcoal mb-2">Summary</h2>
          <p class="text-neutral-body">{{ result?.summary ?? preview.summary }}</p>
          <p v-if="!result" class="text-sm text-neutral-body mt-3">
            {{ preview.counts.must_haves }} must-haves, {{ preview.counts.nice_to_haves }} nice-to-haves,
            {{ preview.counts.hidden_requirements }} hidden requirements, {{ preview.counts.red_flags }} red flags and
            {{ preview.counts.sponsorship_quotes }} sponsorship statements found.
          </p>
        </section>

        <FreeToolEmailGate v-if="!result" :busy="busy" :error="error" label="See the full breakdown" @unlock="unlock" />

        <template v-else>
          <template v-for="[key, label] in SECTIONS" :key="key">
            <section v-if="result[key].length" class="card p-8">
              <h2 class="text-lg font-semibold text-brand-charcoal mb-3">{{ label }}</h2>
              <ul class="list-disc pl-5 space-y-2 text-neutral-body">
                <li v-for="(item, i) in result[key]" :key="i">{{ item }}</li>
              </ul>
            </section>
          </template>
          <section class="card p-8">
            <h2 class="text-lg font-semibold text-brand-charcoal mb-3">Sponsorship and work authorization</h2>
            <blockquote v-for="(q, i) in result.sponsorship_quotes" :key="i" class="border-l-4 border-neutral-border pl-4 italic text-neutral-body mb-2">“{{ q }}”</blockquote>
            <p v-if="!result.sponsorship_quotes.length" class="text-neutral-body">The posting does not mention sponsorship or work authorization.</p>
            <p class="text-xs text-neutral-muted mt-3">{{ sponsorshipNote }}</p>
          </section>
          <FreeToolCta tool="jd_decoder" />
        </template>
      </template>

      <p class="text-xs text-neutral-muted">AI-generated summary of the posting's own text. Check details with the employer.</p>
      <button v-if="preview" type="button" class="text-sm text-brand-primary hover:underline" @click="reset">Decode another posting</button>
    </div>
  </div>
</template>
