<script setup lang="ts">
import { ref } from 'vue'
import { MARKETING_EMAIL_WORDING_TEXT } from '@/lib/consent'

// Email gate shared by the free tools: the full result needs an email; the marketing
// opt-in is optional and starts unticked.
defineProps<{ busy: boolean; error: string | null; label: string }>()
const emit = defineEmits<{ unlock: [email: string, marketingConsent: boolean] }>()
const email = ref('')
const marketingConsent = ref(false)
</script>

<template>
  <form class="card p-8 space-y-4" @submit.prevent="emit('unlock', email, marketingConsent)">
    <h2 class="text-lg font-semibold text-brand-charcoal">{{ label }}</h2>
    <p class="text-sm text-neutral-body">Enter your email to see the full result.</p>
    <label class="block">
      <span class="block text-sm font-medium text-brand-charcoal mb-2">Email</span>
      <input v-model="email" type="email" required maxlength="254" autocomplete="email" class="input w-full" placeholder="your.email@example.com" />
    </label>
    <label class="flex items-start gap-2 text-sm text-neutral-body">
      <input v-model="marketingConsent" type="checkbox" class="mt-1" />
      <span>{{ MARKETING_EMAIL_WORDING_TEXT }}</span>
    </label>
    <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
    <button type="submit" class="btn-primary w-full" :disabled="busy">
      <font-awesome-icon v-if="busy" :icon="['fas', 'spinner']" spin class="mr-2" aria-hidden="true" />
      Show my full result
    </button>
  </form>
</template>
