<script setup lang="ts">
import { ref, onMounted, onActivated, watch, nextTick, computed } from 'vue'
import { useRoute } from 'vue-router'
import { storeToRefs } from 'pinia'
import { profileAPI } from '@/lib/profile'
import { MARKETING_EMAIL_WORDING_TEXT } from '@/lib/consent'
import { resumeProductsAPI } from '@/lib/resumeProducts'
import {
  notificationsAPI,
  allowedJobMatchFrequencyOptions,
  clampJobMatchFrequency,
} from '@/lib/notifications'
import type {
  JobMatchEmailFrequency,
  NotificationSettings,
  NotificationSettingsUpdate,
  ResumeProduct,
} from '@/types/database'
import { ROLE_CATEGORIES, type RoleCategoryValue } from '@/lib/roleCategories'
import { CAREER_LEVEL_OPTIONS, type FreemiumBasePlanTierKey } from '@/lib/freemium'
import { useUserStore } from '@/stores/user'
import ResumeUploader from '@/components/ResumeUploader.vue'
import ResumeAdviceModal from '@/components/ResumeAdviceModal.vue'
import PreferredLocationsInput from '@/components/PreferredLocationsInput.vue'
import LocationRadiusInput from '@/components/LocationRadiusInput.vue'
import TagInput from '@/components/TagInput.vue'
import ReferralLinkCard from '@/components/ReferralLinkCard.vue'
import { splitTagsField, joinTagsField } from '@/lib/tags'

const route = useRoute()
const userStore = useUserStore()
const { profile, basePlan, baseTier, isLoading } = storeToRefs(userStore)

const allowedFrequencyOptions = computed(() => allowedJobMatchFrequencyOptions(baseTier.value))

const unsubscribeMessage = computed(() => {
  const q = route.query.unsubscribe
  if (q === 'success') return { type: 'success' as const, text: 'You have been unsubscribed from all emails.' }
  if (q === 'invalid') return { type: 'warning' as const, text: 'That unsubscribe link is invalid or has expired.' }
  if (q === 'error') return { type: 'error' as const, text: 'Something went wrong. Please try again from your profile.' }
  return null
})

type NotificationSettingsView = Pick<
  NotificationSettings,
  | 'job_match_email_enabled'
  | 'job_match_email_frequency'
  | 'subscription_updates_email_enabled'
  | 'system_announcements_email_enabled'
  | 'email_unsubscribed_at'
>
const notificationSettings = ref<NotificationSettingsView | null>(null)
const notificationSettingsLoading = ref(true)
const notificationSettingsSaving = ref(false)

const initialLoadDone = ref(false)
const isSaving = ref(false)
const saveSuccess = ref(false)
/** When true, form refs are being updated from profile (e.g. after save); skip triggering another save. */
const isSyncingFromProfile = ref(false)

// Profile fields
const currentJobTitle = ref('')
/** Displayed as removable tags; stored as one comma-joined string (profiles.target_job_title) -
 * the matching algorithm already splits on comma/slash/pipe into separate title alternatives
 * (see phrase-matching.ts's splitFieldAlternatives), so no schema change was needed for this. */
const targetJobTitles = ref<string[]>([])
// Job-matching tier; changing it re-scopes which jobs the matcher considers.
const careerLevel = ref<FreemiumBasePlanTierKey | ''>('')
const yearsOfExperience = ref<number | null>(null)
const currentIndustry = ref('')
const targetRoleCategories = ref<RoleCategoryValue[]>([])
const desiredSalaryMin = ref<number | null>(null)
const desiredSalaryMax = ref<number | null>(null)
const preferredLocations = ref<string[]>([])
const openToRelocation = ref(false)
const openToRemote = ref(false)
const locationRadiusMiles = ref<number | null>(null)
const requiresUsSponsorship = ref<boolean | null>(null)
const recruiterVisible = ref(false)
const currentEmployer = ref('')

const resumeUpgradePurchase = ref<ResumeProduct | null>(null)
const resumeUpgradeModalOpen = ref(false)

