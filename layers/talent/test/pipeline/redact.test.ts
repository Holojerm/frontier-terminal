import { describe, expect, it } from 'vitest'

import { redactPayload as redactWith } from '#layers/core/server/pipeline/lanes'
import { PAYLOAD_REDACTIONS } from '#server/registries/lanes'

const redactPayload = (url: string, text: string) => redactWith(PAYLOAD_REDACTIONS, url, text)

const GH = 'https://boards-api.greenhouse.io/v1/boards/xai/jobs'

const job = {
  id: 1,
  title: 'Data Center Technician',
  metadata: [{ name: 'Team Lead', value: { name: 'A Person', email: 'a.person@x.ai' } }],
}

describe('redactPayload', () => {
  it('drops a Greenhouse job’s metadata with no kept field, from jobs and departments payloads', () => {
    const jobs = JSON.parse(redactPayload(GH, JSON.stringify({ jobs: [job], meta: { total: 1 } })))
    expect(jobs).toEqual({ jobs: [{ id: 1, title: 'Data Center Technician' }], meta: { total: 1 } })
    const deps = redactPayload(
      'https://boards-api.greenhouse.io/v1/boards/xai/departments',
      JSON.stringify({ departments: [{ id: 9, name: 'Data Center', jobs: [job] }] }),
    )
    expect(deps).not.toContain('@x.ai')
    expect(JSON.parse(deps).departments[0].jobs[0].title).toBe('Data Center Technician')
  })

  it('keeps a role’s Program label and drops every other field beside it', () => {
    const tagged = {
      id: 2,
      title: 'Human Data Manager',
      metadata: [
        { id: 1, name: 'Discipline', value: 'Corporate - Legal', value_type: 'single_select' },
        { id: 2, name: 'Team Lead', value: { name: 'A Person', email: 'a.person@x.ai' } },
        { id: 3, name: 'Program', value: ['SpaceXSI'], value_type: 'multi_select' },
      ],
    }
    const url = 'https://boards-api.greenhouse.io/v1/boards/spacex/jobs'
    const out = redactPayload(url, JSON.stringify({ jobs: [tagged] }))
    expect(out).not.toContain('@x.ai')
    expect(JSON.parse(out).jobs[0].metadata).toEqual([
      { id: 3, name: 'Program', value: ['SpaceXSI'], value_type: 'multi_select' },
    ])
  })

  it('leaves other sources, and JSON it cannot parse, byte for byte', () => {
    const text = JSON.stringify({ jobs: [job] })
    expect(redactPayload('https://api.ashbyhq.com/posting-api/job-board/openai', text)).toBe(text)
    expect(redactPayload(GH, '{not json')).toBe('{not json')
  })
})
