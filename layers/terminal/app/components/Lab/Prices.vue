<script setup lang="ts">
// The lab's API prices by class with each row's last change, its new SKUs, and where its
// newest model sits on Epoch's Capabilities Index.

const props = defineProps<{ data: LabData; compact?: boolean }>()

/** Releases the page lists before the rest fold away. */
const RELEASES_SHOWN = 10

const sheet = computed(() => props.data.sheet.value)
const display = props.data.display
const lab = props.data.lab
const prices = computed(() => props.data.prices.data.value)
const labSkus = computed(() => prices.value?.lab_skus ?? 0)
// One row per model and day, as the sheet prints them.
const labReleases = computed(() => sheet.value.releases.all)
const earlierReleases = computed(() => labReleases.value.length - RELEASES_SHOWN)
// A model id stays on one line from `sm`. On a phone a long one wraps, or its row runs
// past the right edge.
const MODEL_ID = 'font-mono max-sm:wrap-anywhere sm:whitespace-nowrap'
const releaseColumns: TableColumn[] = [
  { key: 'date', label: 'First seen', class: 'whitespace-nowrap' },
  { key: 'model', label: 'Model', class: MODEL_ID, stack: 'inline' },
  { key: 'tier', label: 'Tiers', stack: 'labelled' },
  { key: 'input', label: 'In $/Mtok', numeric: true, stack: 'labelled' },
  { key: 'output', label: 'Out $/Mtok', numeric: true, stack: 'labelled' },
]
const releaseSources = computed(() =>
  [...new Map(labReleases.value.map((r) => [r.source.source_url, r.source])).values()].slice(0, 3),
)
const fold = computed(() => props.data.fold.value)
const capability = computed(() => props.data.capability.data.value)
const labCapability = computed(() => capability.value?.rows ?? [])
const newestCapability = computed(() => capability.value?.labs[0]?.newest ?? null)

// A lab whose page names no class has a matrix row of gaps; the readout already says
// "Not disclosed", so the tab states it once and leads with the catalog instead.
const matrixGaps = computed(() => {
  const cells = prices.value?.matrix.cells ?? []
  return cells.length > 0 && cells.every((c) => !c.priced)
})
const matrixGap = computed(() => {
  const cells = prices.value?.matrix.cells ?? []
  const cell = cells[0]
  if (!matrixGaps.value || !cell) return null
  const classes = andList(prices.value!.matrix.classes.map((c) => c.label.toLowerCase()))
  return {
    lead: `${classes.charAt(0).toUpperCase()}${classes.slice(1)} prices:`,
    title: priceGapTitle(cell),
    reason: cell.gap ?? undefined,
  }
})

const fmt = useFigures()
const stamps = useStamps()
// The readout's cell, so the section's headline is the header's figure.
const flagship = computed(
  () =>
    readoutCells(
      props.data.summary.value,
      props.data.rankings.data.value?.provenance,
      fmt.usd,
      stamps.day,
    ).prices,
)
</script>