async function loadResumeUpgradePurchase() {
  const { data, error } = await resumeProductsAPI.getResumeUpgradePurchase()
  if (!error) {
    resumeUpgradePurchase.value = data
  }
}

/** Same rules as job cards: purchased and not cancelled → show View + modal. */
const showResumeUpgradeAdviceButton = computed(() => {
  const p = resumeUpgradePurchase.value
  return !!p && p.status !== 'cancelled'
})

function syncFormFromProfile() {
  const p = profile.value
  if (!p) return
  currentJobTitle.value = p.current_job_title || ''
  targetJobTitles.value = splitTagsField(p.target_job_title)
  careerLevel.value = (p.career_level as FreemiumBasePlanTierKey | null) ?? ''
  yearsOfExperience.value = p.years_of_experience ?? null
  currentIndustry.value = p.current_industry || ''
  targetRoleCategories.value = (p.target_role_categories ?? []).filter(
    (v): v is RoleCategoryValue => ROLE_CATEGORIES.some((r) => r.value === v)
  )
  desiredSalaryMin.value = p.desired_salary_min ?? null
  desiredSalaryMax.value = p.desired_salary_max ?? null
  preferredLocations.value = p.preferred_locations || []
  openToRelocation.value = p.open_to_relocation || false
  openToRemote.value = p.open_to_remote || false
  locationRadiusMiles.value =
    typeof p.location_radius_miles === 'number' && !Number.isNaN(p.location_radius_miles)
      ? p.location_radius_miles
      : null
  requiresUsSponsorship.value =
    typeof p.requires_us_sponsorship === 'boolean' ? p.requires_us_sponsorship : null
  recruiterVisible.value = p.recruiter_visible || false
  currentEmployer.value = p.current_employer || ''
}

// Sync from store only when the profile row first appears or the user id changes.
// Do not re-sync on every `profile` update: autosave + Supabase Realtime both refresh
// the store and would overwrite local input state while the user is typing.
watch(
  () => profile.value?.id,
  (id) => {
    if (!id) return
    isSyncingFromProfile.value = true
    syncFormFromProfile()
    nextTick(() => {
      isSyncingFromProfile.value = false
    })
  },
  { immediate: true },
)

onMounted(() => {
  // This boolean is used to determine if the auto-save feature should be enabled.
  nextTick(() => {
    initialLoadDone.value = true
  })
  loadNotificationSettings()
  void loadMarketingConsent()
  void loadResumeUpgradePurchase()
})

onActivated(() => {
  void loadResumeUpgradePurchase()
})

function pickNotificationSettingsView(data: NotificationSettings): NotificationSettingsView {
  const {
    job_match_email_enabled,
    job_match_email_frequency,
    subscription_updates_email_enabled,
    system_announcements_email_enabled,
    email_unsubscribed_at,
  } = data
  return {
    job_match_email_enabled,
    job_match_email_frequency,
    subscription_updates_email_enabled,
    system_announcements_email_enabled,
    email_unsubscribed_at,
  }
}

async function loadNotificationSettings() {
  notificationSettingsLoading.value = true
  try {
    const { data } = await notificationsAPI.getNotificationSettings()
    if (!data) return
    notificationSettings.value = pickNotificationSettingsView(data)

    // A tier downgrade (e.g. Premium -> Free) can leave a stale frequency the
    // current tier no longer allows (server-side send is clamped too; this just
    // keeps the stored preference and the UI honest going forward).
    const clamped = clampJobMatchFrequency(data.job_match_email_frequency, baseTier.value)
    if (clamped !== data.job_match_email_frequency) {
      await saveNotificationSettings({ job_match_email_frequency: clamped })
    }
  } finally {
    notificationSettingsLoading.value = false
  }
}

async function saveNotificationSettings(updates: Partial<NotificationSettingsUpdate>) {
  if (!notificationSettings.value) return
  notificationSettingsSaving.value = true
  try {
    const { data, error } = await notificationsAPI.updateNotificationSettings(updates)
    if (!error && data) notificationSettings.value = pickNotificationSettingsView(data)
  } finally {
    notificationSettingsSaving.value = false
  }
}

