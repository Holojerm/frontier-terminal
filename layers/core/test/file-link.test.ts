import { describe, expect, it } from 'vitest'

import { fileFormat, fileLinkText } from '../shared/utils/file-link'
import { machineKind } from '~~/test/lib/page-rules'

// DESIGN.md › Link targets: a link to one of our own files or raw routes says what it
// opens. TerminalFileLink prints the label and `data-format`; these pin its labels.
// design:check fails on a template that links such a route any other way.

describe('fileFormat', () => {
  it('names what each kind of own route opens', () => {
    expect(fileFormat('/export/prices_latest.csv')).toBe('CSV')
    expect(fileFormat('/export/prices_latest.csv?history=full')).toBe('CSV')
    expect(fileFormat('/export/sample/prices_latest.csv')).toBe('CSV')
    expect(fileFormat('/export/dictionary.json')).toBe('JSON')
    expect(fileFormat('/export/bulk/manifest.json')).toBe('JSON')
    expect(fileFormat('/export/bulk/recent/prices_latest.parquet')).toBe('Parquet')
    expect(fileFormat('/api/prices?as_of=2026-10-01T00:00:00Z')).toBe('JSON')
    expect(fileFormat('/api/identifiers')).toBe('JSON')
    expect(fileFormat('/alerts.xml?tier=critical')).toBe('Atom')
  })

  it('leaves a page alone', () => {
    expect(fileFormat('/data#bulk')).toBeNull()
    expect(fileFormat('/prices/claude-opus')).toBeNull()
  })

  it('has a label for every own target the sweep calls machine-readable', () => {
    const origin = 'https://frontierterm.com'
    for (const path of ['/export/a.csv', '/export/a.json', '/api/a', '/alerts.xml']) {
      expect(machineKind(origin + path, [origin]), path).not.toBeNull()
      expect(fileFormat(path), path).not.toBeNull()
    }
  })
})

describe('fileLinkText', () => {
  it('adds the format to text that does not name it', () => {
    expect(fileLinkText('Sample', 'CSV')).toBe('Sample (CSV)')
    expect(fileLinkText('/api/probes', 'JSON')).toBe('/api/probes (JSON)')
    expect(fileLinkText('?tier=critical', 'Atom')).toBe('?tier=critical (Atom)')
  })

  it('leaves text that names it', () => {
    expect(fileLinkText('CSV', 'CSV')).toBe('CSV')
    expect(fileLinkText('Atom feed', 'Atom')).toBe('Atom feed')
    expect(fileLinkText('/export/dictionary.json', 'JSON')).toBe('/export/dictionary.json')
    expect(fileLinkText('Download the quarters (CSV)', 'CSV')).toBe('Download the quarters (CSV)')
  })
})
