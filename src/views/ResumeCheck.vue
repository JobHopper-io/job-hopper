<script setup lang="ts">
import { computed, ref } from 'vue'
import { MARKETING_EMAIL_WORDING_TEXT } from '@/lib/consent'
import {
  RESUME_CHECK_ACCEPT,
  RESUME_CHECK_SIGNUP_QUERY,
  resumeCheckAPI,
  resumeFileProblem,
  tagResumeCheckSignup,
  type FeedbackSection,
  type ResumeCheckFeedback,
  type ResumeCheckPreview,
} from '@/lib/resumeCheck'

const SECTION_LABELS: Record<FeedbackSection, string> = {
  skills: 'Skills',
  formatting: 'Formatting',
  achievements: 'Achievements',
  alignment: 'Fit with the job description',
}
const SECTIONS = Object.keys(SECTION_LABELS) as FeedbackSection[]

const file = ref<File | null>(null)
const jobDescription = ref('')
const running = ref(false)
const error = ref<string | null>(null)

const checkId = ref<string | null>(null)
const preview = ref<ResumeCheckPreview | null>(null)
const disclaimer = ref('')

const email = ref('')
const marketingConsent = ref(false)
const unlocking = ref(false)
const feedback = ref<ResumeCheckFeedback | null>(null)

const fileError = computed(() => (file.value ? resumeFileProblem(file.value) : null))

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  file.value = input.files?.[0] ?? null
  error.value = null
}

async function runCheck() {
  if (!file.value || fileError.value) return
  running.value = true
  error.value = null
  const { data, error: err } = await resumeCheckAPI.start(file.value, jobDescription.value)
  running.value = false
  if (err || !data) {
    error.value = err ?? 'Something went wrong. Please try again.'
    return
  }
  checkId.value = data.checkId
  preview.value = data.preview
  disclaimer.value = data.disclaimer
}

async function unlock() {
  if (!checkId.value) return
  unlocking.value = true
  error.value = null
  const { data, error: err } = await resumeCheckAPI.unlock(checkId.value, email.value, marketingConsent.value)
  unlocking.value = false
  if (err || !data) {
    error.value = err ?? 'Something went wrong. Please try again.'
    return
  }
  feedback.value = data.feedback
  disclaimer.value = data.disclaimer
}

function startOver() {
  file.value = null
  jobDescription.value = ''
  checkId.value = null
  preview.value = null
  feedback.value = null
  error.value = null
}
</script>

<template>
  <div class="min-h-screen bg-white py-16 px-4 sm:px-6 lg:px-8">
    <div class="max-w-2xl mx-auto">
      <h1 class="text-brand-charcoal mb-4 text-center">Resume Reality Check</h1>
      <p class="text-neutral-body mb-10 text-center">
        Free, preliminary feedback on your resume's skills, formatting and achievements, and how it lines up
        with a job you want. No account needed.
      </p>

      <!-- Step 1: upload -->
      <form v-if="!preview" class="card p-8 space-y-6" @submit.prevent="runCheck">
        <div>
          <label for="resume-file" class="block text-sm font-medium text-brand-charcoal mb-2">
            Your resume (PDF or Word .docx, up to 5 MB)
          </label>
          <input
            id="resume-file"
            type="file"
            :accept="RESUME_CHECK_ACCEPT"
            required
            class="block w-full text-sm text-neutral-body"
            aria-describedby="resume-file-help"
            @change="onFileChange"
          />
          <p v-if="fileError" class="mt-2 text-sm text-red-600" role="alert">{{ fileError }}</p>
          <p id="resume-file-help" class="mt-2 text-xs text-neutral-muted">
            <font-awesome-icon :icon="['fas', 'lock']" class="mr-1" aria-hidden="true" />
            Stored privately and deleted automatically within 24 hours.
          </p>
        </div>

        <div>
          <label for="job-description" class="block text-sm font-medium text-brand-charcoal mb-2">
            Target job description (optional)
          </label>
          <textarea
            id="job-description"
            v-model="jobDescription"
            rows="6"
            maxlength="15000"
            class="input"
            placeholder="Paste a job posting to see how well your resume lines up with it."
          />
        </div>

        <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>

        <button type="submit" class="btn-primary w-full" :disabled="!file || !!fileError || running">
          <font-awesome-icon v-if="running" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
          {{ running ? 'Reading your resume (up to a minute)…' : 'Check my resume' }}
        </button>
      </form>

      <!-- Step 2: preview + email -->
      <div v-else class="space-y-6">
        <section class="card p-8">
          <h2 class="text-lg font-semibold text-brand-charcoal mb-3">Your first read</h2>
          <p class="text-neutral-body">{{ preview.summary }}</p>
          <ul v-if="!feedback" class="mt-4 space-y-1 text-sm text-neutral-body">
            <template v-for="section in SECTIONS" :key="section">
              <li v-if="preview.counts[section] > 0">
                <font-awesome-icon :icon="['fas', 'file-lines']" class="mr-2 opacity-70" aria-hidden="true" />
                {{ SECTION_LABELS[section] }}: {{ preview.counts[section] }}
                {{ preview.counts[section] === 1 ? 'suggestion' : 'suggestions' }}
              </li>
            </template>
          </ul>
        </section>

        <form v-if="!feedback" class="card p-8 space-y-4" @submit.prevent="unlock">
          <h2 class="text-lg font-semibold text-brand-charcoal">Get the full feedback</h2>
          <p class="text-sm text-neutral-body">Enter your email to see every suggestion.</p>
          <div>
            <label for="check-email" class="block text-sm font-medium text-brand-charcoal mb-2">Email</label>
            <input
              id="check-email"
              v-model="email"
              type="email"
              required
              autocomplete="email"
              class="input"
              placeholder="your.email@example.com"
            />
          </div>
          <label class="flex items-start gap-2 text-sm text-neutral-body">
            <input v-model="marketingConsent" type="checkbox" class="mt-1" />
            <span>{{ MARKETING_EMAIL_WORDING_TEXT }}</span>
          </label>
          <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
          <button type="submit" class="btn-primary w-full" :disabled="unlocking">
            <font-awesome-icon v-if="unlocking" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
            Show my full feedback
          </button>
        </form>

        <template v-else>
          <template v-for="section in SECTIONS" :key="section">
            <section v-if="feedback[section].length" class="card p-8">
              <h2 class="text-lg font-semibold text-brand-charcoal mb-3">{{ SECTION_LABELS[section] }}</h2>
              <ul class="list-disc pl-5 space-y-2 text-neutral-body">
                <li v-for="(point, i) in feedback[section]" :key="i">{{ point }}</li>
              </ul>
            </section>
          </template>

          <section class="card p-8 bg-brand-primary/5">
            <h2 class="text-lg font-semibold text-brand-charcoal mb-2">Want advice for a specific job?</h2>
            <p class="text-neutral-body mb-4">
              A Job-Hopper account matches you to open roles and gives resume advice tailored to each job. Free
              accounts include a few advice requests; Core and Premium include more every day.
            </p>
            <router-link
              :to="{ path: '/register', query: RESUME_CHECK_SIGNUP_QUERY }"
              class="btn-primary inline-block"
              @click="tagResumeCheckSignup"
            >
              Create a free account
            </router-link>
          </section>
        </template>

        <p class="text-xs text-neutral-muted">{{ disclaimer }}</p>
        <button type="button" class="text-sm text-brand-primary hover:underline" @click="startOver">
          Check another resume
        </button>
      </div>
    </div>
  </div>
</template>
