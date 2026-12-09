<script setup lang="ts">
// The power layer: Epoch AI's data-center power, who powers each lab site
// (layers/compute/shared/utils/power-sites.ts), the filed debt behind the sites, and the grid load around them
// (layers/compute/shared/utils/grid-load.ts), a tab each. The site list runs with the page, not in a box.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.7',
    title: 'Power',
    summary:
      'Epoch AI’s estimate of data-center power per lab and per site, and the utilities, generators and equipment makers tied to each site. The notes campus builders filed to fund the sites, average demand on each grid that holds one (EIA-930), and the large load ERCOT has approved to energize.',
  },
})

const [{ data: power, error }, { data: suppliers }, { data: grid }] = await Promise.all([
  useFetch<DataCentersData>('/api/datacenters'),
  useFetch<PowerSitesData>('/api/power-sites'),
  useFetch<GridLoadData>('/api/grid-load'),
])

useSeo({
  title: 'Power: AI data-center power per lab and site, the utilities behind them, and grid load',
  description:
    'Data-center power per frontier lab and per site from Epoch AI, the utilities and generators tied to each site, and grid load where the sites are.',
  dateModified: power.value?.as_of,
})

const stamps = useStamps()

const siteColumns: TableColumn[] = [
  { key: 'name', label: 'Site' },
  { key: 'power', label: 'Power', numeric: true, stack: 'labelled' },
  { key: 'h100', label: 'H100e', numeric: true, stack: 'labelled' },
  {
    key: 'owner',
    label: 'Owner',
    class: 'max-sm:flex! max-sm:basis-full! max-sm:items-baseline',
    stack: 'labelled',
  },
  {
    key: 'users',
    label: 'Users',
    class: 'max-sm:flex! max-sm:basis-full! max-sm:items-baseline',
    stack: 'labelled',
  },
  { key: 'country', label: 'Country', stack: 'inline', class: 'max-sm:text-muted' },
]
// Epoch's "Oracle #confident, Google DeepMind #speculative" as names, each with its tag.
const tagged = (list: string) =>
  list
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const m = x.match(/^(.*?)\s*#(\w+)$/)
      return m ? { name: m[1]!, tag: m[2]! } : { name: x, tag: null }
    })

// A site still being built reads 0 MW in Epoch's data: "planned", never a zero.
const sites = computed(() =>
  (power.value?.site_list ?? []).map((s) => ({
    ...s,
    planned: s.mw === 0,
    power: s.mw === 0 ? 'planned' : `${count(Math.round(s.mw))} MW`,
    // Epoch counts no chips at a site it counts no power at: both read "planned".
    h100: computeMeasured(siteH100eGap(s), () =>
      s.h100e === 0 ? 'planned' : count(Math.round(s.h100e!)),
    ),
    ownerTags: tagged(s.owner),
    userTags: tagged(s.users),
  })),
)
const TOP_SITES = 25

const hasDebt = computed(() => power.value?.site_list.some((s) => s.debt.length) ?? false)
const hasGrid = computed(() => Boolean(grid.value?.ercot.months.length || grid.value?.areas.length))
const hasSuppliers = computed(() =>
  Boolean(suppliers.value?.sites.length || suppliers.value?.uncovered.length),
)
// Four questions, a tab each: how much power each lab has and where, who supplies it, what
// debt funds the sites, and the load on the grids around them. On one page they ran 29
// phone screens.
const tabs = computed(() => [
  ...(power.value?.snapshot ? [{ value: 'sites', label: 'Sites' }] : []),
  ...(hasSuppliers.value ? [{ value: 'suppliers', label: 'Suppliers' }] : []),
  ...(hasDebt.value ? [{ value: 'debt', label: 'Debt' }] : []),
  ...(hasGrid.value ? [{ value: 'grid', label: 'Grid' }] : []),
])
const top = computed(() => sites.value.slice(0, TOP_SITES))
const rest = computed(() => sites.value.slice(TOP_SITES))
</script>

