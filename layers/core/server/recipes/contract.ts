// A recipe: one public URL and a plain function that reads numbers out of what
// it returns, for data the lab pipeline does not carry. Extractors are written
// with AI at dev time and tested against a committed fixture. An extractor is
// deterministic (no clock, no network) and throws on a shape it does not know,
// so an unreadable source fails the run instead of storing an empty result.

import type { CompanyId } from '../../shared/utils/companies'

export interface Observation {
  /** What the number is of: a revenue tag, a department, a package, an entry. */
  key: string
  /** What it is for: YYYY-MM-DD (a quarter end, a day, an entry's date). */
  date: string
  value: number | null
  /** Everything else worth keeping, and all a judged rationale may cite. */
  payload: Record<string, unknown>
}

export interface Recipe {
  id: string
  company: CompanyId
  /** One line for the thesis page and the export. */
  description: string
  /** The URL for this run; `newest` is the newest stored date, null on the first run. */
  url(ctx: { now: Date; newest: string | null }): string
  /** Stored raw-payload extension: json, xml, md, html. */
  ext: string
  /**
   * Which tick runs it (layers/core/server/pipeline/scopes.ts › recipesForScope):
   * unset, the hourly survey; 'fast', the fifteen-minute tick, for a small feed
   * that changes within the hour; 'six-hourly', the survey's 00/06/12/18 UTC
   * ticks only, for a series with one row a day or longer.
   */
  cadence?: 'fast' | 'six-hourly'
  /** `date` is the run's UTC date (YYYY-MM-DD), for sources that report a current state, not a dated series. */
  extract(body: string, ctx: { date: string }): Observation[]
  /** The source's terms, where it states a license the data carries. */
  license?: string
  /**
   * What a change is judged on, for a body that differs on every fetch
   * (a per-request trace id). The raw bytes are still stored whole, but
   * only when this changes. Throws like `extract` on a shape it cannot read.
   */
  fingerprint?(body: string): string
  /**
   * Raise it when `extract` starts reading something new from the same
   * bytes. A run skips a body whose hash matches the last one stored, so
   * without this a new field would wait for the source to change before it
   * was first read. The revision is part of that hash.
   */
  revision?: number
  /**
   * For a source found through another: `url` is fetched first and this
   * names the document to read from its body (an EDGAR submissions feed →
   * the newest filing). Everything else (hash, raw bytes, extract, the
   * stored source URL) is about the followed document. `newest` is the
   * newest stored date, as `url` gets it, for a source that reads one
   * document per run and moves on from the last one stored.
   */
  follow?(body: string, ctx: { newest: string | null }): string
  /**
   * Earlier runs a source can still answer for (a search by date counts any
   * past day), fetched after every recipe's own run, each with the run date
   * `extract` gets. `oldest` is the oldest stored date, null when none;
   * `stored` is every stored date, for a walk that also fills the days a
   * failed run left out; `now` is this run's clock. Their rows carry
   * `retrospective: true`, being counted now from what still exists upstream,
   * unless the entry says the source keeps the figure as it was on the day
   * (`retrospective: false`). The walk stops at the first failure, and the
   * next run asks for that day again.
   */
  backfill?(ctx: {
    oldest: string | null
    stored: ReadonlySet<string>
    now: Date
  }): { url: string; date: string; retrospective?: boolean }[]
}
