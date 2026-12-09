<script setup lang="ts">
// Who is tied to the lab: the listed companies a filing or a cited page names, what the
// hyperscalers file about it, those companies' hiring and earnings-call guidance, and the
// data-center power behind it. The lab page's first section and the sheet's first block.

const props = defineProps<{ data: LabData; compact?: boolean }>()

const sheet = computed(() => props.data.sheet.value)
const display = props.data.display
const lab = props.data.lab
const listed = computed(() => props.data.listed.data.value)
const listedCount = computed(() => listed.value?.counts.companies ?? 0)
// A lab no filing ties to a listed company may still have deals the press names (Mistral, ASML).
const pressNamed = computed(() =>
  pressCounterparties(props.data.truth.data.value?.deals.reports ?? [], lab).slice(0, 3),
)

const tied = computed<SheetFigure>(() => {
  const l = sheet.value.listed
  return l.rows.length
    ? {
        label: 'Listed companies tied',
        value: String(l.rows.length),
        delta: null,
        // The sheet lists them in the table under it.
        lines: props.compact ? [] : [l.rows.map((r) => r.ticker).join(' ')],
        gap: null,
        ref: l.ref,
      }
    : { label: 'Listed companies tied', value: null, delta: null, lines: [], gap: l.gap, ref: null }
})
const headline = computed(() => [tied.value, sheet.value.power])
const fold = computed(() => props.data.fold.value)
const notCovered = computed(() => notCoveredOf([[sheet.value.power, 'data-center power']]))
</script>

