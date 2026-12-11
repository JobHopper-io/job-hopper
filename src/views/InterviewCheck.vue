<script setup lang="ts">
import { ref } from 'vue'
import FreeToolCta from '@/components/FreeToolCta.vue'
import FreeToolEmailGate from '@/components/FreeToolEmailGate.vue'
import { freeToolsAPI, type InterviewResult } from '@/lib/freeTools'

// Free interview readiness test: 3 questions for a role, typed answers, AI feedback.
// Practice feedback only: no score and no prediction of hiring outcomes.
type Preview = { summary: string; answers: number; tips: number }
const role = ref('')
const runId = ref<string | null>(null)
const questions = ref<string[]>([])
const answers = ref(['', '', ''])
const preview = ref<Preview | null>(null)
const result = ref<InterviewResult | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)

async function run<T>(fn: () => Promise<T>): Promise<T> {
  busy.value = true
  error.value = null
  try {
    return await fn()
  } finally {
    busy.value = false
  }
}

const start = () => run(async () => {
  const r = await freeToolsAPI.start('interview_check', role.value)
  if (!r.ok) return void (error.value = r.error)
  runId.value = r.runId
  questions.value = r.questions ?? []
})

const submit = () => run(async () => {
  const r = await freeToolsAPI.submit<Preview>(runId.value!, { answers: answers.value })
  if (!r.ok) return void (error.value = r.error)
  preview.value = r.preview
})

const unlock = (email: string, consent: boolean) => run(async () => {
  const r = await freeToolsAPI.unlock<InterviewResult>(runId.value!, email, consent)
  if (!r.ok) return void (error.value = r.error)
  result.value = r.result
})

function reset() {
  runId.value = null
  questions.value = []
  answers.value = ['', '', '']
  preview.value = null
  result.value = null
  error.value = null
}
</script>

<template>
  <div class="min-h-screen bg-neutral-bg py-12 px-4 sm:px-6 lg:px-8">
    <div class="max-w-2xl mx-auto space-y-6">
      <header>
        <h1 class="text-3xl font-heading font-bold text-brand-charcoal mb-2">Interview readiness check</h1>
        <p class="text-neutral-body">Answer 3 practice questions for your role and get short feedback on each answer. Free, no account needed.</p>
      </header>

      <form v-if="!runId" class="card p-8 space-y-4" @submit.prevent="start">
        <label class="block">
          <span class="block text-sm font-medium text-brand-charcoal mb-2">Role you are interviewing for</span>
          <input v-model="role" type="text" required minlength="2" maxlength="120" class="input w-full" placeholder="e.g. Data Analyst" />
        </label>
        <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
        <button type="submit" class="btn-primary w-full" :disabled="busy">
          <font-awesome-icon v-if="busy" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
          Get my questions
        </button>
      </form>

      <form v-else-if="!preview" class="card p-8 space-y-5" @submit.prevent="submit">
        <label v-for="(q, i) in questions" :key="i" class="block">
          <span class="block text-sm font-medium text-brand-charcoal mb-2">{{ i + 1 }}. {{ q }}</span>
          <textarea v-model="answers[i]" rows="5" maxlength="3000" class="input w-full" placeholder="Type your answer as you would say it" />
        </label>
        <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
        <button type="submit" class="btn-primary w-full" :disabled="busy">
          <font-awesome-icon v-if="busy" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
          Get feedback
        </button>
      </form>

      <template v-else>
        <section class="card p-8">
          <h2 class="text-lg font-semibold text-brand-charcoal mb-2">Summary</h2>
          <p class="text-neutral-body">{{ result?.summary ?? preview.summary }}</p>
          <p v-if="!result" class="text-sm text-neutral-body mt-3">Feedback on {{ preview.answers }} answers and {{ preview.tips }} tips are ready.</p>
        </section>

        <FreeToolEmailGate v-if="!result" :busy="busy" :error="error" label="Get the feedback on each answer" @unlock="unlock" />

        <template v-else>
          <section v-for="(q, i) in result.questions" :key="i" class="card p-8">
            <h2 class="text-base font-semibold text-brand-charcoal mb-2">{{ i + 1 }}. {{ q }}</h2>
            <p class="text-neutral-body">{{ result.feedback[i] || 'No feedback for this answer.' }}</p>
          </section>
          <section v-if="result.tips.length" class="card p-8">
            <h2 class="text-lg font-semibold text-brand-charcoal mb-3">Tips</h2>
            <ul class="list-disc pl-5 space-y-2 text-neutral-body">
              <li v-for="(t, i) in result.tips" :key="i">{{ t }}</li>
            </ul>
          </section>
          <FreeToolCta tool="interview_check" />
        </template>
      </template>

      <p class="text-xs text-neutral-muted">
        Practice feedback from an AI model. It is not a score and does not predict whether you will be hired.
      </p>
      <button v-if="runId" type="button" class="text-sm text-brand-primary hover:underline" @click="reset">Start again</button>
    </div>
  </div>
</template>
