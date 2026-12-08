// What the lab page's sections share: which headline figures the lab has no source for. Those
// hide on the page and are named once in the section's "Not covered for …" line; the sheet
// prints them with their reason, because paper has no line to fold them into.

import type { InjectionKey } from 'vue'
import { EMPTY } from '#layers/core/shared/utils/empty-states'

export const isNotCovered = (f: Pick<SheetFigure, 'gap'>) => f.gap?.title === EMPTY.notCovered

/** The section's "Not covered" items: each figure the lab has no source for, by the name given. */
export function notCoveredOf(pairs: readonly [SheetFigure, string][]): NotCoveredItem[] {
  return pairs
    .filter(([f]) => isNotCovered(f))
    .map(([f, label]) => ({ label, reason: f.gap!.reason }))
}

/** Whether footnote numbers print here: true on the sheet, false in a lab page panel. */
export const SHEET_REFS: InjectionKey<boolean> = Symbol('sheet-refs')