<template>
  <template v-if="compact">
    <TearSheetSection
      v-if="fold.show.companies"
      id="companies"
      title="Companies"
      class="sm:col-span-2 print:col-span-2"
    >
      <LabFigures :figures="headline" :sources="sheet.sources" compact wide />
    </TearSheetSection>
  </template>
  <div v-else id="companies" class="grid gap-6">
    <TerminalNotCovered :entity="display" :items="notCovered" />
    <LabFigures :figures="headline" :sources="sheet.sources" />
    <TerminalListed v-if="listedCount" :data="listed!" :lab="lab" />
    <TerminalGap
      v-else-if="pressNamed.length"
      :title="EMPTY.noneFiled"
      :reason="`No filing ties a listed company to ${display} yet. Press reports name ${andList(pressNamed)} in ${display}’s deals.`"
      :action="{ label: 'See the deals', to: '#deals' }"
    />
  </div>

  <LabBlock
    v-if="compact && sheet.listed.rows.length"
    id="listed"
    title="Listed companies"
    note="What a filing or a cited page says ties each one to the lab"
    compact
    wide
  >
    <TerminalTable
      :caption="`Listed companies a filing or a cited page ties to ${display}`"
      :columns="[
        { key: 'ticker', label: 'Ticker', class: 'font-mono', stack: 'inline' },
        { key: 'company', label: 'Company', stack: 'inline' },
        { key: 'group', label: 'What it is', class: 'max-sm:text-muted', stack: 'inline' },
        { key: 'ties', label: 'What ties it to a lab', stack: 'inline' },
      ]"
      :rows="sheet.listed.rows"
      :row-key="(r) => r.ticker"
      align="top"
      nested
      flow
      stack
    />
    <p class="text-xs text-muted">
      The figures and quotes behind each tie are on the Dependencies page<TearSheetRef
        :n="sheet.listed.ref"
      />.
    </p>
  </LabBlock>

  <LabBlock
    v-if="compact ? fold.show.exposure : sheet.exposure.lines.length || sheet.exposure.gaps.length"
    id="exposure"
    title="Hyperscaler filings"
    note="Each line is the filer’s own number, newest value per line"
    :compact="compact"
    :more="{ label: 'Every filer, every quarter', to: `/exposure#${lab}` }"
    :refs="sheet.exposure.lines.map((l) => l.ref)"
    :sources="sheet.sources"
    wide
    :flush="!compact && sheet.exposure.lines.length > 0"
  >
    <TerminalTable
      v-if="sheet.exposure.lines.length"
      :caption="`What public hyperscalers report about ${display}, newest value per line`"
      :columns="[
        { key: 'label', label: 'Line' },
        { key: 'period', label: 'Period', class: 'whitespace-nowrap text-muted', stack: 'inline' },
        { key: 'value', label: 'As filed', numeric: true, class: 'font-mono', stack: 'inline' },
      ]"
      :rows="sheet.exposure.lines"
      :row-key="(r) => r.key"
      :nested="compact"
      flow
      stack
    >
      <template #cell-value="{ row }">{{ row.value }}<TearSheetRef :n="row.ref" /></template>
    </TerminalTable>
    <p v-for="g in sheet.exposure.gaps" :key="g.title" :class="compact ? undefined : 'p-3'">
      <TearSheetGap :title="g.title" :reason="compact ? null : g.reason" />
    </p>
    <p
      v-if="!compact && !sheet.exposure.lines.length && !sheet.exposure.gaps.length"
      class="text-xs text-muted"
    >
      None of the {{ sheet.exposure.filers || 'hyperscaler' }} filers we read tags a line on
      {{ display }}.
    </p>
  </LabBlock>

  <!-- On the page, a lab with no tied company has no board or call to show: the headline says so. -->
  <LabBlock
    v-if="compact ? fold.show.boards : !sheet.boards.gap"
    id="listed-hiring"
    title="Hiring at listed companies"
    :note="sheet.boards.rows.length ? 'Each tied company’s job board, newest read' : null"
    :compact="compact"
    :more="{ label: 'Every board, weekly', to: '/hiring#listed' }"
    :refs="sheet.boards.rows.map((r) => r.ref)"
    :sources="sheet.sources"
    wide
    :flush="!compact && sheet.boards.rows.length > 0"
  >
    <TerminalTable
      v-if="sheet.boards.rows.length"
      :caption="`Open roles at the listed companies tied to ${display}, from each company’s job board`"
      :columns="[
        { key: 'ticker', label: 'Ticker', class: 'font-mono', stack: 'inline' },
        { key: 'company', label: 'Company', stack: 'inline' },
        { key: 'open', label: 'Open roles', numeric: true, class: 'font-mono', stack: 'labelled' },
        {
          key: 'datacenter',
          label: 'Data-center',
          numeric: true,
          class: 'font-mono',
          stack: 'labelled',
        },
        { key: 'change', label: 'On the week before', stack: 'labelled' },
        { key: 'read', label: 'Read', class: 'font-mono', stack: 'labelled' },
      ]"
      :rows="sheet.boards.rows"
      :row-key="(r) => r.key"
      :gap="(r) => r.gap !== null"
      :gap-columns="['open', 'datacenter', 'change', 'read']"
      :nested="compact"
      flow
      stack
    >
      <template #cell-open="{ row }">{{ row.open ?? '—' }}</template>
      <template #cell-datacenter="{ row }"
        >{{ row.datacenter }}<TearSheetRef :n="row.ref"
      /></template>
      <template #gap="{ row }">
        <TearSheetGap :title="row.gap!.title" :reason="compact ? null : row.gap!.reason" />
      </template>
    </TerminalTable>
    <div
      v-if="sheet.boards.notes.length || sheet.boards.gap"
      :class="compact ? 'space-y-2' : 'space-y-1 p-3'"
    >
      <p v-for="n in sheet.boards.notes" :key="n" class="text-xs text-muted">{{ n }}</p>
      <TearSheetGap
        v-if="sheet.boards.gap"
        :title="sheet.boards.gap.title"
        :reason="compact ? null : sheet.boards.gap.reason"
      />
    </div>
  </LabBlock>

  <LabBlock
    v-if="compact ? fold.show.calls : !sheet.calls.gap"
    id="calls"
    title="Earnings-call guidance"
    :note="sheet.calls.rows.length ? 'What each tied company guided, against what it filed' : null"
    :compact="compact"
    :more="{ label: 'Every company’s guidance', to: '/ground-truth#call-guidance' }"
    :refs="sheet.calls.rows.flatMap((r) => r.refs)"
    :sources="sheet.sources"
    wide
  >
    <div :class="compact ? 'space-y-2' : 'space-y-3'">
      <p v-if="sheet.calls.summary" class="text-xs text-muted">{{ sheet.calls.summary }}</p>
      <TerminalTable
        v-if="sheet.calls.rows.length"
        :caption="`Earnings-call guidance from the listed companies tied to ${display}, scored against later filings, newest filing first`"
        :columns="[
          { key: 'ticker', label: 'Ticker', class: 'font-mono', stack: 'inline' },
          { key: 'company', label: 'Company', stack: 'inline' },
          {
            key: 'scored',
            label: 'Scored',
            numeric: true,
            class: 'whitespace-nowrap font-mono',
            stack: 'labelled',
          },
          { key: 'results', label: 'Results', stack: 'labelled' },
          { key: 'newest', label: 'Newest scored figure', stack: 'labelled' },
        ]"
        :rows="sheet.calls.rows"
        :row-key="(r) => r.ticker"
        align="top"
        nested
        flow
        stack
      >
        <template #cell-newest="{ row }">
          <template v-if="row.newest">{{ row.newest }}<TearSheetRef :n="row.refs" /></template>
          <span v-else class="text-muted">{{ EMPTY.noneFiled }}</span>
        </template>
      </TerminalTable>
      <p v-if="sheet.calls.folded" class="text-xs text-muted">{{ sheet.calls.folded }}</p>
      <TearSheetGap
        v-if="sheet.calls.gap"
        :title="sheet.calls.gap.title"
        :reason="compact ? null : sheet.calls.gap.reason"
      />
    </div>
  </LabBlock>
</template>
