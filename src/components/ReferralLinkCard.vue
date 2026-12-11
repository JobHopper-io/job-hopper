<template>
  <div class="rounded-[16px] border border-neutral-border bg-white p-6">
    <div class="mb-4 flex items-center gap-2.5">
      <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-primary/10 text-brand-primary">
        <font-awesome-icon :icon="['fas', 'gift']" class="text-sm" aria-hidden="true" />
      </span>
      <h2 class="text-xl font-heading font-semibold text-brand-charcoal">Your referral link</h2>
    </div>
    <p class="text-sm text-neutral-body mb-4">Share Job-Hopper with friends who are looking for work.</p>

    <p v-if="loading" class="text-sm text-neutral-body">
      <font-awesome-icon :icon="['fas', 'spinner']" spin class="mr-2" />Loading…
    </p>
    <p v-else-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
    <template v-else-if="link">
      <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label for="referral-link" class="sr-only">Your referral link</label>
        <input id="referral-link" :value="link" readonly class="input w-full min-w-0 text-sm" @focus="selectAll" />
        <button type="button" class="btn-primary text-sm shrink-0" @click="copy">
          <font-awesome-icon :icon="['fas', copied ? 'check' : 'copy']" class="mr-1.5" aria-hidden="true" />
          {{ copied ? 'Copied' : 'Copy link' }}
        </button>
      </div>
      <p v-if="copyError" class="text-sm text-red-600 mt-2" role="alert">{{ copyError }}</p>
      <p class="text-sm text-neutral-body mt-3" aria-live="polite">
        {{ signups === 1 ? '1 person has' : `${signups} people have` }} signed up through your link.
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { referralLink, referralsAPI } from '@/lib/referrals'

const loading = ref(true)
const error = ref('')
const link = ref('')
const signups = ref(0)
const copied = ref(false)
const copyError = ref('')

const selectAll = (e: FocusEvent) => (e.target as HTMLInputElement).select()

async function copy() {
  try {
    await navigator.clipboard.writeText(link.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } catch {
    copyError.value = 'Could not copy. Select the link and copy it instead.'
  }
}

onMounted(async () => {
  const { data, error: err } = await referralsAPI.getMine()
  loading.value = false
  if (err || !data) {
    error.value = 'Your referral link could not be loaded.'
    return
  }
  link.value = referralLink(data.code)
  signups.value = data.signups
})
</script>
