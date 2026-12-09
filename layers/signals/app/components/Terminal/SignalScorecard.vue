<script setup lang="ts">
// The scorecard, in reading order: the counts, then every series with a
// held-out result (those that clear the all-tests bar first, then those that hold
// at their wave's bar, as the lede counts them), the closest ten with the rest one
// click away, then the series still waiting on history and the retired ones, each
// closed by default. An alert's
// link to a row (/signals#<series id>) opens whatever hides it and lands on it.

import type { SignalsData } from '../../../shared/utils/signals'

const props = defineProps<{ data: SignalsData }>()

const card = computed(() => signalScorecard(props.data))

const figures = computed(() => {
  const c = card.value.counts
  return [
    { label: 'Tested', value: grouped(c.tested), sub: `of ${grouped(c.total)} series` },
    { label: 'Clear the all-tests bar', value: grouped(c.clears), sub: 'held out' },
    { label: 'Hold at their wave’s bar', value: grouped(c.wave), sub: 'held out, and no more' },
    {
      label: 'Waiting on history',
      value: grouped(c.waiting),
      sub: c.unread ? `${grouped(c.unread)} couldn’t be read` : undefined,
    },
  ]
})

// About a screen of cards on a phone; the rest are one click away.
const SHOWN = 10
const showAll = ref(false)
const tested = computed(() =>
  showAll.value ? card.value.tested : card.value.tested.slice(0, SHOWN),
)

const waitingOpen = ref(false)
const retiredOpen = ref(false)
const route = useRoute()

/** Open the group or list that hides the series the hash names, then bring the row into view. */
async function followHash() {
  const id = decodeURIComponent(route.hash.slice(1))
  if (!id) return
  const at = card.value.tested.findIndex((r) => r.id === id)
  if (at >= SHOWN) showAll.value = true
  else if (card.value.waiting.some((r) => r.id === id)) waitingOpen.value = true
  else if (card.value.retired.some((r) => r.id === id)) retiredOpen.value = true
  else return
  await nextTick()
  // A frame later, once the group has its height: the row has nowhere to scroll to before.
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView())
}

onMounted(followHash)
watch(() => route.hash, followHash)
</script>

<template>
  <div>
    <dl class="grid grid-cols-2 gap-x-6 gap-y-4 border-b border-default p-3 sm:grid-cols-4">
      <TerminalFigure
        v-for="f in figures"
        :key="f.label"
        :label="f.label"
        :value="f.value"
        :sub="f.sub"
      />
    </dl>

    <template v-if="card.tested.length">
      <TerminalSignalRows
        :data="data"
        :rows="tested"
        :caption="
          showAll
            ? 'Every tested series and its best held-out result'
            : `The ${SHOWN} tested series closest to clearing, and their best held-out result`
        "
      />
      <div v-if="card.tested.length > SHOWN" class="border-t border-default px-3 py-2">
        <UButton
          variant="link"
          color="neutral"
          size="sm"
          class="px-0 text-muted"
          :label="
            showAll
              ? `Show the closest ${SHOWN}`
              : `Show all ${grouped(card.tested.length)} tested series`
          "
          @click="showAll = !showAll"
        />
      </div>
    </template>
    <div v-else class="p-3">
      <TerminalGap title="No series has enough history yet." />
    </div>

    <UCollapsible
      v-if="card.waiting.length"
      v-model:open="waitingOpen"
      :unmount-on-hide="false"
      class="border-t border-default"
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
        <span class="flex flex-wrap items-baseline gap-x-3">
          <span class="text-sm text-highlighted">Waiting on history</span>
          <span class="text-xs text-muted">{{ grouped(card.counts.waiting) }} series</span>
        </span>
      </UButton>
      <template #content>
        <div class="border-t border-default">
          <TerminalSignalRows
            :data="data"
            :rows="card.waiting"
            caption="Every series waiting on history and what it still needs"
            waiting
          />
        </div>
      </template>
    </UCollapsible>

    <UCollapsible
      v-if="card.retired.length"
      v-model:open="retiredOpen"
      :unmount-on-hide="false"
      class="border-t border-default"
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
        <span class="flex flex-wrap items-baseline gap-x-3">
          <span class="text-sm text-highlighted">Retired</span>
          <span class="text-xs text-muted"
            >{{ grouped(card.counts.retired) }} series, still run and counted in the all-tests
            bar</span
          >
        </span>
      </UButton>
      <template #content>
        <div class="border-t border-default">
          <TerminalSignalRows
            :data="data"
            :rows="card.retired"
            caption="Every retired series, why, and its best held-out result"
            retired
          />
        </div>
      </template>
    </UCollapsible>
  </div>
</template>
