<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import JobAlertPreferencesFields from '@/components/JobAlertPreferencesFields.vue'
import { jobAlertsAPI, type JobAlertPreferences } from '@/lib/jobAlerts'

// "Manage preferences" from an alert email. The token is the email's signed unsubscribe
// token; it stays in component state only.
const route = useRoute()
const token = ref<string | null>(typeof route.query.token === 'string' ? route.query.token : null)
const state = ref<'loading' | 'ready' | 'saving' | 'saved' | 'unsubscribed' | 'invalid' | 'inactive'>('loading')
const prefs = ref<JobAlertPreferences | null>(null)
const error = ref<string | null>(null)

onMounted(async () => {
  if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname)
  if (!token.value) {
    state.value = 'invalid'
    return
  }
  const r = await jobAlertsAPI.get(token.value)
  if (!r.ok) {
    state.value = 'invalid'
    return
  }
  const { status, ...p } = r.subscription
  prefs.value = p
  state.value = status === 'active' ? 'ready' : 'inactive'
})

async function save() {
  if (!token.value || !prefs.value) return
  error.value = null
  state.value = 'saving'
  const r = await jobAlertsAPI.update(token.value, prefs.value)
  state.value = r.ok ? 'saved' : 'ready'
  if (!r.ok) error.value = r.error
}

async function unsubscribe() {
  if (!token.value) return
  const r = await jobAlertsAPI.unsubscribe(token.value)
  if (r.ok) state.value = 'unsubscribed'
  else error.value = r.error
}
</script>

<template>
  <div class="min-h-screen bg-neutral-bg py-12 px-4 sm:px-6 lg:px-8">
    <div class="max-w-lg mx-auto card p-8">
      <div v-if="state === 'loading'" class="text-center">
        <font-awesome-icon :icon="['fas', 'spinner']" spin class="text-2xl text-brand-primary" aria-label="Loading" />
      </div>
      <div v-else-if="state === 'invalid'" class="text-center">
        <h1 class="text-2xl font-heading font-bold text-brand-charcoal mb-3">This link has expired or isn’t valid</h1>
        <router-link to="/job-alerts" class="text-brand-primary hover:underline">Set up job alerts</router-link>
      </div>
      <div v-else-if="state === 'unsubscribed' || state === 'inactive'" class="text-center">
        <font-awesome-icon :icon="['fas', 'bell-slash']" class="text-4xl text-neutral-body mb-6" aria-hidden="true" />
        <h1 class="text-2xl font-heading font-bold text-brand-charcoal mb-3">Job alerts are off</h1>
        <p class="text-neutral-body mb-6">You won’t get job alerts or other marketing emails from us.</p>
        <router-link to="/job-alerts" class="text-brand-primary hover:underline">Turn job alerts back on</router-link>
      </div>
      <form v-else-if="prefs" class="flex flex-col gap-5" @submit.prevent="save">
        <h1 class="text-2xl font-heading font-bold text-brand-charcoal">Your job alerts</h1>
        <JobAlertPreferencesFields v-model="prefs" />
        <p v-if="state === 'saved'" class="text-sm text-green-700" role="status">Saved. Your next alert uses these preferences.</p>
        <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
        <button type="submit" class="btn-primary w-full" :disabled="state === 'saving'">
          <font-awesome-icon v-if="state === 'saving'" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
          Save preferences
        </button>
        <button type="button" class="text-sm text-neutral-body hover:underline" @click="unsubscribe">Unsubscribe from job alerts</button>
      </form>
    </div>
  </div>
</template>