// Marketing emails: effective consent (current_marketing_consent). Each change appends a
// consent_records row; a legacy signup checkbox doesn't count, so it starts off for them.
const marketingConsent = ref<boolean | null>(null)
const marketingConsentSaving = ref(false)

async function loadMarketingConsent() {
  const { data, error } = await notificationsAPI.getMarketingConsent()
  if (error) console.error('Failed to load marketing consent:', error)
  marketingConsent.value = data
}

async function toggleMarketingConsent() {
  if (marketingConsent.value === null) return
  marketingConsentSaving.value = true
  try {
    const { error } = await notificationsAPI.setMarketingConsent(!marketingConsent.value)
    if (error) console.error('Failed to update marketing consent:', error)
    await loadMarketingConsent()
  } finally {
    marketingConsentSaving.value = false
  }
}

async function setUnsubscribedFromAll(unsubscribed: boolean) {
  if (!notificationSettings.value) return
  notificationSettingsSaving.value = true
  try {
    const { data, error } = await notificationsAPI.setUnsubscribedFromAll(unsubscribed)
    if (error) console.error('Failed to update email unsubscribe:', error)
    if (data) notificationSettings.value = pickNotificationSettingsView(data)
  } finally {
    notificationSettingsSaving.value = false
  }
}

const toggleRoleCategory = (value: RoleCategoryValue) => {
  const index = targetRoleCategories.value.indexOf(value)
  if (index > -1) {
    targetRoleCategories.value.splice(index, 1)
  } else {
    targetRoleCategories.value.push(value)
  }
}

let saveTimeout: ReturnType<typeof setTimeout> | null = null

const saveProfile = async () => {
  if (saveTimeout) {
    clearTimeout(saveTimeout)
    saveTimeout = null
  }
  try {
    isSaving.value = true
    saveSuccess.value = false

    const { data, error } = await profileAPI.updateProfile({
      current_job_title: currentJobTitle.value,
      target_job_title: joinTagsField(targetJobTitles.value),
      career_level: careerLevel.value || undefined,
      years_of_experience: yearsOfExperience.value ?? undefined,
      current_industry: currentIndustry.value,
      target_role_categories: targetRoleCategories.value,
      desired_salary_min: desiredSalaryMin.value ?? undefined,
      desired_salary_max: desiredSalaryMax.value ?? undefined,
      preferred_locations: preferredLocations.value,
      open_to_relocation: openToRelocation.value,
      open_to_remote: openToRemote.value,
      location_radius_miles: locationRadiusMiles.value ?? undefined,
      requires_us_sponsorship:
        requiresUsSponsorship.value === null ? undefined : requiresUsSponsorship.value,
      recruiter_visible: recruiterVisible.value,
      current_employer: currentEmployer.value,
    })
    if (error) throw error

    // Reflect the saved row in the shared store immediately, instead of waiting on
    // the Supabase Realtime round-trip — other views (dashboard, header) read profile
    // from the same store and should see the change right away.
    if (data) userStore.profile = data

    saveSuccess.value = true
    setTimeout(() => {
      saveSuccess.value = false
    }, 2000)
  } catch (error) {
    console.error('Error saving profile:', error)
  } finally {
    isSaving.value = false
  }
}

const debouncedSave = () => {
  if (saveTimeout) clearTimeout(saveTimeout)
  saveTimeout = setTimeout(saveProfile, 600)
}

// Auto-save when any profile field changes (after initial load)
watch(
  () => ({
    currentJobTitle: currentJobTitle.value,
    targetJobTitles: [...targetJobTitles.value],
    careerLevel: careerLevel.value,
    yearsOfExperience: yearsOfExperience.value,
    currentIndustry: currentIndustry.value,
    targetRoleCategories: [...(targetRoleCategories.value ?? [])],
    desiredSalaryMin: desiredSalaryMin.value,
    desiredSalaryMax: desiredSalaryMax.value,
    preferredLocations: [...(preferredLocations.value ?? [])],
    openToRelocation: openToRelocation.value,
    openToRemote: openToRemote.value,
    locationRadiusMiles: locationRadiusMiles.value,
    requiresUsSponsorship: requiresUsSponsorship.value,
    recruiterVisible: recruiterVisible.value,
    currentEmployer: currentEmployer.value,
  }),
  () => {
    if (initialLoadDone.value && !isSyncingFromProfile.value) debouncedSave()
  },
  { deep: true }
)
</script>

