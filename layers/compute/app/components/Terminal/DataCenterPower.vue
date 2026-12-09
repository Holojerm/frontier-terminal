<script setup lang="ts">
// Epoch AI's data-center power per lab. A site counts for one lab: the lab that owns it
// when another tracked lab uses it too (Colossus 2 is xAI's, not Anthropic's). The total holds every site whoever owns or uses it, so rows don't sum to it; the line
// above the table says so. A row counted by owner (the user named only at #speculative)
// says so. A lab whose sites are all at 0 MW (planned) states that gap instead of a zero.

import type { DataCentersData } from '../../../shared/utils/compute-views'

const props = defineProps<{ data: DataCentersData; labs?: string[] }>()
const stamps = useStamps()

const mw = (v: number) => `${count(Math.round(v))} MW`
const h100 = (v: number) => compactCount(v)

const columns: TableColumn[] = [
  { key: 'lab', label: 'Lab' },
  { key: 'mw', label: 'Power', numeric: true, stack: 'labelled' },
  { key: 'h100e', label: 'H100-equivalents', numeric: true, stack: 'labelled' },
  { key: 'sites', label: 'Sites', numeric: true, hint: 'shared', stack: 'labelled' },
  { key: 'largest', label: 'Largest', stack: 'labelled' },
]
const rows = computed(() =>
  props.data.labs
    .filter((l) => !props.labs || props.labs.includes(l.lab))
    .map((l) => ({
      key: l.lab,
      lab: l.by_owner
        ? `${LAB_DISPLAY[l.lab]} (${l.by_owner === l.sites ? '' : `${l.by_owner} by `}owner, user speculative)`
        : LAB_DISPLAY[l.lab],
      unpowered: l.mw === 0,
      site_count: l.sites,
      mw: mw(l.mw),
      h100e: h100(l.h100e),
      sites: l.shared ? `${l.sites} (${l.shared})` : String(l.sites),
      largest: l.names.slice(0, 3).join(', '),
    })),
)
</script>

<template>
  <div class="space-y-3">
    <p class="text-sm text-muted">
      <span class="font-mono text-highlighted">{{ mw(data.total_mw) }}</span>
      across all {{ count(data.sites) }} sites, any owner, {{ h100(data.total_h100e) }}
      H100-equivalents, as of Epoch’s data on
      <time v-if="data.snapshot" :datetime="data.snapshot">{{ stamps.day(data.snapshot) }}</time
      ><template v-else>no date</template>. The labs below count only the sites tied to them.
    </p>
    <TerminalTable
      caption="Estimated data-center power per lab, by Epoch AI’s named users"
      :columns="columns"
      :rows="rows"
      :row-key="(r) => r.key"
      :gap="(r) => r.unpowered"
      :gap-columns="['mw', 'h100e']"
      nested
      stack
    >
      <template #gap="{ row: r }">
        <TerminalGap
          inline
          :title="EMPTY.notDisclosed"
          :reason="`No power online yet. Epoch puts current power at 0 MW for ${r.lab}’s ${r.site_count === 1 ? 'site' : 'sites'}. Its data counts power already online, so a site still being built reads as zero.`"
          :name="`Why ${r.lab} has no power figure`"
        />
      </template>
    </TerminalTable>
    <TerminalGap
      v-for="l in (data.speculative_only ?? []).filter(
        (x) => (!labs || labs.includes(x)) && !data.labs.some((r) => r.lab === x),
      )"
      :key="l"
      inline
      :title="`${LAB_DISPLAY[l]}: no site counted`"
      reason="Epoch names this lab as a user only at #speculative, which we don’t count."
    />
    <TerminalSources
      :sources="data.source ? [data.source] : []"
      :caveats="[{ text: data.caveat, label: 'estimates' }]"
    >
      <span>CC BY 4.0, Epoch AI</span>
    </TerminalSources>
  </div>
</template>
