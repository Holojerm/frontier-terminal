// Why a figure on /exposure or in a registration statement is absent, decided once per
// measure (DESIGN.md › Empty states and gaps). Each returns null exactly when the figure
// exists. SEC revenue has its own resolver (terminal-filings.ts › revenueGap).

import { absent, type Gap, type Measured } from '../../../core/shared/utils/empty-states'
import type { ExposureFigure } from './exposure-summary'
import type { StatementLineView, StatementPeriodView } from './terminal-prospectus'
import { statementValue } from './terminal-prospectus'

export type ExposureHeadline = 'capex' | 'backlog'

const TAGS: Readonly<Record<ExposureHeadline, string>> = {
  capex: 'capital spending',
  backlog: 'backlog (remaining performance obligations)',
}

/** A filer's newest capex or backlog, where its filings tag none. */
export function exposureFigureGap(
  figure: ExposureFigure | null,
  what: ExposureHeadline,
  filer: string,
): Gap | null {
  if (figure) return null
  return absent(
    'noneFiled',
    `The filer’s 10-Q and 10-K tag no ${TAGS[what]}.`,
    `Why ${filer} has no ${what}`,
  )
}

/** The figure against the same date a year before: it needs a filed figure at both. */
export function exposureChangeGap(
  figure: ExposureFigure | null,
  what: ExposureHeadline,
  filer: string,
): Gap | null {
  if (!figure) return exposureFigureGap(figure, what, filer)
  if (figure.prior && figure.prior.value !== 0) return null
  return absent(
    'noneFiled',
    'Its filings tag no figure for the same date a year before.',
    `Why ${filer} has no change in ${what}`,
  )
}

/**
 * The filers added up. `count` is how many have the figure, `compared` whether a change
 * could be taken: it is only when every one of them has the date a year before.
 */
export function exposureTotalGap(
  total: { change: number | null } | null,
  what: ExposureHeadline,
  figure: 'value' | 'change',
): Gap | null {
  if (!total) {
    return absent('noneFiled', `No filer’s 10-Q or 10-K tags ${TAGS[what]}.`)
  }
  if (figure === 'value' || total.change !== null) return null
  return absent(
    'noneFiled',
    'Not every filer has a figure for the same date a year before, so the two totals don’t compare.',
  )
}

/**
 * One cell of the statement of operations. A null the period's filing prints as a dash is
 * the statement's own dash and stays one; a line that filing does not print is a gap.
 */
export function statementCell(
  line: StatementLineView,
  i: number,
  period: Pick<StatementPeriodView, 'form' | 'filed'> | undefined,
): Measured<string> {
  const val = line.values[i] ?? null
  if (val !== null) return { value: statementValue(val, line.unit), gap: null }
  // The KV cache is keyed by poll tick, so for one tick after the deploy that adds `printed`
  // a payload can arrive without it. It then reads as before the field existed: a dash.
  const printed: boolean[] | undefined = line.printed
  if (!printed || printed[i]) return { value: STATEMENT_DASH, gap: null }
  return {
    value: null,
    gap: absent(
      'notDisclosed',
      period
        ? `The ${period.form} that reports this period does not print this line.`
        : 'The filing that reports this period does not print this line.',
    ),
  }
}

/** The dash a statement prints on a line with nothing in the period, reproduced as filed. */
// gap-check-ignore: the filer's own dash, printed in the statement; not a missing value.
export const STATEMENT_DASH = '—'

/**
 * A cell from its resolver: the gap when there is one, else the value. Each layer keeps its
 * own copy until core's empty-states.ts holds one for all of them.
 */
export const companiesMeasured = <T>(gap: Gap | null, value: () => T): Measured<T> =>
  gap ? { value: null, gap } : { value: value(), gap: null }
