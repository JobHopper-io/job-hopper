<script setup lang="ts">
import { computed } from 'vue'
import { CAREER_LEVEL_OPTIONS } from '@/lib/freemium'
import type { JobAlertPreferences } from '@/lib/jobAlerts'

// Role, locations, remote, level and frequency: shared by /job-alerts and its manage page.
const prefs = defineModel<JobAlertPreferences>({ required: true })

const locationsText = computed({
  get: () => prefs.value.locations.join('; '),
  set: (v: string) => {
    prefs.value.locations = v.split(/[;\n]/).map((l) => l.trim()).filter(Boolean).slice(0, 5)
  },
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <label class="block">
      <span class="text-sm font-medium text-brand-charcoal">Role</span>
      <input v-model="prefs.role" type="text" required minlength="2" maxlength="120" placeholder="e.g. Data Analyst" class="input w-full mt-1" />
    </label>
    <label class="block">
      <span class="text-sm font-medium text-brand-charcoal">Locations</span>
      <input v-model.lazy="locationsText" type="text" maxlength="420" placeholder="e.g. Austin, TX; Chicago, IL" class="input w-full mt-1" />
      <span class="text-xs text-neutral-body">Up to 5, separated by semicolons.</span>
    </label>
    <label class="flex items-center gap-2.5">
      <input v-model="prefs.remote" type="checkbox" class="h-4 w-4 rounded border-neutral-border accent-brand-primary" />
      <span class="text-sm text-neutral-body">Include remote jobs</span>
    </label>
    <label class="block">
      <span class="text-sm font-medium text-brand-charcoal">Experience level</span>
      <select v-model="prefs.experience_level" required class="input w-full mt-1">
        <option v-for="o in CAREER_LEVEL_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
      </select>
    </label>
    <fieldset>
      <legend class="text-sm font-medium text-brand-charcoal">How often</legend>
      <div class="flex gap-4 mt-1">
        <label v-for="f in (['daily', 'weekly'] as const)" :key="f" class="flex items-center gap-2 text-sm text-neutral-body">
          <input v-model="prefs.frequency" type="radio" :value="f" class="accent-brand-primary" />
          {{ f === 'daily' ? 'Daily' : 'Weekly' }}
        </label>
      </div>
    </fieldset>
  </div>
</template>