<template>
  <div class="app-warm-bg min-h-screen py-8 px-4 sm:px-6 lg:px-8">
    <div class="max-w-4xl mx-auto">
      <div class="sticky top-4 z-10 mb-8 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 class="text-3xl font-heading font-bold text-brand-charcoal">Your Profile</h1>
          <p class="mt-1 text-sm text-neutral-body">
            Keep this up to date — your matches, resume advice, and Hiring Intel all draw from it.
          </p>
        </div>
        <Transition
          enter-active-class="transition-opacity duration-150"
          leave-active-class="transition-opacity duration-300"
          enter-from-class="opacity-0"
          leave-to-class="opacity-0"
        >
          <span
            v-if="isSaving || saveSuccess"
            class="inline-flex items-center gap-2 rounded-[12px] border border-neutral-border bg-white/95 px-3 py-1.5 text-sm shadow-sm backdrop-blur"
          >
            <template v-if="isSaving">
              <font-awesome-icon :icon="['fas', 'spinner']" spin class="h-3.5 w-3.5 text-brand-primary" aria-hidden="true" />
              <span class="text-neutral-body">Saving...</span>
            </template>
            <template v-else>
              <font-awesome-icon :icon="['fas', 'circle-check']" class="h-3.5 w-3.5 text-brand-success" aria-hidden="true" />
              <span class="text-brand-success font-medium">All changes saved</span>
            </template>
          </span>
        </Transition>
      </div>

      <div v-if="isLoading" class="text-center py-12">
        <font-awesome-icon
          :icon="['fas', 'spinner']"
          spin
          class="h-8 w-8 text-brand-primary mx-auto mb-4"
          aria-hidden="true"
        />
        <p class="text-neutral-body">Loading...</p>
      </div>

      <div v-else class="space-y-6">
        <!-- Unsubscribe query param message -->
        <div
          v-if="unsubscribeMessage"
          :class="[
            'p-4 rounded-[12px]',
            unsubscribeMessage.type === 'success' && 'bg-green-50 text-green-800',
            unsubscribeMessage.type === 'warning' && 'bg-amber-50 text-amber-800',
            unsubscribeMessage.type === 'error' && 'bg-red-50 text-red-800'
          ]"
        >
          {{ unsubscribeMessage.text }}
        </div>

        <!-- Subscription Info -->
        <div class="rounded-[16px] border border-[#FBE3B0] bg-[#FFF4E0] p-6 shadow-md">
          <div class="mb-4 flex items-center gap-2.5">
            <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/70 text-brand-primary">
              <font-awesome-icon :icon="['fas', 'crown']" class="text-sm" aria-hidden="true" />
            </span>
            <h2 class="text-xl font-heading font-semibold text-brand-charcoal">Current Subscription</h2>
          </div>
          <div v-if="basePlan">
            <p class="text-neutral-body">
              <span class="font-semibold">Plan:</span> {{ basePlan?.display_name }}
            </p>
          </div>
          <div v-else>
            <p class="text-neutral-body">No active plan</p>
          </div>
          <router-link to="/billing" class="text-sm text-brand-primary font-medium mt-2 inline-block hover:underline">
            Manage Subscription
          </router-link>
        </div>

        <!-- About You -->
        <div class="rounded-[16px] border border-neutral-border bg-white p-6">
          <div class="mb-4 flex items-center gap-2.5">
            <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-primary/10 text-brand-primary">
              <font-awesome-icon :icon="['fas', 'user-tie']" class="text-sm" aria-hidden="true" />
            </span>
            <h2 class="text-xl font-heading font-semibold text-brand-charcoal">About You</h2>
          </div>
          <div class="space-y-4">
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label class="block text-sm font-medium text-brand-charcoal mb-2">Current job title</label>
                <input v-model="currentJobTitle" type="text" class="input" />
              </div>
              <div>
                <label class="block text-sm font-medium text-brand-charcoal mb-2">Years of experience</label>
                <input v-model.number="yearsOfExperience" type="number" min="0" class="input" />
              </div>
            </div>
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label for="profile-career-level" class="block text-sm font-medium text-brand-charcoal mb-2">
                  Career level
                </label>
                <select id="profile-career-level" v-model="careerLevel" class="input">
                  <option disabled value="">Select a level</option>
                  <option v-for="opt in CAREER_LEVEL_OPTIONS" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
              </div>
              <div>
                <label class="block text-sm font-medium text-brand-charcoal mb-2">Current industry</label>
                <input v-model="currentIndustry" type="text" class="input" />
              </div>
            </div>
            <p class="text-xs text-neutral-body -mt-2">
              Career level determines which jobs we match you with, on any plan.
            </p>
            <div>
              <p class="block text-sm font-medium text-brand-charcoal mb-2">
                Do you require sponsorship to work in the United States?
              </p>
              <div class="flex flex-col sm:flex-row gap-3">
                <label class="inline-flex items-center gap-2">
                  <input
                    v-model="requiresUsSponsorship"
                    type="radio"
                    :value="true"
                    class="w-4 h-4"
                  />
                  <span class="text-sm text-neutral-body">Yes, I require sponsorship</span>
                </label>
                <label class="inline-flex items-center gap-2">
                  <input
                    v-model="requiresUsSponsorship"
                    type="radio"
                    :value="false"
                    class="w-4 h-4"
                  />
                  <span class="text-sm text-neutral-body">No, I do not require sponsorship</span>
                </label>
              </div>
            </div>
            <div>
              <label class="inline-flex items-center gap-2">
                <input v-model="recruiterVisible" type="checkbox" class="w-4 h-4" />
                <span class="text-sm font-medium text-brand-charcoal">Make me visible to recruiters</span>
              </label>
              <p class="text-xs text-neutral-body mt-1">
                Employers browsing Job Hopper can see your title, skills, and general location — never your name or resume up front. Your current employer will never see this.
              </p>
              <div v-if="recruiterVisible" class="mt-3">
                <label class="block text-sm font-medium text-brand-charcoal mb-2">Current employer</label>
                <input
                  v-model="currentEmployer"
                  type="text"
                  class="input"
                  placeholder="So we know who to exclude from seeing you"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- Resume -->
        <div class="rounded-[16px] border border-neutral-border bg-white p-6">
          <div class="mb-4 flex items-center gap-2.5">
            <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-primary/10 text-brand-primary">
              <font-awesome-icon :icon="['fas', 'clipboard-list']" class="text-sm" aria-hidden="true" />
            </span>
            <h2 class="text-xl font-heading font-semibold text-brand-charcoal">Resume</h2>
          </div>
          <p class="text-sm text-neutral-body mb-4">
            A resume helps our matching engine understand your skills and experience. You can view your current resume or upload a new one.
          </p>
          <ResumeUploader
            :resume-bucket-key="profile?.resume_bucket_key ?? null"
            :auto-upload="true"
            input-id="profile-resume-upload"
            @uploaded="userStore.refreshProfile"
          />
          <div
            v-if="showResumeUpgradeAdviceButton"
            class="mt-6 flex flex-wrap items-center gap-2 border-t border-neutral-border pt-6"
          >
            <button
              type="button"
              class="btn-secondary text-sm"
              @click="resumeUpgradeModalOpen = true"
            >
              View resume advice
            </button>
            <p
              v-if="resumeUpgradePurchase?.status === 'pending'"
              class="text-xs text-neutral-body"
            >
              Generating resume advice
            </p>
          </div>
          <ResumeAdviceModal
            :open="resumeUpgradeModalOpen"
            modal-title="Your resume advice"
            :advice-text="resumeUpgradePurchase?.improvements_text"
            @close="resumeUpgradeModalOpen = false"
          />
        </div>

        <!-- Target Preferences -->
        <div class="rounded-[16px] border border-neutral-border bg-white p-6">
          <div class="mb-4 flex items-center gap-2.5">
            <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-primary/10 text-brand-primary">
              <font-awesome-icon :icon="['fas', 'crosshairs']" class="text-sm" aria-hidden="true" />
            </span>
            <h2 class="text-xl font-heading font-semibold text-brand-charcoal">Target Preferences</h2>
          </div>
          <div class="space-y-6">
            <div>
              <TagInput
                v-model="targetJobTitles"
                label="Target job title(s)"
                input-id="profile-target-job-titles"
                placeholder="e.g., Software Engineer — press Enter to add another"
              />
              <p class="mt-1.5 text-xs text-neutral-body">
                Add every title you'd consider — matching checks jobs against all of them.
              </p>
            </div>
            <div>
              <label class="block text-sm font-medium text-brand-charcoal mb-3">Role categories</label>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  v-for="opt in ROLE_CATEGORIES"
                  :key="opt.value"
                  type="button"
                  @click="toggleRoleCategory(opt.value)"
                  :class="[
                    'flex items-center gap-2 rounded-[12px] border px-3 py-2.5 text-left text-sm font-medium transition-colors',
                    targetRoleCategories.includes(opt.value)
                      ? 'border-brand-primary bg-[#EAF1FC] text-brand-primary'
                      : 'border-neutral-border text-neutral-body hover:border-brand-primary/40 hover:bg-neutral-bg'
                  ]"
                >
                  <font-awesome-icon
                    v-if="targetRoleCategories.includes(opt.value)"
                    :icon="['fas', 'circle-check']"
                    class="shrink-0 text-brand-primary"
                    aria-hidden="true"
                  />
                  <span v-else class="inline-block h-3.5 w-3.5 shrink-0 rounded-full border-2 border-neutral-border" aria-hidden="true" />
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <div>
              <label class="block text-sm font-medium text-brand-charcoal mb-2">Desired salary range</label>
              <div class="grid grid-cols-2 gap-4">
                <input v-model.number="desiredSalaryMin" type="number" class="input" placeholder="Min ($)" />
                <input v-model.number="desiredSalaryMax" type="number" class="input" placeholder="Max ($)" />
              </div>
            </div>

            <div>
              <PreferredLocationsInput
                v-model="preferredLocations"
                label="Preferred locations"
                input-id="profile-preferred-locations"
              />
            </div>

            <div>
              <LocationRadiusInput
                v-model="locationRadiusMiles"
                label="Location radius (miles)"
              />
            </div>

            <div class="space-y-3">
              <label class="flex items-center">
                <input v-model="openToRelocation" type="checkbox" class="mr-3 w-4 h-4" />
                <span class="text-sm text-neutral-body">Open to relocation</span>
              </label>
              <label class="flex items-center">
                <input v-model="openToRemote" type="checkbox" class="mr-3 w-4 h-4" />
                <span class="text-sm text-neutral-body">Open to remote roles</span>
              </label>
            </div>
          </div>
        </div>

        <!-- Email / Notification Preferences -->
        <div class="rounded-[16px] border border-neutral-border bg-white p-6">
          <div class="mb-4 flex items-center gap-2.5">
            <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-primary/10 text-brand-primary">
              <font-awesome-icon :icon="['fas', 'bell']" class="text-sm" aria-hidden="true" />
            </span>
            <h2 class="text-xl font-heading font-semibold text-brand-charcoal">Email preferences</h2>
          </div>
          <p class="text-sm text-neutral-body mb-4">
            Choose which emails you receive. You can change these anytime.
          </p>
          <div v-if="notificationSettingsLoading" class="text-neutral-body text-sm">Loading...</div>
          <div v-else-if="notificationSettings" class="space-y-4">
            <div v-if="notificationSettings.email_unsubscribed_at" class="p-3 bg-neutral-bg rounded-[12px]">
              <p class="text-sm text-neutral-body mb-2">You are unsubscribed from all Job-Hopper emails.</p>
              <button
                type="button"
                class="btn-primary text-sm"
                :disabled="notificationSettingsSaving"
                @click="setUnsubscribedFromAll(false)"
              >
                Re-enable emails
              </button>
            </div>
            <template v-else>
              <div class="space-y-2">
                <div
                  class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                >
                  <label class="flex w-full min-w-0 items-start gap-3 sm:flex-1">
                    <input
                      type="checkbox"
                      class="mt-0.5 h-4 w-4 shrink-0"
                      :checked="notificationSettings.job_match_email_enabled"
                      :disabled="notificationSettingsSaving"
                      @change="saveNotificationSettings({ job_match_email_enabled: !notificationSettings.job_match_email_enabled })"
                    />
                    <span class="min-w-0 text-sm text-brand-charcoal">Job match emails</span>
                  </label>
                  <div
                    v-if="notificationSettings.job_match_email_enabled"
                    class="flex w-full min-w-0 flex-col gap-1.5 pl-7 sm:max-w-xs sm:flex-none sm:shrink-0 sm:pl-0"
                  >
                    <div
                      v-if="allowedFrequencyOptions.length > 1"
                      class="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-end sm:gap-2"
                    >
                      <label
                        class="shrink-0 text-xs font-medium text-neutral-body sm:whitespace-nowrap"
                        for="profile-job-match-email-frequency"
                        >Frequency</label
                      >
                      <select
                        id="profile-job-match-email-frequency"
                        :value="notificationSettings.job_match_email_frequency"
                        class="input w-full min-w-0 text-sm sm:min-w-[11rem] sm:max-w-xs"
                        :disabled="notificationSettingsSaving"
                        @change="saveNotificationSettings({ job_match_email_frequency: ($event.target as HTMLSelectElement).value as JobMatchEmailFrequency })"
                      >
                        <option
                          v-for="opt in allowedFrequencyOptions"
                          :key="opt.value"
                          :value="opt.value"
                        >
                          {{ opt.label }}
                        </option>
                      </select>
                    </div>
                    <p v-else class="text-xs text-neutral-body sm:text-right">
                      Weekly digest
                      <router-link to="/pricing" class="text-brand-primary font-medium hover:underline">
                        Upgrade
                      </router-link>
                      for daily or instant alerts
                    </p>
                  </div>
                </div>
              </div>
              <label class="flex items-center gap-3">
                <input
                  type="checkbox"
                  class="w-4 h-4"
                  :checked="notificationSettings.subscription_updates_email_enabled"
                  :disabled="notificationSettingsSaving"
                  @change="saveNotificationSettings({ subscription_updates_email_enabled: !notificationSettings.subscription_updates_email_enabled })"
                />
                <span class="text-sm text-brand-charcoal">Subscription updates</span>
              </label>
              <label class="flex items-center gap-3">
                <input
                  type="checkbox"
                  class="w-4 h-4"
                  :checked="notificationSettings.system_announcements_email_enabled"
                  :disabled="notificationSettingsSaving"
                  @change="saveNotificationSettings({ system_announcements_email_enabled: !notificationSettings.system_announcements_email_enabled })"
                />
                <span class="text-sm text-brand-charcoal">System announcements</span>
              </label>
              <label v-if="marketingConsent !== null" class="flex items-start gap-3">
                <input
                  type="checkbox"
                  class="mt-0.5 w-4 h-4 shrink-0"
                  :checked="marketingConsent"
                  :disabled="marketingConsentSaving"
                  @change="toggleMarketingConsent"
                />
                <span class="text-sm text-brand-charcoal">
                  Marketing emails
                  <span class="block text-xs text-neutral-body">{{ MARKETING_EMAIL_WORDING_TEXT }}</span>
                </span>
              </label>
              <div class="pt-2 border-t border-neutral-border">
                <button
                  type="button"
                  class="text-sm text-red-600 hover:underline"
                  :disabled="notificationSettingsSaving"
                  @click="setUnsubscribedFromAll(true)"
                >
                  Unsubscribe from all emails
                </button>
              </div>
            </template>
          </div>
        </div>

        <ReferralLinkCard />
      </div>
    </div>
  </div>
</template>

