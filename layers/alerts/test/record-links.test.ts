import { describe, expect, it } from 'vitest'

import {
  changeRecordLink,
  edgarFilingIndex,
  entityPage,
  fieldLink,
  filerCik,
  filingLink,
  severityPath,
} from '../shared/utils/record-links'

const SUBMISSIONS = 'https://data.sec.gov/submissions/CIK0001181412.json'
const INDEX =
  'https://www.sec.gov/Archives/edgar/data/1181412/000162828026077534/0001628280-26-077534-index.htm'

const change = (over: Partial<ChangeView>): ChangeView => ({
  id: 'c',
  entity_key: 'k',
  entity_type: 'job',
  provider: 'openai',
  change_type: 'added',
  detected_at: '2026-12-07T12:30:43Z',
  summary: '',
  diff: [],
  source_url: 'https://example.com',
  fetched_at: '2026-12-07T12:30:43Z',
  ...over,
})

describe('edgarFilingIndex', () => {
  it('builds the index page from the accession number and the CIK, unpadded', () => {
    expect(edgarFilingIndex('0001628280-26-077534', '0001181412')).toBe(INDEX)
  })

  it('refuses a malformed accession or CIK rather than build a dead link', () => {
    expect(edgarFilingIndex('000162828026077534', '1181412')).toBeNull()
    expect(edgarFilingIndex('0001628280-26-077534', 'CIK1181412')).toBeNull()
    expect(edgarFilingIndex('0001628280-26-077534', '0000000000')).toBeNull()
  })
})

describe('filerCik / filingLink', () => {
  it('reads the CIK off the EDGAR company JSON the row came from', () => {
    expect(filerCik(SUBMISSIONS)).toBe('0001181412')
    expect(filerCik('https://www.sec.gov/Archives/edgar/data/1181412/')).toBeNull()
  })

  it('links a filing to its EDGAR index', () => {
    expect(filingLink('0001628280-26-077534', { source_url: SUBMISSIONS })).toEqual({
      label: 'The filing',
      to: INDEX,
      external: true,
    })
  })

  it('falls back to the filer’s EDGAR filing list when only that page is known', () => {
    const source_url = 'https://data.sec.gov/api/xbrl/companyfacts/CIK0001181412.json'
    expect(filingLink('0001628280-26-077534', { source_url })).toEqual({
      label: 'The filer’s filings',
      to: 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0001181412',
      external: true,
    })
  })

  it('links nothing when neither the filing nor its filer can be named', () => {
    expect(filingLink('0001628280-26-077534', { source_url: 'https://example.com' })).toBeNull()
    expect(filingLink('not-an-accession', { source_url: SUBMISSIONS })).toBeNull()
  })
})

describe('changeRecordLink', () => {
  it('sends a filing to EDGAR and a SKU to its price page', () => {
    expect(
      changeRecordLink(
        change({
          entity_type: 'filing',
          entity_key: 'filing:0001628280-26-077534',
          source_url: SUBMISSIONS,
        }),
      )?.to,
    ).toBe(INDEX)
    expect(
      changeRecordLink(
        change({ entity_type: 'model', entity_key: 'model:google:gemini-transcribe-1:standard' }),
      )?.to,
    ).toBe('/prices/model:google:gemini-transcribe-1:standard')
  })

  it('sends an incident to its lab’s incidents and a job to its lab’s department card', () => {
    expect(changeRecordLink(change({ entity_type: 'incident', provider: 'xai' }))?.to).toBe(
      '/incidents?lab=xai#incidents',
    )
    expect(changeRecordLink(change({ entity_type: 'job', provider: 'anthropic' }))?.to).toBe(
      '/hiring?tab=departments#anthropic',
    )
  })

  it('leaves a row with no page of its own to the dataset link', () => {
    expect(changeRecordLink(change({ entity_type: 'gpu_price', provider: 'all' }))).toBeNull()
    expect(changeRecordLink(change({ entity_type: 'incident', provider: 'other' }))).toBeNull()
  })
})

describe('entityPage', () => {
  it('uses the axis page, and the page that reads a type where that differs', () => {
    const to = (t: ChangeView['entity_type']) => entityPage(t).to
    expect(entityPage('job')).toEqual({ label: 'Hiring', to: '/hiring' })
    expect(to('filing')).toBe('/revenue')
    expect(entityPage('data_center')).toEqual({ label: 'Power', to: '/power' })
    expect(to('capability')).toBe('/releases')
    expect(to('pay_band')).toBe('/hiring?tab=pay')
    expect(to('supplier_passage')).toBe('/dependencies')
  })
})

describe('severityPath', () => {
  it('maps each severity to the /alerts filter that lists it', () => {
    expect(severityPath('critical')).toBe('/alerts?tier=critical')
    expect(severityPath('notable')).toBe('/alerts?tier=notable')
    expect(severityPath('info')).toBe('/alerts#minor-changes')
  })
})

describe('fieldLink', () => {
  const job = change({ entity_type: 'job', provider: 'anthropic' })

  it('links a job’s department to its lab’s department card', () => {
    expect(fieldLink(job, 'department', 'Communications')?.to).toBe(
      '/hiring?tab=departments#anthropic',
    )
  })

  it('links a lab id to its lab page and an accession number to its filing', () => {
    expect(fieldLink(job, 'provider', 'anthropic')?.to).toBe('/labs/anthropic')
    const filing = change({ entity_type: 'filing', provider: 'other', source_url: SUBMISSIONS })
    expect(fieldLink(filing, 'accession_no', '0001628280-26-077534')?.to).toBe(INDEX)
  })

  it('leaves empty and unlinkable values as text', () => {
    expect(fieldLink(job, 'department', null)).toBeNull()
    expect(fieldLink(job, 'title', 'Enterprise Communications Specialist')).toBeNull()
    expect(fieldLink(job, 'provider', 'other')).toBeNull()
    expect(fieldLink(change({ provider: 'other' }), 'department', 'Data Center')).toBeNull()
  })
})