<template>
  <template v-if="compact">
    <LabBlock
      v-if="fold.show.prices"
      id="prices"
      title="API prices"
      :note="sheet.tierNote"
      compact
      wide
    >
      <TerminalTable
        v-if="fold.prices.length"
        :caption="`${display} list prices by class, with the newest change`"
        :columns="[
          { key: 'label', label: 'Class' },
          { key: 'model', label: 'Model', class: MODEL_ID, stack: 'inline' },
          { key: 'input', label: 'In', numeric: true, class: 'font-mono', stack: 'labelled' },
          { key: 'output', label: 'Out', numeric: true, class: 'font-mono', stack: 'labelled' },
          { key: 'change', label: 'Last change', stack: 'labelled' },
        ]"
        :rows="fold.prices"
        :row-key="(r) => r.class"
        nested
        flow
        stack
      >
        <template #cell-model="{ row }">
          <template v-if="row.model">{{ row.model }}<TearSheetRef :n="row.ref" /></template>
          <span v-else class="text-muted">none</span>
        </template>
      </TerminalTable>
      <TerminalTable
        v-else-if="sheet.catalog.length"
        :caption="`${display}’s dearest chat SKUs, from its price page`"
        :columns="[
          { key: 'model', label: 'Model', class: MODEL_ID },
          { key: 'input', label: 'In', numeric: true, class: 'font-mono', stack: 'labelled' },
          { key: 'output', label: 'Out', numeric: true, class: 'font-mono', stack: 'labelled' },
        ]"
        :rows="sheet.catalog"
        :row-key="(r) => r.key"
        nested
        flow
        stack
      >
        <template #cell-model="{ row }">{{ row.model }}<TearSheetRef :n="row.ref" /></template>
      </TerminalTable>
      <p v-else class="text-xs text-muted">The price matrix didn’t load.</p>
    </LabBlock>

    <LabBlock
      id="releases"
      title="New SKUs"
      :note="
        sheet.releases.rows.length ? 'First listed on a tracked page, with the launch price' : null
      "
      compact
      wide
    >
      <template v-if="sheet.releases.rows.length">
        <TerminalTable
          :caption="`${display} SKUs first listed on a tracked price page, newest first`"
          :columns="[
            { key: 'date', label: 'First seen', class: 'whitespace-nowrap font-mono' },
            { key: 'model', label: 'Model', class: MODEL_ID, stack: 'inline' },
            { key: 'tier', label: 'Tier', stack: 'labelled' },
            { key: 'input', label: 'In', numeric: true, class: 'font-mono', stack: 'labelled' },
            { key: 'output', label: 'Out', numeric: true, class: 'font-mono', stack: 'labelled' },
          ]"
          :rows="sheet.releases.rows"
          :row-key="(r) => r.key"
          nested
          flow
          stack
        >
          <template #cell-model="{ row }">{{ row.model }}<TearSheetRef :n="row.ref" /></template>
          <template #cell-tier="{ row }">{{ row.tier ?? '—' }}</template>
        </TerminalTable>
        <p v-if="sheet.releases.more" class="text-xs text-muted">
          {{ sheet.releases.more }} earlier on the {{ display }} page.
        </p>
      </template>
      <p v-else-if="sheet.releases.gap">
        <TearSheetGap :title="sheet.releases.gap.title" />
      </p>
      <LabFigures :figures="[sheet.capability]" :sources="sheet.sources" compact />
    </LabBlock>
  </template>

  <div v-else id="prices" class="grid gap-6">
    <dl class="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
      <TerminalFigure
        v-if="!flagship.gap"
        :label="flagship.label"
        :value="flagship.value"
        :sub="flagship.sub"
        :source="flagship.source"
        :gap="flagship.gap"
      />
      <TerminalFigure
        label="SKUs listed"
        :value="labSkus ? String(labSkus) : null"
        :to="`/prices?provider=${lab}#catalog`"
        :gap="
          labSkus
            ? null
            : { title: EMPTY.notReadable, reason: 'No SKU read from this lab’s pages yet.' }
        "
      />
    </dl>

    <TerminalPanel
      id="price-list"
      title="API prices"
      note="$ per million tokens."
      :more="
        labSkus > (prices?.rows.length ?? 0)
          ? { label: `All ${labSkus} ${display} SKUs`, to: `/prices?provider=${lab}#catalog` }
          : undefined
      "
      flush
    >
      <template v-if="prices">
        <p v-if="matrixGap" class="p-3 text-xs text-muted">
          {{ matrixGap.lead }}
          <TerminalGap
            inline
            :title="matrixGap.title"
            :reason="matrixGap.reason"
            :name="`Why ${display} has no price by class`"
          />
        </p>
        <TerminalPriceMatrix v-else :matrix="prices.matrix" :providers="[lab]" />
        <div v-if="labSkus" class="border-t border-default p-3">
          <TerminalPriceTable :prices="prices" bare />
        </div>
      </template>
    </TerminalPanel>

    <div class="grid gap-6 xl:grid-cols-2">
      <TerminalPanel
        id="releases"
        title="Releases"
        note="SKUs first listed on a tracked page, with the launch price."
        :more="{ label: 'Every lab’s releases', to: '/releases' }"
        :flush="labReleases.length > 0"
      >
        <template v-if="labReleases.length">
          <TerminalTable
            :caption="`${display} SKUs first listed on a tracked price page, one row per model and day, newest first`"
            :columns="releaseColumns"
            :rows="labReleases.slice(0, RELEASES_SHOWN)"
            :row-key="(r) => r.key"
            flow
            stack
          >
            <template #cell-tier="{ row }">{{ row.tier ?? '—' }}</template>
          </TerminalTable>
          <div v-if="earlierReleases > 0" class="border-t border-default px-3">
            <TerminalExpand
              :show="`Show ${earlierReleases} earlier release${earlierReleases === 1 ? '' : 's'}`"
              hide="Hide the earlier releases"
            >
              <TerminalTable
                :caption="`Earlier ${display} SKUs, one row per model and day`"
                :columns="releaseColumns"
                :rows="labReleases.slice(RELEASES_SHOWN)"
                :row-key="(r) => r.key"
                flow
                stack
              >
                <template #cell-tier="{ row }">{{ row.tier ?? '—' }}</template>
              </TerminalTable>
            </TerminalExpand>
          </div>
        </template>
        <TerminalGap
          v-else-if="sheet.releases.gap"
          :title="sheet.releases.gap.title"
          :reason="sheet.releases.gap.reason ?? undefined"
        />
        <template v-if="releaseSources.length" #foot>
          <TerminalSources :sources="releaseSources" />
        </template>
      </TerminalPanel>

      <TerminalPanel
        id="capability"
        title="Capability at release"
        :note="
          newestCapability?.frontier
            ? `Epoch Capabilities Index. ${newestCapability.model} scored ${grouped(newestCapability.eci, 1)} against ${grouped(newestCapability.frontier.eci, 1)} for the best closed model before it.`
            : 'Epoch Capabilities Index, against the best closed model before each release.'
        "
        :flush="labCapability.length > 0"
      >
        <template v-if="labCapability.length">
          <TerminalCapabilityTable
            :rows="labCapability.slice(0, RELEASES_SHOWN)"
            :caption="`${display} models on the Epoch Capabilities Index against the closed frontier at release, newest first`"
            flow
            scoped
          />
          <div v-if="labCapability.length > RELEASES_SHOWN" class="border-t border-default px-3">
            <TerminalExpand
              :show="`Show ${labCapability.length - RELEASES_SHOWN} earlier models`"
              hide="Hide the earlier models"
            >
              <TerminalCapabilityTable
                :rows="labCapability.slice(RELEASES_SHOWN)"
                :caption="`Earlier ${display} models on the Epoch Capabilities Index`"
                flow
                scoped
              />
            </TerminalExpand>
          </div>
        </template>
        <TerminalGap
          v-else-if="capability"
          :title="EMPTY.notDisclosed"
          reason="Epoch’s index scores no model of this lab yet."
        />
        <TerminalGap v-else title="Didn’t load." />
        <template v-if="capability?.source" #foot>
          <TerminalSources :sources="[capability.source]">
            <NuxtLink to="/releases#capability" class="underline underline-offset-2"
              >Every lab</NuxtLink
            >
          </TerminalSources>
        </template>
      </TerminalPanel>
    </div>
  </div>
</template>
