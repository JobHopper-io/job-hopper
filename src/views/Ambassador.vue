<template>
  <main class="max-w-3xl mx-auto px-4 sm:px-6 py-12">
    <h1 class="text-2xl sm:text-3xl font-heading font-semibold text-brand-charcoal mb-6">Your ambassador page</h1>

    <p v-if="loading" class="text-sm text-neutral-body">
      <font-awesome-icon :icon="['fas', 'spinner']" spin class="mr-2" />Loading…
    </p>
    <p v-else-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>

    <div v-else-if="!summary" class="rounded-[16px] border border-neutral-border bg-white p-6 text-sm text-neutral-body">
      <p class="mb-2">This account isn't an approved ambassador yet.</p>
      <p>
        Sign in with the email you applied with (and confirm it). Haven't applied?
        <router-link to="/ambassadors/apply" class="text-brand-primary hover:underline">Apply here</router-link>.
      </p>
    </div>

    <template v-else>
      <section class="rounded-[16px] border border-neutral-border bg-white p-6 mb-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-3">Your link</h2>
        <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label for="ambassador-link" class="sr-only">Your ambassador link</label>
          <input id="ambassador-link" :value="link" readonly class="input w-full min-w-0 text-sm" />
          <button type="button" class="btn-primary text-sm shrink-0" @click="copy">
            <font-awesome-icon :icon="['fas', copied ? 'check' : 'copy']" class="mr-1.5" aria-hidden="true" />
            {{ copied ? 'Copied' : 'Copy link' }}
          </button>
        </div>
      </section>

      <section class="rounded-[16px] border border-neutral-border bg-white p-6">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-3">Results</h2>
        <dl class="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
          <div v-for="s in stats" :key="s.label">
            <dt class="text-neutral-muted">{{ s.label }}</dt>
            <dd class="text-2xl font-semibold text-brand-charcoal tabular-nums">{{ s.value }}</dd>
          </div>
        </dl>
        <p class="text-xs text-neutral-muted mt-4">
          A reward becomes eligible when someone you referred has paid and stayed subscribed for 30 days with no
          refund. Eligible rewards are reviewed by our team; approved rewards are paid out by hand.
        </p>
      </section>
    </template>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { referralLink, referralsAPI, type AmbassadorSummary } from '@/lib/referrals'

const loading = ref(true)
const error = ref('')
const summary = ref<AmbassadorSummary | null>(null)
const copied = ref(false)

const link = computed(() => (summary.value ? referralLink(summary.value.code) : ''))
const stats = computed(() => {
  const s = summary.value
  if (!s) return []
  return [
    { label: 'Signups', value: s.signups },
    { label: 'Paid conversions', value: s.paid },
    { label: 'In 30-day window', value: s.waiting },
    { label: 'Rewards eligible', value: s.eligible },
    { label: 'Rewards approved', value: s.approved_cents ? `${s.approved} ($${(s.approved_cents / 100).toFixed(2)})` : s.approved },
    { label: 'Not rewarded', value: s.rejected },
  ]
})

async function copy() {
  try {
    await navigator.clipboard.writeText(link.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } catch {
    // Clipboard blocked: the link is in the field to copy by hand.
  }
}

onMounted(async () => {
  const { data, error: err } = await referralsAPI.getAmbassadorSummary()
  loading.value = false
  if (err) error.value = 'Your ambassador page could not be loaded.'
  summary.value = data
})
</script>
