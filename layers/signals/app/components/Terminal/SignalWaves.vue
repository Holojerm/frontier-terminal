<script setup lang="ts">
// Every registered wave as one row that opens onto its cells. Waves a
// better-measured wave replaced sit in a footnote, kept as registered. A link
// to /signals#<wave id> opens that wave and lands on it.

import type { SignalFamilyView, SignalsData } from '../../../shared/utils/signals'

const props = defineProps<{ data: SignalsData }>()

const stamps = useStamps()

const current = computed(() => props.data.families.filter((f) => !f.superseded_by))
const replaced = computed(() => props.data.families.filter((f) => f.superseded_by))
// A wave is replaced by a registered one; its id stands in if the registry ever lacks it.
const labelOf = (id: string) => props.data.families.find((f) => f.id === id)?.label ?? id

const open = ref<Record<string, boolean>>({})
const replacedOpen = ref(false)
const route = useRoute()

async function followHash() {
  const id = decodeURIComponent(route.hash.slice(1))
  const wave = props.data.families.find((f) => f.id === id)
  if (!wave) return
  if (wave.superseded_by) replacedOpen.value = true
  open.value[id] = true
  await nextTick()
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView())
}

onMounted(followHash)
watch(() => route.hash, followHash)

const summary = (f: SignalFamilyView) =>
  `${grouped(f.cells.length)} cells, ${grouped(f.results)} with a result, ${grouped(f.holds)} ${f.holds === 1 ? 'holds' : 'hold'}`
</script>

<template>
  <div>
    <UCollapsible
      v-for="f in current"
      :id="f.id"
      :key="f.id"
      v-model:open="open[f.id]"
      :unmount-on-hide="false"
      class="border-b border-default last:border-b-0"
      :ui="{ content: 'data-[state=open]:animate-none data-[state=closed]:animate-none' }"
    >
      <UButton
        variant="ghost"
        color="neutral"
        block
        trailing-icon="i-lucide-chevron-down"
        class="group justify-start gap-x-3 rounded-none px-3 py-2 text-left"
        :ui="{
          trailingIcon: 'ms-auto transition-transform group-data-[state=open]:rotate-180',
        }"
      >
        <span class="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <span class="text-sm text-highlighted">{{ f.label }}</span>
          <span class="text-xs text-muted">
            {{ stamps.day(f.registered) }} · {{ summary(f) }}
          </span>
        </span>
      </UButton>
      <template #content>
        <div class="border-t border-default">
          <TerminalSignalFamily :data="data" :family="f" />
        </div>
      </template>
    </UCollapsible>

    <UCollapsible
      v-if="replaced.length"
      v-model:open="replacedOpen"
      :unmount-on-hide="false"
      class="border-t border-default"
      :ui="{ content: 'data-[state=open]:animate-none data-[state=closed]:animate-none' }"
    >
      <UButton
        variant="link"
        color="neutral"
        size="sm"
        trailing-icon="i-lucide-chevron-down"
        class="px-3 text-muted"
        :label="`${replaced.length} replaced ${replaced.length === 1 ? 'wave' : 'waves'}, kept as registered`"
      />
      <template #content>
        <div v-for="f in replaced" :id="f.id" :key="f.id" class="border-t border-default">
          <p class="px-3 pt-3 text-sm text-highlighted">
            {{ f.label }}
            <span class="text-xs text-muted">replaced by {{ labelOf(f.superseded_by!) }}</span>
          </p>
          <TerminalSignalFamily :data="data" :family="f" />
        </div>
      </template>
    </UCollapsible>
  </div>
</template>
