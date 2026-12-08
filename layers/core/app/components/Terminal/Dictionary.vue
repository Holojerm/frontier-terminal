<script setup lang="ts">
// The one list of tables on /data, grouped by subject: each table's downloads, and a
// collapsible section with its grain, cadence, history and columns. Closed by default and
// kept in the document, so find-in-page and crawlers reach every entry. `#dictionary-<table>`
// opens its section; `open` is the list of open tables, so the page can open one too.
// Without the dictionary (it failed to load) the list still offers every download.

import type { DataDictionary, ExportTableInfo } from '../../../shared/types/coverage'

const props = defineProps<{
  dictionary: DataDictionary | null
  groups: { id: string; label: string; tables: ExportTableInfo[] }[]
}>()
const open = defineModel<string[]>('open', { default: () => [] })

const PREFIX = 'dictionary-'

const TYPE_LABEL: Record<DictionaryColumn['type'], string> = {
  text: 'text',
  integer: 'integer',
  number: 'number',
  timestamp: 'ISO-8601 timestamp',
  date: 'date',
  json: 'JSON',
  boolean: 'boolean',
}

const MODE_LABEL = { cut: 'cut', rebuilt: 'rebuilt', refused: 'not supported' } as const

const HISTORY_LABEL = { windowed: `last ${LICENSE_WINDOW_DAYS} days`, whole: 'every row' } as const

const COMMERCIAL_LABEL = {
  yes: 'yes',
  restricted: 'yes, restriction disclosed',
  upstream: 'the source’s license',
  no: 'no',
  mixed: 'varies by source',
} as const

const SOURCE_COLUMNS: TableColumn[] = [
  { key: 'id', label: 'Source' },
  { key: 'commercial', label: 'Commercial use' },
]

const sourcesOpen = ref(false)

const types = computed<Fact[]>(() =>
  Object.entries(props.dictionary?.types ?? {}).map(([type, meaning]) => ({
    key: type,
    label: TYPE_LABEL[type as DictionaryColumn['type']],
    value: meaning,
  })),
)

const entryOf = computed(
  () => new Map((props.dictionary?.tables ?? []).map((t) => [t.name, t] as const)),
)

const COLUMNS: TableColumn[] = [
  { key: 'name', label: 'Column', class: 'sm:w-56' },
  { key: 'meaning', label: 'Meaning' },
]

/** The type and flags under a column's name: "number · nullable · key". */
const flags = (c: DictionaryColumn) =>
  [
    TYPE_LABEL[c.type],
    c.nullable ? 'nullable' : undefined,
    c.role ?? undefined,
    c.as_of_only ? 'only with as_of' : undefined,
  ]
    .filter(Boolean)
    .join(' · ')

const isOpen = (name: string) => open.value.includes(name)
const setOpen = (name: string, value: boolean) => {
  open.value = value ? [...new Set([...open.value, name])] : open.value.filter((n) => n !== name)
}

const route = useRoute()

/** Open the section the hash names, then bring it into view. */
async function followHash() {
  const id = decodeURIComponent(route.hash.slice(1))
  if (!id.startsWith(PREFIX)) return
  const name = id.slice(PREFIX.length)
  if (!entryOf.value.has(name)) return
  setOpen(name, true)
  await nextTick()
  document.getElementById(id)?.scrollIntoView()
}

onMounted(followHash)
watch(() => route.hash, followHash)
</script>

