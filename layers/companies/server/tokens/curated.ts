// The hand-read token claims (curated/token-claims.json): figures labs and inference clouds
// state on their own pages, each read on the live page on `read_at`. Their own words only:
// no social posts, interviews or press coverage (docs/source-audit.md › token-claims).

import { z } from 'zod'

import { QUOTE_MAX_WORDS } from '../calls/extract'
import { TOKEN_PERIODS, TOKEN_QUALIFIERS } from './extract'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const claim = z
  .object({
    company: z.string().min(1),
    lab: z.enum(LABS as [LabId, ...LabId[]]).nullable(),
    url: z.string().url(),
    published: day,
    read_at: z.string().datetime(),
    quote: z
      .string()
      .min(1)
      .refine((q) => q.split(/\s+/).length <= QUOTE_MAX_WORDS, `at most ${QUOTE_MAX_WORDS} words`),
    tokens: z.number().positive(),
    per: z.enum(TOKEN_PERIODS),
    qualifier: z.enum(TOKEN_QUALIFIERS),
    scope: z.string().min(1),
  })
  .strict()

export type CuratedClaim = z.infer<typeof claim>

const file = z.object({ _comment: z.string(), claims: z.array(claim) }).strict()

/** The file's claims, or a thrown error naming the first bad entry. */
export function curatedClaims(json: unknown): CuratedClaim[] {
  return file.parse(json).claims
}
