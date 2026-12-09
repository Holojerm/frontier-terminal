<script setup lang="ts" generic="T">
// The one table (DESIGN.md › Component behavior › Tables). The first column (or
// the `rowHeader` one) is a row header. A row whose source has nothing to show
// keeps its label and its `keep` columns and states the gap in one spanning
// cell, never a run of dashes that reads as zeros.
//
// A column with no cell slot prints the row's own value: a string or number as it is, a
// `Measured` as its value or its stated gap, and nothing at all for a missing one. There is
// no stand-in: a cell that is empty is empty (and marked, so a phone drops its label), and
// a missing figure a reader should be told about is a `Measured` with its gap.
//
// A secondary table scrolls in a box capped at 70svh (dvh follows the mobile URL
// bar, so capped boxes resized mid-swipe and the page jumped). The primary table
// (`flow`) runs as long as its rows, so the page never scrolls a box inside a
// scroll. A scrolling box is a named, focusable region so a keyboard can scroll
// it (WCAG 2.1.1). Its clipped edges fade, except on focus, since a mask would
// also hide the focus ring.

import type { TableBand, TableColumn } from '#layers/core/app/types/terminal-ui'
import { isMeasured, type Measured } from '../../../shared/utils/empty-states'

const props = withDefaults(
  defineProps<{
    caption: string
    columns: TableColumn[]
    rows: T[]
    rowKey: (row: T) => string
    /** True when the row states a gap instead of figures; the `#gap` slot fills it. */
    gap?: (row: T) => boolean
    /** Which columns the gap cell replaces, when not all but the first and the kept ones. */
    gapColumns?: string[]
    rowId?: (row: T) => string | undefined
    rowClass?: (row: T) => string | undefined
    nested?: boolean
    /**
     * Pad the outer cells (default). A table in a `flush` panel runs to the
     * border and needs the inset; one inside a padded body already has it.
     */
    edge?: boolean
    /** Which column names the row (`<th scope="row">`); the first by default. */
    rowHeader?: string
    /** `top` for rows whose cells wrap to several lines. */
    align?: 'baseline' | 'top'
    /**
     * The page's primary table: no scroll box, it runs as long as its rows and
     * its header sticks under the site header instead. Below `lg` it still
     * scrolls sideways in its own box, where the header does not stick.
     */
    flow?: boolean | 'top'
    /** Below `sm`, each row stacks as label/value lines instead of scrolling sideways. */
    stack?: boolean
    /**
     * Fold gap rows that state the same gap into one line naming them all, after
     * the rows with figures. Returns the gap's identity: its text, usually.
     */
    foldGaps?: (row: T) => string
    /** A row's name in a folded gap line; the row header's value by default. */
    rowName?: (row: T) => string
    /**
     * Split the rows into groups, each headed by one spanning line: rows that
     * share a value run together under it, in the order the value first appears.
     */
    group?: (row: T) => string
    /** Headings over runs of adjacent columns, in a row above the column labels. */
    bands?: readonly TableBand[]
  }>(),
  // Vue casts an absent boolean prop to false; `edge` reads absent as true.
  { edge: true },
)

defineSlots<
  {
    [K in `cell-${string}`]?: (p: { row: T; index: number }) => unknown
  } & {
    /** `rows` is set on a folded line: every row it names, `row` the first. */
    gap?: (p: { row: T; rows?: T[] }) => unknown
    /** One name in a folded line, where each needs its own reason beside it. */
    'fold-name'?: (p: { row: T }) => unknown
  }
>()

/** The contiguous columns a gap row replaces: `gapColumns`, else every column but the first and the `keep` ones. */
const gapKeys = computed(
  () =>
    props.gapColumns ??
    props.columns
      .slice(1)
      .filter((c) => !c.keep)
      .map((c) => c.key),
)

// Source cells inside a table render on one line (ProvenanceTag reads this).
provide(IN_TERMINAL_TABLE, true)

