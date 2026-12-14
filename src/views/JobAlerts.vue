<script setup lang="ts">
import { ref } from 'vue'
import JobAlertPreferencesFields from '@/components/JobAlertPreferencesFields.vue'
import { JOB_ALERTS_EMAIL_WORDING_TEXT } from '@/lib/consent'
import { jobAlertsAPI, type JobAlertPreferences } from '@/lib/jobAlerts'

// Public opt-in. Double opt-in: the confirm email comes first and nothing else is sent
// until the link in it is used.
const email = ref('')
const prefs = ref<JobAlertPreferences>({ role: '', locations: [], remote: true, experience_level: 'entry_mid', frequency: 'weekly' })
const consent = ref(false)
const state = ref<'form' | 'submitting' | 'sent'>('form')
const error = ref<string | null>(null)

async function submit() {
  error.value = null
  if (!consent.value) {
    error.value = 'Please tick the box to get job alerts.'
    return
  }
  state.value = 'submitting'
  const r = await jobAlertsAPI.subscribe(email.value, prefs.value)
  if (r.ok) state.value = 'sent'
  else {
    error.value = r.error
    state.value = 'form'
  }
}
</script>

<template>
  <div class="min-h-screen bg-neutral-bg py-12 px-4 sm:px-6 lg:px-8">
    <div class="max-w-lg mx-auto card p-8">
      <template v-if="state === 'sent'">
        <div class="text-center">
          <font-awesome-icon :icon="['fas', 'envelope']" class="text-4xl text-brand-primary mb-6" aria-hidden="true" />
          <h1 class="text-2xl font-heading font-bold text-brand-charcoal mb-3">Check your inbox</h1>
          <p class="text-neutral-body">We sent a confirmation link to <strong>{{ email }}</strong>. Your alerts start once you confirm.</p>
        </div>
      </template>
      <form v-else class="flex flex-col gap-5" @submit.prevent="submit">
        <div>
          <h1 class="text-2xl font-heading font-bold text-brand-charcoal mb-2">
            <font-awesome-icon :icon="['fas', 'bell']" class="text-brand-primary mr-2" aria-hidden="true" />Free job alerts
          </h1>
          <p class="text-neutral-body text-sm">3 to 8 recent, matching jobs by email, daily or weekly. No account needed.</p>
        </div>
        <label class="block">
          <span class="text-sm font-medium text-brand-charcoal">Email</span>
          <input v-model="email" type="email" required maxlength="254" autocomplete="email" class="input w-full mt-1" />
        </label>
        <JobAlertPreferencesFields v-model="prefs" />
        <label class="flex items-start gap-2.5">
          <input v-model="consent" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 rounded border-neutral-border accent-brand-primary" />
          <span class="text-[13px] leading-snug text-neutral-body">{{ JOB_ALERTS_EMAIL_WORDING_TEXT }}</span>
        </label>
        <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
        <button type="submit" class="btn-primary w-full" :disabled="state === 'submitting'">
          <font-awesome-icon v-if="state === 'submitting'" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
          Get job alerts
        </button>
      </form>
    </div>
  </div>
</template>
