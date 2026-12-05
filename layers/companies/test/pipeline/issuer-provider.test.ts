import { describe, expect, it } from 'vitest'

import {
  issuerProviderFor,
  parseRevenueFilersBlock,
} from '../../server/pipeline/parsers/sec/revenue-filers'
import { parseCikWhitelistBlock } from '../../server/pipeline/parsers/sec/whitelist'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'

const ANTHROPIC_CIK = '0002130357'
const SPCX_CIK = '0001181412'

describe('issuerProviderFor', () => {
  const sourcesYaml = fixtureText('sources.yaml')
  const whitelist = new Map(parseCikWhitelistBlock(sourcesYaml))
  const filers = new Map(parseRevenueFilersBlock(sourcesYaml))
  // What refresh.ts does for a lab resolved from its own S-1.
  whitelist.set('ANTHROPIC', ANTHROPIC_CIK)
  filers.set('anthropic', { ticker: 'ANTHROPIC', relation: 'issuer' })

  it('gives a lab its own filings and leaves a parent’s and a supplier’s as other', () => {
    expect(issuerProviderFor(ANTHROPIC_CIK, filers, whitelist)).toBe('anthropic')
    expect(issuerProviderFor(SPCX_CIK, filers, whitelist)).toBe('other') // xAI's parent
    expect(issuerProviderFor('0001652044', filers, whitelist)).toBe('other') // Alphabet
    expect(issuerProviderFor('0001045810', filers, whitelist)).toBe('other') // NVIDIA
    expect(issuerProviderFor(null, filers, whitelist)).toBe('other')
  })
})