// Cell padding is set once on the <table>: per cell it was about a quarter of
// /prices' markup. `>*>tr>*` reaches only this table's own rows, never a table
// nested in a cell. Compact density is a `data-density` on <html> set before
// first paint (plugins/reader-prefs.ts), so the class list matches on server and
// client.
const pad = computed(() => [
  props.nested
    ? '[&>*>tr>*]:px-2 [&>*>tr>*]:py-1 in-data-[density=compact]:[&>*>tr>*]:py-0.5'
    : '[&>*>tr>*]:px-3 [&>*>tr>*]:py-2 in-data-[density=compact]:[&>*>tr>*]:py-1',
  props.nested || props.edge === false
    ? '[&>*>tr>:first-child]:pl-0 [&>*>tr>:last-child]:pr-0'
    : undefined,
  // A rule between row groups: each body's last row drops its own.
  '[&>tbody+tbody]:border-t [&>tbody+tbody]:border-default',
  // The band row sits on the column labels: its rule is the gap between them.
  props.bands?.length ? '[&>thead>tr:first-child>*]:pb-0' : undefined,
])

// The phone form, set once on the <table> like the padding. Its selectors name
// `tbody` and `td`/`th`, so they outrank the padding's `*`s. A cell's label comes
// from `data-label`; `data-stack` marks the inline and hidden ones. Below `sm` the
// header row is only for a screen reader.
const stacked = computed(() =>
  props.stack
    ? [
        'max-sm:block max-sm:[&>thead]:sr-only max-sm:[&>tbody]:block',
        'max-sm:[&>tbody>tr]:flex max-sm:[&>tbody>tr]:flex-wrap max-sm:[&>tbody>tr]:gap-x-3 max-sm:[&>tbody>tr]:gap-y-1 max-sm:[&>tbody>tr]:py-2 in-data-[density=compact]:max-sm:[&>tbody>tr]:py-1',
        props.nested || props.edge === false ? undefined : 'max-sm:[&>tbody>tr]:px-3',
        'max-sm:[&>tbody>tr>*]:block max-sm:[&>tbody>tr>*]:basis-full max-sm:[&>tbody>tr>*]:p-0 max-sm:[&>tbody>tr>*]:text-left',
        // A flex item is as wide as its longest unbreakable run by default (a URL in a
        // licence note), which pushes the cell past the screen: let it shrink and break.
        'max-sm:[&>tbody>tr>*]:min-w-0 max-sm:[&>tbody>tr>*]:wrap-anywhere',
        'max-sm:[&>tbody>tr>th]:order-first',
        'max-sm:[&>tbody>tr>[data-stack=inline]]:basis-auto max-sm:[&>tbody>tr>[data-stack=hide]]:hidden',
        // A labelled inline cell: its label runs in front of it on the shared line.
        'max-sm:[&>tbody>tr>[data-tag]]:basis-auto max-sm:[&>tbody>tr>[data-tag]]:before:mr-1.5 max-sm:[&>tbody>tr>[data-tag]]:before:font-sans max-sm:[&>tbody>tr>[data-tag]]:before:text-xs max-sm:[&>tbody>tr>[data-tag]]:before:text-muted max-sm:[&>tbody>tr>[data-tag]]:before:content-[attr(data-tag)]',
        // A labelled cell with nothing to state (its one child is marked `data-empty`) drops
        // out, on the shared line or its own: a phone prints the figures a row has, not a
        // run of labels with nothing beside them.
        'max-sm:[&>tbody>tr>[data-tag]:has(>[data-empty]:only-child)]:hidden max-sm:[&>tbody>tr>[data-label]:has(>[data-empty]:only-child)]:hidden',
        'max-sm:[&>tbody>tr>[data-label]]:relative max-sm:[&>tbody>tr>[data-label]]:pl-28',
        'max-sm:[&>tbody>tr>[data-label]]:before:absolute max-sm:[&>tbody>tr>[data-label]]:before:left-0 max-sm:[&>tbody>tr>[data-label]]:before:w-24 max-sm:[&>tbody>tr>[data-label]]:before:truncate max-sm:[&>tbody>tr>[data-label]]:before:font-sans max-sm:[&>tbody>tr>[data-label]]:before:text-xs max-sm:[&>tbody>tr>[data-label]]:before:leading-5 max-sm:[&>tbody>tr>[data-label]]:before:text-muted max-sm:[&>tbody>tr>[data-label]]:before:content-[attr(data-label)]',
      ]
    : undefined,
)

