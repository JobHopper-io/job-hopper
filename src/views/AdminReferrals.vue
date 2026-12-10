<template>
  <main class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
    <header class="mb-8">
      <h1 class="text-2xl sm:text-3xl font-heading font-semibold text-brand-charcoal mb-2">Referrals</h1>
      <p class="text-sm text-neutral-body max-w-3xl">
        A referral is listed here once the person it brought in has paid and stayed subscribed for 30 days with no
        refund, and a reward amount is set for its kind. Approving records you and the time; it doesn't pay anything.
        Payouts are made by hand. Self-referrals (same person, email, Stripe customer or card) never reach this list.
      </p>
    </header>

    <p v-if="error" class="text-sm text-red-600 mb-4" role="alert">{{ error }}</p>
    <p v-if="loading" class="text-sm text-neutral-muted">
      <font-awesome-icon :icon="['fas', 'spinner']" spin class="mr-2" />Loading…
    </p>

    <template v-if="queue">
      <section class="mb-10">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-1">Reward amounts</h2>
        <p class="text-sm text-neutral-body">
          Users: <strong>{{ amountLabel(queue.reward_amounts.user) }}</strong> · Ambassadors:
          <strong>{{ amountLabel(queue.reward_amounts.ambassador) }}</strong>
        </p>
        <p class="text-xs text-neutral-muted mt-1">
          Set in <code>growth_settings.referral_reward_amounts</code> (cents), e.g.
          <code>{"user": 2500, "ambassador": 5000}</code>. With no amount set, nothing becomes payable.
          <template v-if="queue.waiting_for_amount > 0">
            {{ queue.waiting_for_amount }} referral(s) met the 30-day rule and are waiting for an amount.
          </template>
        </p>
      </section>

      <section class="mb-10">
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-3">
          Eligible rewards <span class="text-sm font-normal text-neutral-muted ml-2">{{ queue.eligible.length }}</span>
        </h2>
        <p v-if="!queue.eligible.length" class="text-sm text-neutral-muted">Nothing waiting for approval.</p>
        <article
          v-for="r in queue.eligible"
          :key="r.id"
          class="bg-white rounded-2xl border border-neutral-border shadow-sm p-5 mb-4"
        >
          <div class="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div class="text-sm">
              <p class="font-medium text-brand-charcoal">
                {{ r.referrer_name || r.referrer_email || 'Unknown referrer' }}
                <span class="text-xs font-normal text-neutral-muted ml-1">
                  {{ r.referrer_kind === 'ambassador' ? 'Ambassador' : 'User' }} · code {{ r.code }}
                </span>
              </p>
              <p class="text-neutral-body">
                Referred {{ r.referred_email || 'a deleted account' }} · signed up {{ formatDate(r.signed_up_at) }} ·
                first paid {{ formatDate(r.first_paid_at) }}
              </p>
            </div>
            <span class="text-sm font-semibold text-brand-charcoal">{{ amountLabel(r.amount_cents) }}</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <label :for="`note-${r.id}`" class="sr-only">Note</label>
            <input
              :id="`note-${r.id}`"
              v-model="notes[r.id]"
              type="text"
              maxlength="500"
              placeholder="Note (optional)"
              class="input text-sm flex-1 min-w-[12rem]"
            />
            <button type="button" class="btn-primary text-sm" :disabled="busyId === r.id" @click="decide('reward', r.id, 'approved')">
              <font-awesome-icon v-if="busyId === r.id" :icon="['fas', 'spinner']" spin class="mr-1" />Approve reward
            </button>
            <button type="button" class="btn-secondary text-sm" :disabled="busyId === r.id" @click="decide('reward', r.id, 'rejected')">
              Reject
            </button>
          </div>
        </article>
      </section>

      <section>
        <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-3">
          Ambassador applications <span class="text-sm font-normal text-neutral-muted ml-2">{{ queue.applications.length }}</span>
        </h2>
        <p v-if="!queue.applications.length" class="text-sm text-neutral-muted">No pending applications.</p>
        <article
          v-for="a in queue.applications"
          :key="a.id"
          class="bg-white rounded-2xl border border-neutral-border shadow-sm p-5 mb-4"
        >
          <div class="text-sm mb-3 space-y-1">
            <p class="font-medium text-brand-charcoal">
              {{ a.name }} <span class="font-normal text-neutral-muted">· {{ a.email }}</span>
            </p>
            <p class="text-neutral-body">
              {{ typeLabel(a.ambassador_type) }}<template v-if="a.audience_size != null"> · audience {{ a.audience_size.toLocaleString() }}</template>
              · applied {{ formatDate(a.created_at) }}
            </p>
            <ul v-if="a.links.length" class="list-disc pl-5">
              <li v-for="l in a.links" :key="l">
                <a :href="l" target="_blank" rel="noopener noreferrer" class="text-brand-primary hover:underline break-all">{{ l }}</a>
              </li>
            </ul>
            <p v-if="a.why" class="text-neutral-body whitespace-pre-line">{{ a.why }}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <label :for="`note-${a.id}`" class="sr-only">Note</label>
            <input
              :id="`note-${a.id}`"
              v-model="notes[a.id]"
              type="text"
              maxlength="500"
              placeholder="Note (optional)"
              class="input text-sm flex-1 min-w-[12rem]"
            />
            <button type="button" class="btn-primary text-sm" :disabled="busyId === a.id" @click="decide('application', a.id, 'approved')">
              <font-awesome-icon v-if="busyId === a.id" :icon="['fas', 'spinner']" spin class="mr-1" />Approve ambassador
            </button>
            <button type="button" class="btn-secondary text-sm" :disabled="busyId === a.id" @click="decide('application', a.id, 'rejected')">
              Reject
            </button>
          </div>
        </article>
      </section>
    </template>
  </main>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { adminReferralsAPI, AMBASSADOR_TYPE_OPTIONS, type AdminReferralQueue, type AmbassadorType } from '@/lib/referrals'

const queue = ref<AdminReferralQueue | null>(null)
const loading = ref(true)
const error = ref('')
const busyId = ref<string | null>(null)
const notes = reactive<Record<string, string>>({})

const amountLabel = (cents: number | undefined) =>
  typeof cents === 'number' ? `$${(cents / 100).toFixed(2)}` : 'not set'
const formatDate = (iso: string) => new Date(iso).toLocaleDateString()
const typeLabel = (t: AmbassadorType) => AMBASSADOR_TYPE_OPTIONS.find((o) => o.value === t)?.label ?? t

async function decide(kind: 'reward' | 'application', id: string, decision: 'approved' | 'rejected') {
  busyId.value = id
  error.value = ''
  const { data, error: err } = await adminReferralsAPI.decide(kind, id, decision, notes[id] ?? '')
  busyId.value = null
  if (err) {
    error.value = err.message
    return
  }
  queue.value = data
}

onMounted(async () => {
  const { data, error: err } = await adminReferralsAPI.list()
  loading.value = false
  if (err) error.value = err.message
  queue.value = data
})
</script>
