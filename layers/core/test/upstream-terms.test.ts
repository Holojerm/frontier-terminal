import { describe, expect, it } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { dataDictionary } from '#server/registries/dictionary'
import { UPSTREAM_TERMS, coversSource } from '../shared/utils/upstream-terms'

// /license lists the datasets that keep their publisher's terms; this keeps that list
// in step with sources.yaml.
const sources = dataDictionary(fixtureText('sources.yaml')).sources

describe('UPSTREAM_TERMS', () => {
  it('names only sources sources.yaml still rates', () => {
    for (const entry of UPSTREAM_TERMS) {
      for (const id of entry.ids) {
        expect(
          sources.some((s) => coversSource({ ids: [id] }, s.id)),
          `${entry.name}: ${id}`,
        ).toBe(true)
      }
    }
  })

  it('lists every source that states a license of its own', () => {
    const stated = sources.filter((s) => s.license !== null).map((s) => s.id)
    expect(stated.length).toBeGreaterThan(0)
    for (const id of stated) {
      expect(
        UPSTREAM_TERMS.some((e) => coversSource(e, id)),
        id,
      ).toBe(true)
    }
  })

  it('lists the upstream datasets the site reads, MLPerf included', () => {
    for (const id of [
      'epoch-eci',
      'pypi-openai',
      'npm-openai',
      'gdelt-gkg',
      'mlperf-inference-datacenter',
    ]) {
      const rated = sources.find((s) => s.id === id)
      expect(rated?.rights, id).toBe('upstream')
      expect(
        UPSTREAM_TERMS.some((e) => coversSource(e, id)),
        id,
      ).toBe(true)
    }
  })
})
