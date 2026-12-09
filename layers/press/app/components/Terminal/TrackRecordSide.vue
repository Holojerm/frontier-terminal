<script setup lang="ts">
import type { TrackRecordRow, TrackRecordSide } from '../../../shared/types/track-record'

const props = defineProps<{
  side: TrackRecordSide
  row: TrackRecordRow
  /** Both sides share one search window: the row's second side leaves out the date the first gives. */
  quietWindow?: boolean
}>()

const stamps = useStamps()

const STATE_TEXT: Record<Exclude<TrackRecordState, 'matched'>, string> = {
  'window-open': 'Window still open',
  'not-searched': 'Not searched yet',
  'not-searchable': 'Not searched',
  'no-feed': 'No feed',
  'none-found': 'None found',
  'not-yet-rated': 'Not yet rated',
  'no-match': 'No match',
}

const reason = computed(() => {
  const s = props.side
  if (s.state === 'matched') return null
  if (s.state === 'window-open') {
    return props.quietWindow
      ? { text: STATE_TEXT['window-open'], detail: null }
      : { text: `Searched after ${stamps.absolute(props.row.window_to)}`, detail: null }
  }
  const detail =
    s.state === 'not-yet-rated'
      ? `${s.rated} of ${s.candidates} rated so far.`
      : s.state === 'no-match'
        ? `${s.candidates} found, none the same event.`
        : s.detail
  return { text: STATE_TEXT[s.state], detail }
})
</script>

<template>
  <template v-if="side.hit">
    <TerminalSourceLink
      :url="side.hit.url"
      class="text-default underline underline-offset-2 hover:text-primary"
      >{{ side.hit.title }}</TerminalSourceLink
    >
    <span class="block text-xs text-muted">
      {{ side.hit.outlet }} ·
      <TerminalStamp :at="side.hit.published_at" />
    </span>
    <span v-if="side.searched_from" class="block text-xs text-dimmed"
      >Searched only from {{ stamps.absolute(side.searched_from) }}, so not in the tally.</span
    >
  </template>
  <template v-else-if="reason">
    <span class="text-xs text-muted">{{ reason.text }}</span>
    <span v-if="reason.detail" class="block text-xs text-dimmed">{{ reason.detail }}</span>
  </template>
</template>
