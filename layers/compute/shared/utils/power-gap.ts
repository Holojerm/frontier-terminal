// Why a lab has no data-center power figure, decided once for every page that prints one
// (the lab page, the tear sheet, compare). Epoch AI's data names a site's users with a
// confidence tag; we count #confident and #likely, never #speculative.

import type { LabId } from '../../../core/shared/types/common'
import { NOT_LOADED, absent, type Gap } from '../../../core/shared/utils/empty-states'
import type { DataCentersData } from './compute-views'

/** Null when the lab has a row: a lab whose sites are all still offline has a real 0 MW. */
export function powerGap(
  data: Pick<DataCentersData, 'labs' | 'speculative_only'> | null | undefined,
  lab: LabId,
  display: string,
): Gap | null {
  if (!data) return absent('notReadable', NOT_LOADED)
  if (data.labs.some((l) => l.lab === lab)) return null
  return absent(
    'notDisclosed',
    data.speculative_only.includes(lab)
      ? 'Epoch names this lab as a user only at #speculative, which we don’t count.'
      : `Epoch AI’s data names no data center with ${display} as a user.`,
    `Why ${display} has no power figure`,
  )
}