<template>
  <TerminalPage
    range
    title="Power"
    lede="How much data-center power each lab is bringing online, who supplies it, and the load on the grids where the sites are."
    :as-of="power?.as_of"
    method="power"
    :error="Boolean(error)"
    error-title="Data-center power didn’t load"
    error-body="Try reloading in a minute."
  >
    <TerminalTabs :tabs="tabs">
      <template #sites>
        <TerminalPanel
          v-if="power?.snapshot"
          id="power"
          title="Data-center power per lab"
          note="Epoch AI’s estimate, for sites where Epoch names the lab a confident or likely user, or the owner when the user is speculative."
        >
          <TerminalDataCenterPower :data="power" />
        </TerminalPanel>

        <TerminalPanel
          v-if="power?.snapshot"
          id="sites"
          title="Every site"
          :note="`${count(power.sites)} sites in Epoch’s data as of ${stamps.day(power.snapshot)}, largest first.`"
        >
          <TerminalTable
            caption="The largest AI data centers tracked by Epoch AI, with estimated power and named users"
            :columns="siteColumns"
            :rows="top"
            :row-key="(s) => s.name"
            nested
            flow
            stack
          >
            <template #cell-owner="{ row }"
              ><TerminalEpochNames :names="row.ownerTags" what="owner" :site="row.name"
            /></template>
            <template #cell-users="{ row }"
              ><TerminalEpochNames :names="row.userTags" what="users" :site="row.name"
            /></template>
            <template #cell-power="{ row }">
              <span :class="row.planned ? 'text-muted' : undefined">{{ row.power }}</span>
            </template>
            <template #cell-h100="{ row }">
              <TerminalMeasured v-slot="{ value }" :of="row.h100">
                <span :class="row.planned ? 'text-muted' : undefined">{{ value }}</span>
              </TerminalMeasured>
            </template>
          </TerminalTable>
          <TerminalExpand
            v-if="rest.length"
            :show="`The other ${count(rest.length)} sites`"
            hide="Hide the other sites"
          >
            <TerminalTable
              caption="The rest of the AI data centers tracked by Epoch AI, largest first"
              :columns="siteColumns"
              :rows="rest"
              :row-key="(s) => s.name"
              nested
              flow
              stack
            >
              <template #cell-owner="{ row }"
                ><TerminalEpochNames :names="row.ownerTags" what="owner" :site="row.name"
              /></template>
              <template #cell-users="{ row }"
                ><TerminalEpochNames :names="row.userTags" what="users" :site="row.name"
              /></template>
              <template #cell-power="{ row }">
                <span :class="row.planned ? 'text-muted' : undefined">{{ row.power }}</span>
              </template>
              <template #cell-h100="{ row }">
                <TerminalMeasured v-slot="{ value }" :of="row.h100">
                  <span :class="row.planned ? 'text-muted' : undefined">{{ value }}</span>
                </TerminalMeasured>
              </template>
            </TerminalTable>
          </TerminalExpand>
          <template #foot>
            <TerminalSources :sources="power.source ? [power.source] : []">
              <span>CC BY 4.0, Epoch AI</span>
            </TerminalSources>
          </template>
        </TerminalPanel>
      </template>
      <template #suppliers>
        <TerminalPanel
          v-if="suppliers && hasSuppliers"
          id="suppliers"
          title="Who powers the lab sites"
          note="The utility, generator, equipment maker or site host for each lab site. Planned is Epoch’s furthest estimate."
        >
          <TerminalPowerSites :data="suppliers" />
        </TerminalPanel>
      </template>
      <template #debt>
        <TerminalPanel
          v-if="power && hasDebt"
          id="campus-debt"
          title="Filed debt behind the sites"
          note="Notes a listed builder sold to fund a site’s campus, from its own SEC filings."
        >
          <TerminalCampusDebt :data="power" />
        </TerminalPanel>
      </template>
      <template #grid>
        <TerminalPanel
          v-if="grid?.ercot.months.length"
          id="ercot-large-loads"
          title="Large loads on ERCOT"
          note="Large load ERCOT has approved to energize, and the sum of each one’s monthly peak, from ERCOT’s monthly reports."
        >
          <TerminalErcotLargeLoads :ercot="grid.ercot" :caveat="grid.caveat" />
        </TerminalPanel>

        <TerminalPanel
          v-if="grid?.areas.length"
          id="grid-load"
          title="Grid load where the lab sites are"
          note="Average demand on each grid that holds a lab site, from EIA. Grid demand, not data-center use."
        >
          <TerminalGridLoad :data="grid" />
        </TerminalPanel>
      </template>
    </TerminalTabs>

    <p class="text-sm">
      <NuxtLink to="/compute" class="text-primary underline underline-offset-2"
        >GPU prices and capacity</NuxtLink
      >
      ·
      <NuxtLink to="/credit" class="text-primary underline underline-offset-2"
        >What the builders pay to borrow</NuxtLink
      >
      ·
      <NuxtLink to="/dependencies#listed" class="text-primary underline underline-offset-2"
        >Every ticker tied to the labs</NuxtLink
      >
    </p>
  </TerminalPage>
</template>
