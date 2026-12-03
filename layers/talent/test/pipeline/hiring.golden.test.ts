import { describe, expect, test } from 'vitest'

import { parseAnthropicGreenhouse } from '../../server/pipeline/parsers/hiring/anthropic-greenhouse'
import { parseGoogleCareers } from '../../server/pipeline/parsers/hiring/google-careers'
import { parseMistralAshby } from '../../server/pipeline/parsers/hiring/mistral-ashby'
import {
  JoinRaceError,
  MAX_UNJOINED_JOBS,
  type GreenhouseJob,
} from '../../server/pipeline/parsers/hiring/common'
import {
  MAX_UNTITLED_JOBS,
  parseOpenaiAshby,
} from '../../server/pipeline/parsers/hiring/openai-ashby'
import {
  parseXaiSpacexGreenhouse,
  programsOf,
  XAI_PROGRAM,
} from '../../server/pipeline/parsers/hiring/xai-spacex-greenhouse'
import { GREENHOUSE_REDACTION } from '../../server/pipeline/redact'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'

// Hiring lane golden tests. Expected values below are read straight from the
// committed fixtures + fixtures/manifest.json (provenance), never from live
// sources.

const ashbyText = fixtureText('fixtures/hiring/openai-ashby.json')
const anthropicText = fixtureText('fixtures/hiring/anthropic-greenhouse.json')
const anthropicDepartments = fixtureText('fixtures/hiring/anthropic-greenhouse-departments.json')
const xaiText = fixtureText('fixtures/hiring/xai-spacex-greenhouse.json')
const xaiDepartments = fixtureText('fixtures/hiring/xai-spacex-greenhouse-departments.json')

