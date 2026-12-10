<script setup lang="ts">
// One cited change row in full: what the entity was and is now, field by field, with the
// moved fields marked. An alert may cite nothing but these rows, so a reader checking the
// claim needs the fields the headline did not mention too. The badge links to the dataset
// page for the row's type, the summary to the row's own record, and a value that names a
// filing, a lab or a department to it (record-links.ts).

import type { ChangeDetailView } from '../../../shared/types/alerts'

const props = defineProps<{ change: ChangeDetailView }>()

const stamps = useStamps()

const page = computed(() => entityPage(props.change.entity_type))
const record = computed(() => changeRecordLink(props.change))
const valueLink = (field: string, value: string | null) => fieldLink(props.change, field, value)

// A new record has no before: the column would be a run of empty marks.
const columns = computed<TableColumn[]>(() => [
  { key: 'field', label: 'Field', class: 'font-mono' },
  ...(props.change.change_type === 'added'
    ? []
    : [{ key: 'before', label: 'Before', class: 'break-words font-mono' }]),
  {
    key: 'after',
    label: props.change.change_type === 'added' ? 'Value' : 'After',
    class: 'break-words font-mono',
  },
])
</script>

<template>
  <TerminalCard :id="change.id" :sources="[change]">
    <template #title>
      <span class="flex flex-wrap items-center gap-2">
        <NuxtLink
          :to="page.to"
          :title="page.label"
          class="inline-flex min-h-6 items-center rounded-md"
        >
          <UBadge
            :color="CHANGE_BADGE[change.change_type].color"
            :icon="CHANGE_BADGE[change.change_type].icon"
            variant="subtle"
            size="sm"
          >
            {{ change.change_type }} {{ change.entity_type
            }}<span class="sr-only">, on {{ page.label }}</span>
          </UBadge>
        </NuxtLink>
        <NuxtLink
          v-if="record"
          :to="record.to"
          :target="record.external ? '_blank' : undefined"
          :title="record.label"
          class="font-sans text-default underline underline-offset-2 hover:text-primary"
          >{{ change.summary }}</NuxtLink
        >
        <span v-else class="font-sans text-default">{{ change.summary }}</span>
      </span>
    </template>

    <TerminalTable
      caption="Record fields before and after the change"
      :columns="columns"
      :rows="change.fields"
      :row-key="(f) => f.field"
      :row-class="(f) => (f.before !== f.after ? 'text-highlighted' : 'text-muted')"
      nested
      align="top"
    >
      <template #cell-field="{ row: f }">
        {{ f.field }}
        <UIcon
          v-if="f.before !== f.after && change.change_type !== 'added'"
          name="i-lucide-arrow-right"
          class="ml-1 inline size-3 align-middle"
          aria-label="changed"
        />
      </template>
      <template #cell-before="{ row: f }">
        <TerminalChangeValue :value="f.before" :link="valueLink(f.field, f.before)" />
      </template>
      <template #cell-after="{ row: f }">
        <TerminalChangeValue :value="f.after" :link="valueLink(f.field, f.after)" />
      </template>
    </TerminalTable>

    <template #foot>
      <span
        >Detected
        <time :datetime="change.detected_at" :title="change.detected_at">{{
          stamps.absolute(change.detected_at)
        }}</time></span
      >
    </template>
  </TerminalCard>
</template>