// Measured on the client: SSR renders the box without a tab stop or a fade,
// and a table that fits never gets either.
const box = ref<HTMLElement | null>(null)
const scrolls = ref(false)
const fade = reactive({ left: false, right: false, bottom: false })
function measure() {
  const el = box.value
  if (!el) return
  // A `flow` table at `lg` and up is not a scroll box: what overhangs it (a last-column
  // link's tap padding) is not clipped, so it gets no fade and no tab stop.
  const { overflowX, overflowY } = getComputedStyle(el)
  const x = overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1
  const y = overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 1
  scrolls.value = x || y
  fade.left = x && el.scrollLeft > 1
  fade.right = x && el.scrollLeft + el.clientWidth < el.scrollWidth - 1
  fade.bottom = y && el.scrollTop + el.clientHeight < el.scrollHeight - 1
}
// The box and the table inside it: either one resizing can start or stop a scroll.
useResizeObserver(() => [box.value, box.value?.firstElementChild as HTMLElement | null], measure)
useEventListener(box, 'scroll', measure, { passive: true })

const isHeader = (c: TableColumn) => c.key === (props.rowHeader ?? props.columns[0]?.key)

const cellClass = (c: TableColumn) => [
  // A row header takes the highlight unless `rowClass` colors the whole row.
  isHeader(c)
    ? ['text-left font-normal', props.rowClass ? undefined : 'text-highlighted']
    : undefined,
  c.numeric ? 'whitespace-nowrap text-right font-mono' : undefined,
  // Stacked, a figure with a line of words under it wraps instead of running off the edge.
  c.numeric && props.stack ? 'max-sm:whitespace-normal' : undefined,
  c.class,
]

type Cell = {
  key: string
  gap: boolean
  span?: number
  header: boolean
  /** The column's label, for a stacked cell. */
  label?: string
  /** The column's label, for a `labelled` cell on the shared line. */
  tag?: string
  stack?: TableColumn['stack']
}

/**
 * The cells a row renders: one per column, except that a gap row folds its
 * gap columns into one spanning cell. A flat list so the row renders with
 * one v-for, not a fragment (two comment nodes) around every cell.
 */
const cellsOf = (row: T): Cell[] => {
  const gapped = props.gap?.(row) ?? false
  const cells: Cell[] = []
  for (const c of props.columns) {
    if (gapped && c.key === gapKeys.value[0])
      cells.push({ key: c.key, gap: true, span: gapKeys.value.length, header: false })
    else if (!(gapped && gapKeys.value.includes(c.key))) {
      const header = isHeader(c)
      cells.push({
        key: c.key,
        gap: false,
        header,
        label: props.stack && !header && !c.stack ? c.label : undefined,
        tag: props.stack && !header && c.stack === 'labelled' ? c.label : undefined,
        // A row header can share its line too (a ticker beside its company name), never hide.
        stack:
          props.stack && c.stack !== 'labelled' && (!header || c.stack === 'inline')
            ? c.stack
            : undefined,
      })
    }
  }
  return cells
}

const classes = computed(() => new Map(props.columns.map((c) => [c.key, cellClass(c)])))

/** What a column with no slot prints: the value, its stated gap, or nothing. Never a stand-in. */
type Plain =
  | { kind: 'text'; text: string }
  | { kind: 'measured'; of: Measured<unknown> }
  | { kind: 'empty' }

const plain = (row: T, key: string): Plain => {
  const v = (row as Record<string, unknown>)[key]
  if (isMeasured(v)) return { kind: 'measured', of: v }
  return v === null || v === undefined || v === ''
    ? { kind: 'empty' }
    : { kind: 'text', text: String(v) }
}

/** A row's name in a folded gap line: `rowName`, else its row header as text. */
const nameOf = (row: T) => {
  if (props.rowName) return props.rowName(row)
  const key = props.rowHeader ?? props.columns[0]?.key
  const cell = key === undefined ? undefined : plain(row, key)
  return cell?.kind === 'text' ? cell.text : undefined
}

/** Gap rows sharing one gap, folded into a line; each keeps its anchor. */
type Fold = { key: string; rows: T[] }

const folded = (row: T) => !!props.foldGaps && (props.gap?.(row) ?? false)

