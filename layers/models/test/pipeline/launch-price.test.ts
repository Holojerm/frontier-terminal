import { describe, expect, it } from 'vitest'

import { addedModels, modelFloorAlert } from '../../server/pipeline/model-floor'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'

// A launch alert's price is the model's list price. Google's parser names its
// list tier 'standard', and once quoted the batch price because it was the first
// row parsed. The records are a production alert's cited change rows.

interface Recorded {
  alert: { headline: string }
  changes: unknown[]
}
const RECORDED = JSON.parse(fixtureText('fixtures/alerts/google-launch-alerts.json')) as Recorded[]

const rebuilt = (r: Recorded) => {
  const groups = addedModels(r.changes.map((c) => ChangeRow.parse(c)))
  expect(groups).toHaveLength(1)
  return modelFloorAlert(groups[0]!)
}

const CARBON = RECORDED.find((r) => r.alert.headline.includes('gemini-4-carbon'))!

describe('the price on a launch alert', () => {
  it('is the standard tier in effect, whichever row the parser emitted first', () => {
    // The first cited row is batch at $1.00 / $5.00; the list price is $2.00 / $10.00.
    expect(ChangeRow.parse(CARBON.changes[0]).entity_key).toBe('model:google:gemini-4-carbon:batch')
    const alert = rebuilt(CARBON)
    expect(alert.headline).toBe(
      'Google lists a new model, gemini-4-carbon — $2.00 in / $10.00 out per MTok',
    )
    expect(alert.explanation).toContain(
      'Its standard price moves to $4.00 in / $20.00 out per MTok on 2026-12-01.',
    )
    expect(alert.explanation).toContain('listed as batch, contributor, flex, priority, standard.')
  })

  it('is left out when no standard row is listed, rather than quoting another tier', () => {
    const batchOnly = CARBON.changes.filter(
      (c) => !ChangeRow.parse(c).entity_key.includes(':standard'),
    )
    const [group] = addedModels(batchOnly.map((c) => ChangeRow.parse(c)))
    expect(modelFloorAlert(group!).headline).toBe('Google lists a new model, gemini-4-carbon')
  })
})
