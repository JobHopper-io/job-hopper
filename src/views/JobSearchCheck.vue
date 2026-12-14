<script setup lang="ts">
import { ref } from 'vue'
import FreeToolCta from '@/components/FreeToolCta.vue'
import FreeToolEmailGate from '@/components/FreeToolEmailGate.vue'
import { freeToolsAPI, type AreaStatus, type HealthAnswers, type HealthResult } from '@/lib/freeTools'

// Free job search health check: a short questionnaire scored by fixed rules (no AI).
type Preview = { summary: string; score: number; max: number; areas: { key: string; label: string; status: AreaStatus }[] }
const answers = ref<HealthAnswers>({
  applications_per_week: 10, response_rate: 'under_5', tailoring: 'sometimes', networking: 'monthly', hours_per_week: 10, needs_sponsorship: false,
})
const runId = ref<string | null>(null)
const preview = ref<Preview | null>(null)
const result = ref<HealthResult | null>(null)
const scoreNote = ref<string | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)
const STATUS: Record<AreaStatus, { text: string; cls: string }> = {
  good: { text: 'On track', cls: 'text-green-700' },
  ok: { text: 'Could improve', cls: 'text-amber-700' },
  weak: { text: 'Needs work', cls: 'text-red-700' },
}

async function startOnce() {
  if (runId.value) return
  const r = await freeToolsAPI.start('health_check')
  if (r.ok) runId.value = r.runId
  else error.value = r.error
}

async function submit() {
  busy.value = true
  error.value = null
  await startOnce()
  if (runId.value) {
    const r = await freeToolsAPI.submit<Preview>(runId.value, answers.value)
    if (r.ok) preview.value = r.preview
    else error.value = r.error
  }
  busy.value = false
}

async function unlock(email: string, consent: boolean) {
  busy.value = true
  error.value = null
  const r = await freeToolsAPI.unlock<HealthResult>(runId.value!, email, consent)
  if (r.ok) {
    result.value = r.result
    scoreNote.value = r.scoreNote ?? null
  } else error.value = r.error
  busy.value = false
}
</script>

<template>
  <div class="min-h-screen bg-neutral-bg py-12 px-4 sm:px-6 lg:px-8">
    <div class="max-w-2xl mx-auto space-y-6">
      <header>
        <h1 class="text-3xl font-heading font-bold text-brand-charcoal mb-2">Job search health check</h1>
        <p class="text-neutral-body">Six quick questions about your search habits, with specific suggestions for the weak spots. Free, no account needed.</p>
      </header>

      <form v-if="!preview" class="card p-8 space-y-5" @focusin.once="startOnce" @submit.prevent="submit">
        <label class="block">
          <span class="block text-sm font-medium text-brand-charcoal mb-2">Applications per week</span>
          <input v-model.number="answers.applications_per_week" type="number" min="0" max="500" required class="input w-full" />
        </label>
        <label class="block">
          <span class="block text-sm font-medium text-brand-charcoal mb-2">How many applications get any reply?</span>
          <select v-model="answers.response_rate" class="input w-full">
            <option value="none">None so far</option>
            <option value="under_5">Fewer than 1 in 20</option>
            <option value="5_to_15">1 to 3 in 20</option>
            <option value="over_15">More than 3 in 20</option>
          </select>
        </label>
        <label class="block">
          <span class="block text-sm font-medium text-brand-charcoal mb-2">Do you tailor your resume to each job?</span>
          <select v-model="answers.tailoring" class="input w-full">
            <option value="never">Never</option>
            <option value="sometimes">Sometimes</option>
            <option value="always">Always</option>
          </select>
        </label>
        <label class="block">
          <span class="block text-sm font-medium text-brand-charcoal mb-2">How often do you reach out to people (networking)?</span>
          <select v-model="answers.networking" class="input w-full">
            <option value="none">Rarely or never</option>
            <option value="monthly">A few times a month</option>
            <option value="weekly">Every week</option>
          </select>
        </label>
        <label class="block">
          <span class="block text-sm font-medium text-brand-charcoal mb-2">Hours per week on your search</span>
          <input v-model.number="answers.hours_per_week" type="number" min="0" max="120" required class="input w-full" />
        </label>
        <label class="flex items-center gap-2.5 text-sm text-neutral-body">
          <input v-model="answers.needs_sponsorship" type="checkbox" class="h-4 w-4 accent-brand-primary" />
          I will need visa sponsorship
        </label>
        <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
        <button type="submit" class="btn-primary w-full" :disabled="busy">
          <font-awesome-icon v-if="busy" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
          Check my search
        </button>
      </form>

      <template v-else>
        <section class="card p-8">
          <h2 class="text-lg font-semibold text-brand-charcoal mb-2">{{ preview.score }} of {{ preview.max }} habit points</h2>
          <p class="text-neutral-body mb-4">{{ preview.summary }}</p>
          <ul class="space-y-1 text-sm">
            <li v-for="a in preview.areas" :key="a.key" class="flex justify-between">
              <span class="text-brand-charcoal">{{ a.label }}</span>
              <span :class="STATUS[a.status].cls">{{ STATUS[a.status].text }}</span>
            </li>
          </ul>
        </section>

        <FreeToolEmailGate v-if="!result" :busy="busy" :error="error" label="Get your suggestions" @unlock="unlock" />

        <template v-else>
          <template v-for="a in result.areas" :key="a.key">
            <section v-if="a.suggestions.length" class="card p-8">
              <h2 class="text-lg font-semibold text-brand-charcoal mb-3">{{ a.label }}</h2>
              <ul class="list-disc pl-5 space-y-2 text-neutral-body">
                <li v-for="(s, i) in a.suggestions" :key="i">{{ s }}</li>
              </ul>
            </section>
          </template>
          <FreeToolCta tool="health_check" />
        </template>
      </template>

      <p class="text-xs text-neutral-muted">{{ scoreNote ?? 'A score of your search habits, not a prediction of hiring outcomes.' }}</p>
    </div>
  </div>
</template>
