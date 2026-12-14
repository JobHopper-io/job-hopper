<script setup lang="ts">
import { TOOL_CTA, tagToolSignup, toolSignupQuery, type FreeTool } from '@/lib/freeTools'

const props = defineProps<{ tool: FreeTool }>()
const cta = TOOL_CTA[props.tool]
</script>

<template>
  <section class="card p-8 bg-brand-primary/5">
    <h2 class="text-lg font-semibold text-brand-charcoal mb-2">{{ cta.title }}</h2>
    <p class="text-neutral-body mb-4">{{ cta.text }}</p>
    <router-link :to="{ path: '/register', query: toolSignupQuery(tool) }" class="btn-primary inline-block" @click="tagToolSignup(tool)">
      {{ cta.button }}
    </router-link>
  </section>
</template>
