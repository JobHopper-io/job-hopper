<template>
  <main class="max-w-2xl mx-auto px-4 sm:px-6 py-12">
    <h1 class="text-2xl sm:text-3xl font-heading font-semibold text-brand-charcoal mb-2">Become a Job-Hopper ambassador</h1>
    <p class="text-sm text-neutral-body mb-8">
      Career coaches, creators, alumni and university ambassadors can share Job-Hopper with their audience through
      their own link. Tell us about yourself and we'll get back to you.
    </p>

    <div v-if="submitted" class="rounded-[16px] border border-neutral-border bg-white p-6" role="status">
      <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">Thanks, we got your application</h2>
      <p class="text-sm text-neutral-body">
        Our team reviews every application. Once you're approved, sign in with {{ form.email }} and open
        <router-link to="/ambassador" class="text-brand-primary hover:underline">your ambassador page</router-link>
        to get your link.
      </p>
    </div>

    <form v-else class="space-y-5 rounded-[16px] border border-neutral-border bg-white p-6" novalidate @submit.prevent="submit">
      <div>
        <label for="amb-name" class="block text-sm font-medium text-brand-charcoal mb-1">Name</label>
        <input id="amb-name" v-model="form.name" type="text" required maxlength="200" autocomplete="name" class="input w-full" />
      </div>
      <div>
        <label for="amb-email" class="block text-sm font-medium text-brand-charcoal mb-1">Email</label>
        <input id="amb-email" v-model="form.email" type="email" required maxlength="320" autocomplete="email" class="input w-full" />
      </div>
      <div>
        <label for="amb-type" class="block text-sm font-medium text-brand-charcoal mb-1">I am a</label>
        <select id="amb-type" v-model="form.type" required class="input w-full">
          <option v-for="o in AMBASSADOR_TYPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </div>
      <div>
        <label for="amb-audience" class="block text-sm font-medium text-brand-charcoal mb-1">Audience size (optional)</label>
        <input id="amb-audience" v-model="form.audienceSize" type="number" min="0" step="1" inputmode="numeric" class="input w-full" aria-describedby="amb-audience-help" />
        <p id="amb-audience-help" class="text-xs text-neutral-muted mt-1">Followers, subscribers, clients or students you reach.</p>
      </div>
      <div>
        <label for="amb-links" class="block text-sm font-medium text-brand-charcoal mb-1">Links (optional)</label>
        <textarea id="amb-links" v-model="form.links" rows="3" class="input w-full" aria-describedby="amb-links-help" />
        <p id="amb-links-help" class="text-xs text-neutral-muted mt-1">Website, LinkedIn, channel: one per line, starting with https://.</p>
      </div>
      <div>
        <label for="amb-why" class="block text-sm font-medium text-brand-charcoal mb-1">Why do you want to share Job-Hopper? (optional)</label>
        <textarea id="amb-why" v-model="form.why" rows="4" maxlength="2000" class="input w-full" />
      </div>

      <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
      <button type="submit" class="btn-primary" :disabled="submitting">
        <font-awesome-icon v-if="submitting" :icon="['fas', 'spinner']" spin class="mr-2" />Send application
      </button>
    </form>
  </main>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { AMBASSADOR_TYPE_OPTIONS, referralsAPI, type AmbassadorType } from '@/lib/referrals'

const form = reactive({
  name: '',
  email: '',
  type: 'career_coach' as AmbassadorType,
  audienceSize: '' as string | number,
  links: '',
  why: '',
})
const submitting = ref(false)
const submitted = ref(false)
const error = ref('')

async function submit() {
  error.value = ''
  const links = form.links.split('\n').map((l) => l.trim()).filter(Boolean)
  const audience = form.audienceSize === '' ? null : Number(form.audienceSize)
  if (!form.name.trim()) return void (error.value = 'Please enter your name.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return void (error.value = 'Please enter a valid email.')
  if (audience !== null && (!Number.isInteger(audience) || audience < 0)) return void (error.value = 'Audience size must be a whole number.')
  if (links.length > 10) return void (error.value = 'Please list at most 10 links.')
  if (links.some((l) => !/^https?:\/\/\S+$/i.test(l))) return void (error.value = 'Each link must start with https:// (or http://).')

  submitting.value = true
  const { error: err } = await referralsAPI.applyAsAmbassador({
    name: form.name, email: form.email, type: form.type, audienceSize: audience, links, why: form.why,
  })
  submitting.value = false
  if (err) {
    error.value = 'Your application could not be sent. Please try again.'
    return
  }
  submitted.value = true
}
</script>