describe('hiring lane', () => {
  test('ashby: parses fixtures/hiring/openai-ashby.json — 65 rows, department+team populated on every row', () => {
    const out = parseOpenaiAshby(ashbyText)
    expect(AshbyJobsOutput.safeParse(out).success).toBe(true)

    expect(out.rows.length).toBe(65)
    for (const row of out.rows) {
      expect(row.provider).toBe('openai')
      // Ashby's structure carries department AND team inline on every job.
      expect(row.department).not.toBeNull()
      expect(row.team).not.toBeNull()
      // Provenance from fixtures/manifest.json entry for openai-ashby.
      expect(row.source_url).toBe('https://api.ashbyhq.com/posting-api/job-board/openai')
      expect(row.fetched_at).toBe('2026-08-25T11:10:42Z')
    }
    // The trim kept 2 jobs per department across all 33 departments.
    expect(new Set(out.rows.map((r) => r.department)).size).toBe(33)

    const row = out.rows.find((r) => r.job_id === '7322d344-9325-4a92-8445-0a2c4e9272f8')
    expect(row).toBeDefined()
    expect(row?.title).toBe('Research Engineer, Retrieval & Search, Applied Engineering')
    expect(row?.department).toBe('Applied AI')
    expect(row?.team).toBe('Applied AI Engineering')
    expect(row?.location).toBe('San Francisco')
    expect(row?.employment_type).toBe('FullTime')
    expect(row?.published_at).toBe('2024-03-20T21:33:20.763+00:00')
    // Not carried by the Ashby payload — null, never invented.
    expect(row?.updated_at).toBeNull()
    expect(row?.company_name).toBeNull()

    // Rows sorted by job_id — stable output order for the determinism gate.
    expect(out.rows[0]?.job_id).toBe('00207abc-49b7-465c-a219-f7c1140f8047')
  })

  // #411: the live board served a posting whose title failed the row contract
  // (`rows.79.title: Invalid input`), and the whole OpenAI board failed that poll.
  const ashbyWith = (edit: (jobs: Array<Record<string, unknown>>) => void) => {
    const payload = JSON.parse(ashbyText) as { jobs: Array<Record<string, unknown>> }
    edit(payload.jobs)
    return JSON.stringify(payload)
  }

  test('ashby: a listed posting with an empty, blank or null title is skipped, not fatal', () => {
    const text = ashbyWith((jobs) => {
      jobs[0]!.title = ''
      jobs[1]!.title = '   '
      jobs[2]!.title = null
    })
    const skipped = (JSON.parse(text) as { jobs: Array<{ id: string }> }).jobs
      .slice(0, 3)
      .map((j) => j.id)
    const out = parseOpenaiAshby(text)
    expect(AshbyJobsOutput.safeParse(out).success).toBe(true)
    expect(out.rows).toHaveLength(65 - 3)
    for (const id of skipped) expect(out.rows.some((r) => r.job_id === id)).toBe(false)
  })

  test('ashby: more untitled postings than a handful is payload drift, and still throws', () => {
    const text = ashbyWith((jobs) => {
      for (const job of jobs.slice(0, MAX_UNTITLED_JOBS + 1)) job.title = ''
    })
    expect(() => parseOpenaiAshby(text)).toThrow(
      `${MAX_UNTITLED_JOBS + 1} listed job(s) have no title`,
    )
  })

  test('ashby: a board whose every posting is untitled throws rather than empty itself', () => {
    expect(() => parseOpenaiAshby('{"jobs":[{"id":"abc","title":""}]}')).toThrow(
      '1 listed job(s) have no title',
    )
  })

  test('ashby: an unlisted posting is not an open role, whatever its title', () => {
    const text = ashbyWith((jobs) => {
      jobs[0]!.isListed = false
      jobs[0]!.title = ''
      jobs[1]!.isListed = false
    })
    expect(parseOpenaiAshby(text).rows).toHaveLength(65 - 2)
  })

  test('ashby mistral: the mistral.ai board in the same shape — 19 rows across all 10 departments', () => {
    const out = parseMistralAshby(fixtureText('fixtures/hiring/mistral-ashby.json'))
    expect(AshbyJobsOutput.safeParse(out).success).toBe(true)
    expect(out.rows).toHaveLength(19)
    for (const row of out.rows) {
      expect(row.provider).toBe('mistral')
      expect(row.department).not.toBeNull()
      expect(row.source_url).toBe('https://api.ashbyhq.com/posting-api/job-board/mistral.ai')
      expect(row.fetched_at).toBe('2026-11-02T02:42:15Z')
    }
    expect(new Set(out.rows.map((r) => r.department)).size).toBe(10)
    expect(out.rows[0]).toMatchObject({
      job_id: '036efa0f-73c4-4737-b4ad-c4e834e5b31c',
      title: 'Product Manager, Vibe',
      department: 'Product',
      team: 'Product Management',
      location: 'Paris',
      published_at: '2026-07-01T15:57:14.002+00:00',
      company_name: null,
    })
  })

  test('google careers: keeps the 27 DeepMind roles of 31, counts the other employers, keeps labels verbatim', () => {
    const out = parseGoogleCareers(fixtureText('fixtures/hiring/google-careers.xml'))
    expect(CareersFeedJobsOutput.safeParse({ rows: out.rows }).success).toBe(true)
    expect(out.rows).toHaveLength(27)
    expect(out.skipped).toBe('Google 2, YouTube 2')
    for (const row of out.rows) {
      expect(row.provider).toBe('google')
      expect(row.company_name).toBe('DeepMind')
      expect(row.department).not.toBeNull()
      expect(row.source_url).toBe('https://www.google.com/about/careers/applications/jobs/feed.xml')
      expect(row.fetched_at).toBe('2026-11-04T13:49:13Z')
    }
    expect(new Set(out.rows.map((r) => r.department)).size).toBe(15)
    expect(out.rows[0]).toMatchObject({
      job_id: '102723867012670150',
      title: 'Research Scientist, Multimodal Alignment, Safety and Fairness, DeepMind',
      department: 'JOB_CATEGORY_UNSPECIFIED',
      team: null,
      location: 'Mountain View, CA, USA; Kirkland, WA, USA; New York, NY, USA',
      employment_type: 'FULL_TIME',
      published_at: '2026-10-23T22:06:45.460Z',
      updated_at: null,
    })
    // A role filed under three categories keeps all three, in feed order.
    expect(out.rows.find((r) => r.job_id === '98284566535381702')?.department).toBe(
      'BUSINESS_STRATEGY, INFORMATION_TECHNOLOGY, JOB_CATEGORY_UNSPECIFIED',
    )
    // An empty <state/> is left out rather than printed as a blank part.
    expect(out.rows.find((r) => r.job_id === '126767008036332230')?.location).toBe(
      'Mountain View, CA, USA; New York, NY, USA; Zürich, Switzerland',
    )
  })

  test('google careers: parsing twice reads the same rows (the shared tag patterns keep no state between calls)', () => {
    const feed = fixtureText('fixtures/hiring/google-careers.xml')
    const first = parseGoogleCareers(feed)
    // A different document in between, so a leftover lastIndex would show.
    parseGoogleCareers(feed.replaceAll('<employer>Google<', '<employer>DeepMind<'))
    expect(parseGoogleCareers(feed)).toEqual(first)
  })

  test('google careers: a feed with no DeepMind role, or no <jobs> root, fails rather than reading as zero', () => {
    const feed = fixtureText('fixtures/hiring/google-careers.xml')
    expect(() =>
      parseGoogleCareers(feed.replaceAll('<employer>DeepMind<', '<employer>Google<')),
    ).toThrow('no DeepMind roles')
    expect(() => parseGoogleCareers('<html></html>')).toThrow('no <jobs> root')
  })

  test('greenhouse anthropic: parses fixtures/hiring/anthropic-greenhouse.json — 59 rows, department from the /departments join', () => {
    const out = parseAnthropicGreenhouse(anthropicText, anthropicDepartments)
    expect(GreenhouseJobsOutput.safeParse(out).success).toBe(true)

    expect(out.rows.length).toBe(59)
    for (const row of out.rows) {
      expect(row.provider).toBe('anthropic')
      // The jobs endpoint has no department field — every value below can
      // only have come from the /departments join.
      expect(row.department).not.toBeNull()
      expect(row.company_name).toBe('Anthropic')
      expect(row.source_url).toBe('https://boards-api.greenhouse.io/v1/boards/anthropic/jobs')
      expect(row.fetched_at).toBe('2026-08-25T11:10:43Z')
    }
    // 59 jobs map onto 20 distinct departments in the join fixture.
    expect(new Set(out.rows.map((r) => r.department)).size).toBe(20)

    const row = out.rows.find((r) => r.job_id === '4461450008')
    expect(row).toBeDefined()
    expect(row?.title).toBe('Account Executive, AI Native')
    expect(row?.department).toBe('Sales')
    expect(row?.location).toBe('New York City, NY; San Francisco, CA | New York City, NY')
    expect(row?.published_at).toBe('2024-12-20T13:53:38-05:00')
    expect(row?.updated_at).toBe('2026-08-21T21:32:54-04:00')

    expect(out.rows[0]?.job_id).toBe('4017331008')
  })

  test("greenhouse xai: SpaceX's board, kept to its SpaceXSI roles, company_name verbatim", () => {
    const out = parseXaiSpacexGreenhouse(xaiText, xaiDepartments)
    expect(GreenhouseJobsOutput.safeParse({ rows: out.rows }).success).toBe(true)

    // 42 SpaceXSI roles of the fixture's 50; the other 8 are counted, not stored.
    expect(out.rows.length).toBe(42)
    expect(out.skipped).toBe('Corporate 1, Falcon 2, Starlink 3, Starship 1, several 1')
    for (const row of out.rows) {
      expect(row.provider).toBe('xai')
      // The board's employer, never rewritten to "xAI": the caveat says why.
      expect(row.company_name).toBe('SpaceX')
      // Department can only have come from the /departments join: the jobs
      // endpoint carries no such field.
      expect(row.department).not.toBeNull()
      expect(row.source_url).toBe('https://boards-api.greenhouse.io/v1/boards/spacex/jobs')
      expect(row.fetched_at).toBe('2026-12-03T14:50:10Z')
    }
    const departments = new Set(out.rows.map((r) => r.department))
    expect(departments.size).toBe(42)
    expect(departments).toContain('Supercompute Facilities Operations')
    expect(departments).toContain('X Money Engineering')
    // A role tagged with a second program still counts: the label decides, not us.
    expect(out.rows.find((r) => r.job_id === '8959252002')?.title).toBe(
      'Network Operations Engineer (SpaceXSI/Starlink)',
    )
    // And a role that names SpaceXSI in its title but is filed under another program does not.
    expect(out.rows.find((r) => r.job_id === '8696459002')).toBeUndefined()

    const row = out.rows.find((r) => r.job_id === '8962575002')
    expect(row).toBeDefined()
    expect(row?.title).toBe('Data Center Operations Technician')
    expect(row?.department).toBe('Supercompute Facilities Operations')
    expect(row?.location).toBe('Memphis, TN')
    expect(row?.updated_at).toBe('2026-12-01T18:03:07-05:00')

    expect(out.rows[0]?.job_id).toBe('8931482002')
  })

  test('greenhouse xai: reads Program after the redaction, which keeps only that field', () => {
    const redacted = GREENHOUSE_REDACTION.redact(xaiText)
    const jobs = (JSON.parse(redacted) as { jobs: { metadata?: { name: string }[] }[] }).jobs
    expect(new Set(jobs.flatMap((j) => (j.metadata ?? []).map((m) => m.name)))).toEqual(
      new Set(['Program']),
    )
    expect(
      parseXaiSpacexGreenhouse(redacted, GREENHOUSE_REDACTION.redact(xaiDepartments)).rows,
    ).toEqual(parseXaiSpacexGreenhouse(xaiText, xaiDepartments).rows)
    // A board with no kept field hashes as before: Anthropic's bytes don't move.
    expect(GREENHOUSE_REDACTION.redact(anthropicText)).toBe(
      JSON.stringify(JSON.parse(anthropicText)),
    )
  })

  test('greenhouse xai: a board with no SpaceXSI role fails rather than reading as every role closed', () => {
    const board = JSON.parse(xaiText) as { jobs: { metadata?: unknown }[] }
    for (const job of board.jobs) delete job.metadata
    expect(() => parseXaiSpacexGreenhouse(JSON.stringify(board), xaiDepartments)).toThrow(
      'xai-spacex-greenhouse: no SpaceXSI roles on the board',
    )
  })

  /** The xAI departments fixture with `drop` job ids unjoined, as the race leaves it. */
  const xaiDepartmentsMissing = (drop: readonly number[]) => {
    const departments = JSON.parse(xaiDepartments) as {
      departments: { jobs: { id: number }[] }[]
    }
    for (const d of departments.departments) d.jobs = d.jobs.filter((j) => !drop.includes(j.id))
    return JSON.stringify(departments)
  }

  // Only the kept (SpaceXSI) roles are joined, so only they can fail the join.
  const xaiJobIds = (n: number) =>
    (JSON.parse(xaiText) as { jobs: GreenhouseJob[] }).jobs
      .filter((j) => programsOf(j).includes(XAI_PROGRAM))
      .slice(0, n)
      .map((j) => j.id)

  test('greenhouse: a job absent from the /departments join fails loudly instead of emitting a null department', () => {
    const [firstId] = xaiJobIds(1)
    expect(() => parseXaiSpacexGreenhouse(xaiText, xaiDepartmentsMissing([firstId!]))).toThrow(
      `xai-spacex-greenhouse: 1 job(s) missing from departments join: ${firstId}`,
    )
  })

  test('greenhouse: a handful of unjoined jobs is the snapshot race, and says so by type', () => {
    // The two feeds are fetched about a second apart, so a job posted between
    // them is in /jobs and not yet in /departments. refresh.ts holds the ops
    // event for this class until a second tick fails the same way.
    const dropped = xaiJobIds(MAX_UNJOINED_JOBS)
    expect(() => parseXaiSpacexGreenhouse(xaiText, xaiDepartmentsMissing(dropped))).toThrow(
      JoinRaceError,
    )
  })

  test('greenhouse: more unjoined than a second of postings is drift, and alerts at once', () => {
    const dropped = xaiJobIds(MAX_UNJOINED_JOBS + 1)
    const thrown = (() => {
      try {
        parseXaiSpacexGreenhouse(xaiText, xaiDepartmentsMissing(dropped))
      } catch (err) {
        return err
      }
    })()
    expect(thrown).toBeInstanceOf(Error)
    expect(thrown).not.toBeInstanceOf(JoinRaceError)
    expect((thrown as Error).message).toContain(
      `${MAX_UNJOINED_JOBS + 1} job(s) missing from departments join`,
    )
  })

  test('greenhouse: every unjoined id is named, not just the first', () => {
    const dropped = xaiJobIds(3)
    expect(() => parseXaiSpacexGreenhouse(xaiText, xaiDepartmentsMissing(dropped))).toThrow(
      dropped.join(', '),
    )
  })

  test('stable keys: jobKey(provider, job_id) is unique per row and identical across two runs', () => {
    const runs = [
      { parse: () => parseOpenaiAshby(ashbyText), provider: 'openai' as const, count: 65 },
      {
        parse: () => parseAnthropicGreenhouse(anthropicText, anthropicDepartments),
        provider: 'anthropic' as const,
        count: 59,
      },
      {
        parse: () => parseXaiSpacexGreenhouse(xaiText, xaiDepartments),
        provider: 'xai' as const,
        count: 42,
      },
    ]
    for (const { parse, provider, count } of runs) {
      const a = parse()
      const b = parse()
      const keysA = a.rows.map((r) => jobKey(provider, r.job_id))
      const keysB = b.rows.map((r) => jobKey(provider, r.job_id))
      expect(keysA).toEqual(keysB)
      // Keys are unique — safe diff identity for the normalize/diff stage.
      expect(new Set(keysA).size).toBe(count)
      // Full-output determinism, same check the determinism gate runs.
      expect(contentHash(a)).toBe(contentHash(b))
    }
    // Spot-check the key shape on concrete ids.
    expect(jobKey('openai', '00207abc-49b7-465c-a219-f7c1140f8047')).toBe(
      'job:openai:00207abc-49b7-465c-a219-f7c1140f8047',
    )
    expect(jobKey('xai', '4611087007')).toBe('job:xai:4611087007')
  })
})