<template>
  <div class="flex flex-col gap-4">
    <template v-if="dictionary">
      <p class="max-w-3xl text-sm text-default">{{ dictionary.provenance }}</p>
      <p class="max-w-3xl text-sm text-default">{{ dictionary.time }}</p>
    </template>
    <p class="max-w-3xl text-xs text-muted">
      Under each table: <span class="text-default">point in time</span> says whether
      <span class="font-mono">?as_of=</span> cuts it at that moment, rebuilds it from the change
      log, or isn’t supported; <span class="text-default">download</span> says what the default CSV
      holds; <span class="text-default">commercial use</span> comes from each source’s terms.
    </p>

    <section
      v-for="g in groups"
      :key="g.id"
      :aria-labelledby="`tables-${g.id}`"
      class="flex flex-col gap-1"
    >
      <h3 :id="`tables-${g.id}`" class="text-sm text-highlighted">
        {{ g.label }} <span class="text-xs text-muted">· {{ g.tables.length }} tables</span>
      </h3>
      <ul class="flex flex-col border-t border-default">
        <li
          v-for="t in g.tables"
          :id="`${PREFIX}${t.name}`"
          :key="t.name"
          class="flex scroll-mt-24 flex-col gap-2 border-b border-default py-3"
        >
          <div class="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
            <div class="min-w-0 space-y-1">
              <p class="flex flex-wrap items-baseline gap-x-3">
                <span class="font-mono text-sm break-all text-highlighted">{{ t.name }}</span>
                <span class="text-xs text-muted">{{ count(t.rows) }} rows</span>
              </p>
              <p class="max-w-2xl text-xs text-muted">{{ t.description }}</p>
            </div>
            <span class="flex shrink-0 flex-wrap gap-2">
              <UButton
                :to="`/export/${t.name}.csv`"
                external
                size="sm"
                variant="outline"
                color="neutral"
                icon="i-lucide-download"
                label="CSV"
                :aria-label="`${t.name}, CSV`"
              />
              <UButton
                :to="`/export/${t.name}.json`"
                external
                size="sm"
                variant="outline"
                color="neutral"
                icon="i-lucide-braces"
                label="JSON"
                :aria-label="`${t.name}, JSON`"
              />
              <UButton
                v-if="t.history === 'windowed'"
                :to="`/export/${t.name}.csv?${HISTORY_PARAM}=full`"
                external
                size="sm"
                variant="link"
                color="neutral"
                :aria-label="`Full history of ${t.name}, CSV, licensed ${HISTORY_LICENSE.short}`"
                label="Full history"
              />
              <UButton
                :to="`/export/sample/${t.name}.csv`"
                external
                size="sm"
                variant="link"
                color="neutral"
                :aria-label="`Sample of ${t.name}, CSV`"
                label="Sample"
              />
            </span>
          </div>

          <UCollapsible
            v-if="entryOf.get(t.name)"
            :open="isOpen(t.name)"
            :unmount-on-hide="false"
            @update:open="(v: boolean) => setOpen(t.name, v)"
          >
            <UButton
              variant="ghost"
              color="neutral"
              size="sm"
              trailing-icon="i-lucide-chevron-down"
              class="group gap-x-2 px-0 text-left"
              :ui="{
                trailingIcon: 'transition-transform group-data-[state=open]:rotate-180',
              }"
            >
              <!-- The visible text is the name (axe: label-content-name-mismatch); the
                   hidden table name tells one trigger from the next in a screen reader. -->
              <span class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span class="text-xs text-default"
                  >{{ entryOf.get(t.name)!.columns.length }} columns<span class="sr-only">
                    of {{ t.name }}</span
                  ></span
                >
                <UBadge
                  variant="subtle"
                  color="neutral"
                  size="sm"
                  :label="`point in time: ${MODE_LABEL[entryOf.get(t.name)!.as_of.mode]}`"
                />
                <UBadge
                  variant="subtle"
                  color="neutral"
                  size="sm"
                  :label="`download: ${HISTORY_LABEL[entryOf.get(t.name)!.history.mode]}`"
                />
                <UBadge
                  variant="subtle"
                  color="neutral"
                  size="sm"
                  :label="`commercial use: ${COMMERCIAL_LABEL[entryOf.get(t.name)!.licensing.commercial]}`"
                />
              </span>
            </UButton>
            <template #content>
              <div
                v-for="e in [entryOf.get(t.name)!]"
                :key="e.name"
                class="flex flex-col gap-3 pt-2"
              >
                <dl class="grid max-w-3xl gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
                  <dt class="text-xs text-muted">One row per</dt>
                  <dd class="text-default">{{ e.grain }}</dd>
                  <dt class="text-xs text-muted">Key</dt>
                  <dd class="font-mono break-words text-default">{{ e.key.join(', ') }}</dd>
                  <dt class="text-xs text-muted">Updates</dt>
                  <dd class="text-default">{{ e.cadence }}</dd>
                  <dt class="text-xs text-muted">Time</dt>
                  <dd class="text-default">
                    Event time <span class="font-mono">{{ e.time.event ?? 'none' }}</span>,
                    knowledge time <span class="font-mono">{{ e.time.knowledge }}</span>.
                  </dd>
                  <dt class="text-xs text-muted">Point in time</dt>
                  <dd class="text-default">{{ e.as_of.note }}</dd>
                  <dt class="text-xs text-muted">History</dt>
                  <dd class="text-default">{{ e.history.start }}</dd>
                  <dt class="text-xs text-muted">Download</dt>
                  <dd class="text-default">{{ e.history.note }}</dd>
                  <dt class="text-xs text-muted">Join on</dt>
                  <dd class="break-words text-default">
                    <template v-if="e.joins.length">
                      <template v-for="(j, i) in e.joins" :key="j.column"
                        ><span class="font-mono">{{ j.column }}</span> to
                        <span class="font-mono">{{ j.to }}</span
                        >{{ i < e.joins.length - 1 ? ', ' : '.' }}
                      </template>
                    </template>
                    <template v-else>No company column.</template>
                  </dd>
                  <dt class="text-xs text-muted">Commercial use</dt>
                  <dd class="text-default">{{ e.licensing.note }}</dd>
                </dl>
                <TerminalTable
                  :caption="`Columns of ${e.name}`"
                  :columns="COLUMNS"
                  :rows="e.columns"
                  :row-key="(c) => c.name"
                  :edge="false"
                  align="top"
                  flow
                  stack
                >
                  <template #cell-name="{ row: c }">
                    <span class="block font-mono break-all">{{ c.name }}</span>
                    <span class="block text-xs text-muted">{{ flags(c) }}</span>
                  </template>
                  <template #cell-meaning="{ row: c }">
                    <span class="block max-w-2xl">{{ c.meaning }}</span>
                    <span v-if="c.unit" class="block text-xs text-muted">Unit: {{ c.unit }}</span>
                  </template>
                </TerminalTable>
              </div>
            </template>
          </UCollapsible>
        </li>
      </ul>
    </section>

    <template v-if="dictionary">
      <TerminalFacts :items="types" :cols="3" />

      <UCollapsible v-model:open="sourcesOpen" :unmount-on-hide="false">
        <UButton
          variant="ghost"
          color="neutral"
          block
          trailing-icon="i-lucide-chevron-down"
          class="group justify-start gap-x-3 rounded-none px-0 py-2 text-left"
          :ui="{
            trailingIcon: 'ms-auto transition-transform group-data-[state=open]:rotate-180',
          }"
        >
          <span class="flex flex-wrap items-baseline gap-x-3">
            <span class="text-sm text-highlighted">Commercial use by source</span>
            <span class="text-xs text-muted">{{ dictionary.sources.length }} sources</span>
          </span>
        </UButton>
        <template #content>
          <div class="flex flex-col gap-3 pb-4">
            <p class="max-w-3xl text-sm text-muted">
              Read from each source’s rights in sources.yaml.
              <NuxtLink to="#coverage" class="text-primary underline underline-offset-2"
                >Coverage</NuxtLink
              >
              has the terms we read each one under.
            </p>
            <TerminalTable
              caption="Commercial use of each source"
              :columns="SOURCE_COLUMNS"
              :rows="dictionary.sources"
              :row-key="(s) => `${s.group}:${s.id}`"
              :edge="false"
              align="top"
              flow
              stack
            >
              <template #cell-id="{ row: s }">
                <span class="block font-mono break-words">{{ s.id }}</span>
                <span class="block text-xs text-muted">{{ s.group.replace('_', ' ') }}</span>
              </template>
              <template #cell-commercial="{ row: s }">
                <span class="block max-w-2xl">{{ s.commercial }}</span>
              </template>
            </TerminalTable>
          </div>
        </template>
      </UCollapsible>
    </template>
  </div>
</template>
