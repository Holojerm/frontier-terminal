<script setup lang="ts">
// The all-companies payload comes from the page, whose scorecard reads the same
// tally: one request per view, not two (an SSR fetch spends the visitor's rate
// limit). Picking a company fetches that company alone, in the browser.

const props = defineProps<{ all: CallGuidanceData | null; allError?: boolean }>()

const ALL = 'All companies'
const ticker = ref<string>(ALL)
const picked = computed(() => (ticker.value === ALL ? undefined : ticker.value))
const {
  data: one,
  error: oneError,
  execute,
} = useFetch<CallGuidanceData>('/api/call-guidance', {
  query: computed(() => ({ ticker: picked.value })),
  immediate: false,
  server: false,
  watch: false,
})
watch(picked, (t) => {
  if (t) void execute()
})

const data = computed(() => (picked.value ? one.value : props.all))
const error = computed(() => (picked.value ? Boolean(oneError.value) : props.allError))
const companies = computed(() => [ALL, ...(props.all?.companies.map((c) => c.ticker) ?? [])])

const pct = (n: number) => `${grouped(n, Number.isInteger(n) ? 0 : 1)}%`

const isScored = (s: CallStatement) =>
  s.state === 'met' || s.state === 'above' || s.state === 'below'
const scoredRows = computed(() => data.value?.statements.filter(isScored) ?? [])
const otherRows = computed(() => data.value?.statements.filter((s) => !isScored(s)) ?? [])
const otherCount = computed(() =>
  data.value ? data.value.tally.statements - data.value.tally.scored : 0,
)

// On a phone the table stacks.
const coverageColumns: TableColumn[] = [
  { key: 'company', label: 'Company' },
  { key: 'read', label: 'Documents read', numeric: true },
  { key: 'statements', label: 'Figures', numeric: true },
  { key: 'gap', label: 'What we can’t read', class: 'min-w-64 max-sm:min-w-0', stack: 'inline' },
]

const coverageKey = (c: CallCoverage) => c.ticker
const docs = (c: CallCoverage) =>
  c.documents.exhibit + c.documents.transcript + c.documents.remarks + c.documents.audio
</script>

<template>
  <TerminalPanel
    id="call-guidance"
    title="Earnings-call guidance against filings"
    note="What the listed companies said they would do on each call, against the figure a later 10-Q or 10-K filed."
    :more="{ label: 'Every listed company', to: '/dependencies#listed' }"
  >
    <div class="space-y-4">
      <UFormField label="Company" class="flex items-center gap-2" :ui="{ label: 'text-sm' }">
        <USelect v-model="ticker" :items="companies" size="sm" class="w-44" />
      </UFormField>

      <UAlert
        v-if="error"
        color="error"
        variant="soft"
        title="Call guidance didn’t load"
        description="Try reloading in a minute."
      />

      <template v-else-if="data">
        <p v-if="picked" class="max-w-2xl text-sm text-muted">
          {{ grouped(data.tally.scored) }} of {{ grouped(data.tally.statements) }} figures scored:
          {{ grouped(data.tally.met) }} met (filed inside the range),
          {{ grouped(data.tally.above) }} filed above, {{ grouped(data.tally.below) }} below.
          <template v-if="data.tally.median_abs_error !== null"
            >Median miss on dollar figures {{ pct(data.tally.median_abs_error * 100) }}.</template
          >
        </p>

        <template v-if="data.statements.length">
          <TerminalPager
            v-if="scoredRows.length"
            v-slot="{ rows }"
            :rows="scoredRows"
            label="Scored call guidance pages"
          >
            <TerminalCallGuidanceTable
              caption="Each figure guided on an earnings call that a later filing settles, with the result"
              :rows="rows"
            />
          </TerminalPager>
          <p v-else class="text-sm text-default">No filing has settled a guided figure yet.</p>
          <TerminalExpand
            v-if="otherRows.length"
            :show="`Show ${grouped(otherCount)} figures not filed yet or not scored`"
            hide="Hide the figures not scored"
          >
            <TerminalPager v-slot="{ rows }" :rows="otherRows" label="Unscored call guidance pages">
              <TerminalCallGuidanceTable
                caption="Each figure guided on an earnings call that no filing settles yet, with the reason"
                :rows="rows"
              />
            </TerminalPager>
          </TerminalExpand>
        </template>
        <TerminalGap
          v-else
          title="No call guidance read yet."
          reason="Each call is read within the hour of its release or transcript."
        />
        <p v-if="data.omitted" class="text-sm text-muted">
          The newest {{ grouped(scoredRows.length) }} scored and
          {{ grouped(otherRows.length) }} unscored of
          {{ grouped(data.statements.length + data.omitted) }}. Pick a company for all of its calls.
        </p>

        <TerminalExpand show="What each company posts" hide="Hide what each company posts">
          <TerminalTable
            caption="For each company, how many call documents we read, how many figures they gave, and what we can’t read"
            :columns="coverageColumns"
            :rows="data.companies"
            :row-key="coverageKey"
            align="top"
            nested
            stack
          >
            <template #cell-company="{ row }">
              <a
                :href="row.ir_url"
                target="_blank"
                rel="noopener noreferrer"
                class="underline underline-offset-2 hover:text-primary"
                >{{ row.company }}</a
              >
            </template>
            <template #cell-read="{ row }">{{ docs(row) }}</template>
            <template #cell-statements="{ row }">{{ row.statements }}</template>
            <template #cell-gap="{ row }">
              <!-- Nothing we can't read leaves the cell empty. -->
              <span v-if="row.gap" class="text-muted">{{ row.gap }}</span>
              <span v-else data-empty></span>
            </template>
          </TerminalTable>
        </TerminalExpand>

        <p class="max-w-2xl text-xs text-muted">
          Replays marked transcribed are our own machine transcript (AssemblyAI). Audio and
          transcripts are never published here.
        </p>
      </template>
    </div>
  </TerminalPanel>
</template>