const folds = computed<Fold[]>(() => {
  if (!props.foldGaps) return []
  const byKey = new Map<string, T[]>()
  for (const row of props.rows) {
    if (!folded(row)) continue
    const key = props.foldGaps(row)
    byKey.set(key, [...(byKey.get(key) ?? []), row])
  }
  return [...byKey].map(([key, rows]) => ({ key, rows }))
})

/**
 * A folded line's cells: one row header spanning every column but the kept
 * ones (the gap, then the names), and the kept columns in place, each listing
 * every folded row's own (often none, so a stacked line gives them no label).
 * Assumes the kept columns sit at the end, as a source column does.
 */
const foldCells = computed(() => {
  const span = props.columns.filter((c) => !c.keep).length
  const cells: { key: string; line: boolean; span?: number }[] = []
  for (const c of props.columns) {
    if (c.keep) cells.push({ key: c.key, line: false })
    else if (!cells.some((x) => x.line)) cells.push({ key: c.key, line: true, span })
  }
  return cells
})

/** The bodies: one, or one per `group` value, each holding its rows in order. */
const bodies = computed(() => {
  const rows = props.foldGaps ? props.rows.filter((r) => !folded(r)) : props.rows
  if (!props.group) return [{ key: '', label: undefined, rows }]
  const byLabel = new Map<string, T[]>()
  for (const row of rows) {
    const label = props.group(row)
    byLabel.set(label, [...(byLabel.get(label) ?? []), row])
  }
  return [...byLabel].map(([label, rows]) => ({ key: label, label, rows }))
})

/**
 * The band row: one cell per run of adjacent columns that share a band, and
 * one empty cell per run outside any. Each run is also a `<colgroup>`, which
 * is what a `scope="colgroup"` heading applies to.
 */
const bandCells = computed(() => {
  if (!props.bands?.length) return []
  const bandOf = new Map(props.bands.flatMap((b) => b.keys.map((k) => [k, b.label] as const)))
  const cells: { key: string; label: string | undefined; span: number }[] = []
  for (const c of props.columns) {
    const label = bandOf.get(c.key)
    const last = cells.at(-1)
    if (last && last.label === label) last.span++
    else cells.push({ key: c.key, label, span: 1 })
  }
  return cells
})

/** Where each row sits in `rows`, for the cell slots' `index`. */
const indexOf = computed(() => new Map(props.rows.map((r, i) => [r, i])))
</script>

