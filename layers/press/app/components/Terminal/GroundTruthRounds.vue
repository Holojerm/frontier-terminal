<script setup lang="ts">
// The funding rounds the press reported, against the preferred-stock sales a lab's own
// registration filing states (scoreRounds in layers/press/server/utils/terminal-reported-rounds.ts).
// Only a lab that files can have a round checked, so the tally says how many can't be.

import type { GroundTruthRounds } from '../../../shared/types/ground-truth'

const props = defineProps<{ rounds: GroundTruthRounds; tolerancePct: number }>()

const summary = computed(() => {
  const t = props.rounds.tally
  const parts = [
    `${count(t.checked)} of ${count(t.rounds)} reported ${t.rounds === 1 ? 'round has' : 'rounds have'} a filed sale to check against.`,
    `${count(t.confirmed)} confirmed within ${props.tolerancePct}%, ${count(t.differs)} differ.`,
  ]
  if (t.median_abs_error_pct !== null)
    parts.push(`The median miss is ${percent(t.median_abs_error_pct)}.`)
  if (t.restated) parts.push(`${count(t.restated)} came after the filing and aren’t scored.`)
  if (t.unfiled)
    parts.push(
      `${count(t.unfiled)} ${t.unfiled === 1 ? 'is' : 'are'} for labs that file no registration statement, so nothing can check them.`,
    )
  return parts.join(' ')
})
</script>

<template>
  <TerminalPanel
    id="rounds"
    title="Funding rounds against filings"
    note="A round the press reported, against the preferred-stock sale the lab’s own registration filing states for the same months. A positive error means the press was high."
    :more="{ label: 'Every reported round', to: '/revenue?tab=press' }"
  >
    <div class="space-y-3">
      <p class="text-sm text-muted">{{ summary }}</p>
      <TerminalReportedRoundsTable
        v-if="rounds.checked.length"
        :rounds="rounds.checked"
        caption="Reported funding rounds with the filed sale each was checked against, newest first"
      />
    </div>
  </TerminalPanel>
</template>
