<template>
  <main class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
    <header class="mb-8">
      <h1 class="text-2xl sm:text-3xl font-heading font-semibold text-brand-charcoal mb-2">
        Email Approvals
      </h1>
      <p class="text-sm text-neutral-body max-w-3xl">
        Every recovery and outreach email, rendered with sample data. A template is sent only while it's approved
        for its current wording: any change to its text moves it to "Changed since approval" until someone approves
        it again. Unapproved sends are held (skipped as <code>template_not_approved</code>), not cancelled, and go
        out on the next run after approval. Campaign templates have two subject variants (A and B), each approved
        on its own; a person whose variant isn't approved is held, never switched. Locked campaigns can be approved
        ahead of time, but nobody is enrolled in them until their tool exists. Bulk-license proposals are gated the
        same way: the pipeline view's "Download proposal" is refused until the category's proposal is approved.
        Transactional email is not gated here.
      </p>
    </header>

    <p v-if="error" class="text-sm text-red-600 mb-4">{{ error }}</p>
    <p v-if="loading" class="text-sm text-neutral-muted">
      <font-awesome-icon :icon="['fas', 'spinner']" spin class="mr-2" />Loading templates…
    </p>

    <section v-for="group in groups" :key="group.sequence" class="mb-10">
      <h2 class="text-lg font-heading font-semibold text-brand-charcoal mb-3">
        {{ group.label }}
        <span class="text-sm font-normal text-neutral-muted ml-2">{{ group.approvedCount }} of {{ group.templates.length }} approved</span>
      </h2>

      <article
        v-for="t in group.templates"
        :key="t.key"
        class="bg-white rounded-2xl border border-neutral-border shadow-sm p-5 mb-4"
      >
        <div class="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div>
            <p class="text-xs text-neutral-muted">
              Stage {{ t.stage }}<template v-if="t.variant"> · Variant {{ t.variant.toUpperCase() }}</template> · <code>{{ t.key }}</code>
            </p>
            <p class="font-medium text-brand-charcoal">{{ t.preview.subject }}</p>
          </div>
          <span class="text-xs font-medium rounded-full px-3 py-1" :class="STATUS[t.status].badge">
            {{ STATUS[t.status].label }}
          </span>
        </div>

        <div class="flex gap-2 mb-2">
          <button
            v-for="v in (['html', 'text'] as const)"
            :key="v"
            type="button"
            class="text-xs rounded-md border px-2 py-1"
            :class="(view[t.key] ?? 'html') === v ? 'border-brand-primary text-brand-primary' : 'border-neutral-border text-neutral-body'"
            @click="view[t.key] = v"
          >
            {{ v === 'html' ? 'HTML' : 'Plain text' }}
          </button>
        </div>
        <iframe
          v-if="(view[t.key] ?? 'html') === 'html'"
          :srcdoc="t.preview.html"
          sandbox=""
          :title="`HTML preview of ${t.key}`"
          class="w-full h-80 rounded-lg border border-neutral-border bg-white"
        />
        <pre v-else class="whitespace-pre-wrap text-sm text-brand-charcoal font-sans rounded-lg border border-neutral-border bg-neutral-bg p-3 max-h-80 overflow-auto">{{ t.preview.text }}</pre>

        <p v-if="latest(t)" class="text-xs text-neutral-muted mt-3">
          Last approved {{ new Date(latest(t)!.approved_at).toLocaleString() }}{{ latest(t)!.current ? '' : ' (older wording)' }}<template v-if="latest(t)!.note">: “{{ latest(t)!.note }}”</template>
        </p>

        <form v-if="t.status !== 'approved'" class="flex flex-wrap items-end gap-3 mt-3" @submit.prevent="approve(t)">
          <div class="flex-1 min-w-48">
            <label :for="`note-${t.key}`" class="block text-sm font-medium text-brand-charcoal mb-1">Note (optional)</label>
            <input :id="`note-${t.key}`" v-model="notes[t.key]" type="text" maxlength="500" class="input-field w-full">
          </div>
          <button type="submit" class="btn-primary text-sm" :disabled="approvingKey === t.key">
            <font-awesome-icon v-if="approvingKey === t.key" :icon="['fas', 'spinner']" spin class="mr-1" />
            Approve this wording
          </button>
        </form>
        <p v-if="rowErrors[t.key]" class="text-sm text-red-600 mt-2">{{ rowErrors[t.key] }}</p>
      </article>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { adminEmailApprovalsAPI, type EmailTemplateRow, type EmailTemplateStatus } from '@/lib/adminEmailApprovals'

const STATUS: Record<EmailTemplateStatus, { label: string; badge: string }> = {
  approved: { label: 'Approved', badge: 'bg-green-100 text-green-800' },
  changed: { label: 'Changed since approval', badge: 'bg-amber-100 text-amber-800' },
  never_approved: { label: 'Never approved', badge: 'bg-neutral-bg text-neutral-body' },
}

const templates = ref<EmailTemplateRow[]>([])
const loading = ref(false)
const error = ref('')
const approvingKey = ref<string | null>(null)
const notes = reactive<Record<string, string>>({})
const rowErrors = reactive<Record<string, string>>({})
const view = reactive<Record<string, 'html' | 'text'>>({})

const groups = computed(() => {
  const bySequence = new Map<string, { sequence: string; label: string; templates: EmailTemplateRow[]; approvedCount: number }>()
  for (const t of templates.value) {
    const g = bySequence.get(t.sequence) ?? { sequence: t.sequence, label: t.sequenceLabel, templates: [], approvedCount: 0 }
    g.templates.push(t)
    if (t.status === 'approved') g.approvedCount += 1
    bySequence.set(t.sequence, g)
  }
  return [...bySequence.values()]
})

const latest = (t: EmailTemplateRow) => t.approvals[0] ?? null

async function load() {
  loading.value = true
  error.value = ''
  const { data, error: err } = await adminEmailApprovalsAPI.list()
  loading.value = false
  if (err) {
    error.value = err.message
    return
  }
  templates.value = data ?? []
}

async function approve(t: EmailTemplateRow) {
  approvingKey.value = t.key
  rowErrors[t.key] = ''
  const { data, error: err } = await adminEmailApprovalsAPI.approve(t.key, t.contentHash, notes[t.key] ?? '')
  approvingKey.value = null
  if (err || !data) {
    rowErrors[t.key] = err?.message ?? 'Approval failed'
    return
  }
  templates.value = templates.value.map((x) => (x.key === data.key ? data : x))
  notes[t.key] = ''
}

onMounted(load)
</script>