<template>
  <div
    ref="box"
    class="relative rounded-sm focus-visible:outline-2 focus-visible:outline-primary focus-visible:mask-none"
    :class="[
      flow ? 'max-lg:overflow-x-auto' : 'max-h-[70svh] overflow-auto',
      stack && !flow ? 'max-sm:max-h-none' : undefined,
      fade.left ? 'mask-l-from-[calc(100%-2rem)]' : undefined,
      fade.right ? 'mask-r-from-[calc(100%-2rem)]' : undefined,
      fade.bottom ? 'mask-b-from-[calc(100%-2rem)]' : undefined,
    ]"
    :tabindex="scrolls ? 0 : undefined"
    :role="scrolls ? 'region' : undefined"
    :aria-label="scrolls ? caption : undefined"
  >
    <!-- Inline links get a 24px-plus tap area from padding (the -mx-1 cancels the
           side padding's layout), which an inline box spends outside the line, so
           rows keep their density. Flex links carry their own min-h-6. -->
    <table
      class="w-full [&_:is(td,th)_a:not(.min-h-6)]:-mx-1 [&_:is(td,th)_a:not(.min-h-6)]:px-1 [&_:is(td,th)_a:not(.min-h-6)]:py-1.5"
      :class="[nested ? 'text-xs' : 'text-sm', pad, stacked]"
    >
      <caption class="sr-only">
        {{ caption }}
      </caption>
      <colgroup v-for="b in bandCells" :key="b.key" :span="b.span" />
      <!-- The rule under the header is a shadow, not a border: a collapsed
           border stays behind when the header sticks. -->
      <thead
        class="z-10 bg-default shadow-[inset_0_-1px_0_var(--ui-border)]"
        :class="flow ? 'lg:sticky lg:top-(--header-offset)' : 'sticky top-0'"
      >
        <!-- Each band's rule is drawn inside its cell's padding, so two
             adjacent bands read as two rules, not one. -->
        <tr v-if="bandCells.length">
          <template v-for="b in bandCells" :key="b.key">
            <th
              v-if="b.label"
              scope="colgroup"
              :colspan="b.span"
              class="text-left text-xs font-medium text-highlighted"
            >
              <span class="block border-b border-default pb-1">{{ b.label }}</span>
            </th>
            <td v-else :colspan="b.span" />
          </template>
        </tr>
        <tr class="text-left">
          <th
            v-for="c in columns"
            :key="c.key"
            scope="col"
            class="whitespace-nowrap text-xs font-medium text-muted"
            :class="c.numeric ? 'text-right' : undefined"
          >
            {{ c.label }}
            <!-- `ml-auto`: a capped block sits at the left of a wide numeric
                 column, away from the label above it. -->
            <span
              v-if="c.hint"
              class="block max-w-48 whitespace-normal font-normal"
              :class="c.numeric ? 'ml-auto' : undefined"
              >{{ c.hint }}</span
            >
          </th>
        </tr>
      </thead>
      <!-- Row rules and alignment, like the padding, are set once here. -->
      <tbody
        v-for="body in bodies"
        :key="body.key"
        class="*:border-b *:border-default *:last:border-0"
        :class="align === 'top' ? '*:align-top' : '*:align-baseline'"
      >
        <tr v-if="body.label !== undefined">
          <th
            scope="rowgroup"
            :colspan="columns.length"
            class="text-left text-xs font-normal text-muted"
          >
            {{ body.label }}
          </th>
        </tr>
        <tr v-for="row in body.rows" :id="rowId?.(row)" :key="rowKey(row)" :class="rowClass?.(row)">
          <component
            :is="cell.header ? 'th' : 'td'"
            v-for="cell in cellsOf(row)"
            :key="cell.key"
            :colspan="cell.span"
            :scope="cell.header ? 'row' : undefined"
            :data-label="cell.label"
            :data-tag="cell.tag"
            :data-stack="cell.stack"
            :class="cell.gap ? 'text-xs text-muted' : classes.get(cell.key)"
          >
            <slot v-if="cell.gap" name="gap" :row="row" />
            <slot v-else :name="`cell-${cell.key}`" :row="row" :index="indexOf.get(row)!">
              <template v-for="p in [plain(row, cell.key)]" :key="p.kind">
                <template v-if="p.kind === 'text'">{{ p.text }}</template>
                <TerminalMeasured v-else-if="p.kind === 'measured'" :of="p.of" />
                <span v-else data-empty></span>
              </template>
            </slot>
          </component>
        </tr>
      </tbody>
      <!-- The folded gaps: one line per gap, naming every row that states it.
           Each name keeps its row's anchor. -->
      <tbody
        v-if="folds.length"
        class="*:border-b *:border-default *:last:border-0"
        :class="align === 'top' ? '*:align-top' : '*:align-baseline'"
      >
        <tr v-for="f in folds" :key="f.key">
          <component
            :is="cell.line ? 'th' : 'td'"
            v-for="cell in foldCells"
            :key="cell.key"
            :colspan="cell.span"
            :scope="cell.line ? 'row' : undefined"
            :data-stack="stack && !cell.line ? 'inline' : undefined"
            :class="cell.line ? 'text-left text-xs font-normal text-muted' : classes.get(cell.key)"
          >
            <template v-if="cell.line">
              <slot name="gap" :row="f.rows[0]!" :rows="f.rows" />:
              <template v-for="(row, i) in f.rows" :key="rowKey(row)"
                ><template v-if="i > 0">, </template
                ><span :id="rowId?.(row)" class="whitespace-nowrap text-default"
                  ><slot name="fold-name" :row="row">{{ nameOf(row) }}</slot></span
                ></template
              >
            </template>
            <span v-else class="flex flex-wrap gap-x-3">
              <template v-for="row in f.rows" :key="rowKey(row)">
                <slot :name="`cell-${cell.key}`" :row="row" :index="indexOf.get(row)!" />
              </template>
            </span>
          </component>
        </tr>
      </tbody>
    </table>
  </div>
</template>
