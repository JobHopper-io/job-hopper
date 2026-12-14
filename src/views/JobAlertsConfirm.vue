<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { jobAlertsAPI } from '@/lib/jobAlerts'

// Double opt-in landing page. Opening it changes nothing (mail scanners prefetch links);
// the button confirms.
const route = useRoute()
const token = ref<string | null>(typeof route.query.token === 'string' ? route.query.token : null)
const state = ref<'ready' | 'submitting' | 'done' | 'invalid'>(token.value ? 'ready' : 'invalid')

onMounted(() => {
  if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname)
})

async function confirm() {
  if (!token.value) return
  state.value = 'submitting'
  state.value = (await jobAlertsAPI.confirm(token.value)).ok ? 'done' : 'invalid'
}
</script>

<template>
  <div class="min-h-screen bg-neutral-bg py-12 px-4 sm:px-6 lg:px-8">
    <div class="max-w-md mx-auto card p-8 text-center">
      <template v-if="state === 'done'">
        <font-awesome-icon :icon="['fas', 'circle-check']" class="text-4xl text-green-600 mb-6" aria-hidden="true" />
        <h1 class="text-2xl font-heading font-bold text-brand-charcoal mb-3">Your job alerts are on</h1>
        <p class="text-neutral-body mb-6">Each email has a link to change your preferences or unsubscribe.</p>
        <router-link to="/resume-check?utm_source=job_alerts&utm_campaign=job_alert_confirm" class="btn-primary w-full inline-block text-center">
          Check your resume while you wait
        </router-link>
      </template>
      <template v-else-if="state === 'invalid'">
        <font-awesome-icon :icon="['fas', 'exclamation-triangle']" class="text-4xl text-amber-500 mb-6" aria-hidden="true" />
        <h1 class="text-2xl font-heading font-bold text-brand-charcoal mb-3">This link has expired or was already used</h1>
        <p class="text-neutral-body mb-6">Confirm links work for 72 hours. You can sign up again.</p>
        <router-link to="/job-alerts" class="btn-primary w-full inline-block text-center">Set up job alerts</router-link>
      </template>
      <template v-else>
        <h1 class="text-2xl font-heading font-bold text-brand-charcoal mb-3">Confirm your job alerts</h1>
        <p class="text-neutral-body mb-6">One click and your first alert is on its way when matching jobs come in.</p>
        <button type="button" class="btn-primary w-full" :disabled="state === 'submitting'" @click="confirm">
          <font-awesome-icon v-if="state === 'submitting'" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
          Confirm
        </button>
      </template>
    </div>
  </div>
</template>
