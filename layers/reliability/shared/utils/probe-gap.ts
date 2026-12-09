// Why a lab has no probe reading, for the probe table on /reliability. The lab page, the
// tear sheet and compare print the same figure (layers/terminal/app/utils/tear-sheet-panels.ts
// › probesFigure) and state these labels and reasons for the same lab.

import { NOT_LOADED, absent, type Gap } from '../../../core/shared/utils/empty-states'
import type { ProbeLabView, ProbesData } from '../types/probes'

/**
 * Not covered for a lab with no endpoint to probe, Not readable while its first probe or
 * its first complete UTC day is still to come. Null once the trailing window has a reading.
 */
export function probeGap(
  lab:
    | Pick<ProbeLabView, 'display' | 'status' | 'gap' | 'days' | 'window' | 'other_series'>
    | null
    | undefined,
  placement: Pick<ProbesData['placement'], 'label'>,
): Gap | null {
  if (!lab) return absent('notReadable', NOT_LOADED)
  const name = `Why ${lab.display} has no probe reading`
  if (lab.status === 'not_probed') return absent('notCovered', lab.gap, name)
  if (lab.status === 'waiting') return absent('notReadable', lab.gap, name)
  if (!lab.days.some((d) => d.complete))
    return absent(
      'notReadable',
      lab.other_series.length
        ? `Probes now leave from one place, in ${placement.label}. A reading needs one complete UTC day from there. Earlier probes are kept apart.`
        : 'A reading needs one complete UTC day of probes. The first probes are in.',
      name,
    )
  return lab.window === null || lab.window.strained_share === null
    ? absent('notReadable', 'No probe in the window was counted.', name)
    : null
}
