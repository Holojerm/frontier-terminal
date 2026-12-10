import { beforeEach, describe, expect, it } from 'vitest'

import layersLock from '~~/layers.lock.json'
import nuxtConfigSource from '~~/nuxt.config.ts?raw'
import { readScheduledTasks } from '~~/scripts/lib/scheduled-tasks'
import {
  deployDriftCheck,
  driftFirstSeenKey,
  fetchMainHead,
  parseRefAdvertisement,
} from '../../reliability/server/pipeline/deploy-watch'
import { FRESHNESS_CHECK_FAILED_KIND } from '#layers/core/server/utils/freshness'
import { TASK_FAILED_KIND } from '#layers/core/server/utils/task-heartbeat'
import { memoryStore } from '#layers/core/test/pipeline/harness'

const SCHEDULED = readScheduledTasks(nuxtConfigSource)

const TASK_SOURCES = import.meta.glob(['/server/tasks/**/*.ts', '/layers/*/server/tasks/**/*.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

function taskSource(name: string): { path: string; source: string } | null {
  const tail = `/server/tasks/${name.split(':').join('/')}.ts`
  const path = Object.keys(TASK_SOURCES).find((p) => p.endsWith(tail))
  return path ? { path, source: TASK_SOURCES[path]! } : null
}

const deps = {
  scheduledTasks: SCHEDULED,
  buildSha: '',
  mainHead: null,
}

describe('coverage: every part of the pipeline has a freshness check', () => {
  const tasks = Object.entries(SCHEDULED).flatMap(([cron, names]) => names.map((n) => [n, cron]))

  it.each(tasks)('%s records a heartbeat, or the registry checks it another way', (name) => {
    const file = taskSource(name)
    expect(file, `no task file for ${name}`).not.toBeNull()
    if (TASK_CHECK_OVERRIDES[name]) return
    expect(
      file!.source,
      `${file!.path} must end in \`export default withHeartbeat(task)\` ` +
        '(layers/core/server/utils/task-heartbeat.ts), or have an entry in TASK_CHECK_OVERRIDES ' +
        '(layers/terminal/server/utils/terminal-freshness.ts) that says why not',
    ).toMatch(/^export default withHeartbeat\(task\)$/m)
  })

  it('has no override for a task that is not scheduled, and each says why', () => {
    const scheduled = new Set(tasks.map(([name]) => name))
    for (const [name, override] of Object.entries(TASK_CHECK_OVERRIDES)) {
      expect(scheduled.has(name), `${name} is overridden but not scheduled`).toBe(true)
      expect(override.reason.length).toBeGreaterThan(40)
    }
  })

  it('wraps every task file, scheduled or not, so a task added later is covered from its first run', () => {
    // A vendored layer's files are pinned by layers:check and cannot be edited
    // to add the wrapper. Its unscheduled tasks never run here (social:post:
    // the EVENTS queue drains the social outbox), and a scheduled one still
    // needs an override, which the test above enforces.
    const vendored = Object.keys(layersLock.layers).map((name) => `/layers/${name}/`)
    for (const [path, source] of Object.entries(TASK_SOURCES)) {
      const name = /\bname:\s*'([^']+)'/.exec(source)?.[1]
      if (name && TASK_CHECK_OVERRIDES[name]) continue
      if (vendored.some((prefix) => path.startsWith(prefix))) continue
      expect(source, path).toMatch(/^export default withHeartbeat\(task\)$/m)
    }
  })

  it('reads every cron in the map, and gives no task less than 30 minutes', () => {
    for (const cron of Object.keys(SCHEDULED)) {
      expect(taskMaxAgeMs(cron)).toBeGreaterThanOrEqual(30 * 60_000)
    }
  })

  it('builds one check per scheduled task plus each producer off the Worker, all keyed apart', () => {
    const checks = freshnessChecks(deps)
    const keys = checks.map((c) => c.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const [name] of tasks) expect(keys).toContain(`task:${name}`)
    expect(keys).toEqual(
      expect.arrayContaining([
        'judge',
        'gdelt-search',
        'social-outbox',
        'listing-status',
        'token-claims',
        'frontier-contracts',
        'print-ties',
        'grid-areas',
        'deploy',
      ]),
    )
  })

  it('gives every check’s kind, and the failure kinds, a tier', () => {
    const kinds = new Set([
      ...freshnessChecks(deps).map((c) => c.kind),
      FRESHNESS_CHECK_FAILED_KIND,
      TASK_FAILED_KIND,
    ])
    for (const kind of kinds) expect(TERMINAL_OPS_SEVERITY[kind], kind).toBeDefined()
    expect(TERMINAL_OPS_SEVERITY.judge_silent!.severity).toBe('critical')
  })
})

describe('the rule', () => {
  const NOW = new Date('2026-11-06T12:00:00Z')
  const H = 60 * 60_000
  const ago = (hours: number) => new Date(NOW.getTime() - hours * H).toISOString()

  it('is stale only when work has been owed past the limit and nothing succeeded within it', () => {
    expect(freshnessOf({ owedSince: ago(10), lastOkAt: ago(1) }, 3 * H, NOW)).toBe('fresh')
    expect(freshnessOf({ owedSince: null, lastOkAt: ago(10) }, 3 * H, NOW)).toBe('not-owed')
    expect(freshnessOf({ owedSince: ago(2), lastOkAt: null }, 3 * H, NOW)).toBe('not-owed')
    expect(freshnessOf({ owedSince: ago(4), lastOkAt: ago(5) }, 3 * H, NOW)).toBe('stale')
    expect(freshnessOf({ owedSince: ago(4), lastOkAt: null }, 3 * H, NOW)).toBe('stale')
    expect(freshnessOf({ owedSince: ago(4) }, 3 * H, NOW)).toBe('stale')
  })

  it('reads the interval of every cron shape the app schedules', () => {
    expect(cronIntervalMs('*/5 * * * *')).toBe(5 * 60_000)
    expect(cronIntervalMs('*/30 * * * *')).toBe(30 * 60_000)
    expect(cronIntervalMs('41 * * * *')).toBe(H)
    expect(cronIntervalMs('0 * * * *')).toBe(H)
    expect(cronIntervalMs('0 */6 * * *')).toBe(6 * H)
    expect(cronIntervalMs('17 */6 * * *')).toBe(6 * H)
    expect(cronIntervalMs('0 4 * * *')).toBe(24 * H)
    expect(cronIntervalMs('0 13 * * MON')).toBe(7 * 24 * H)
    expect(() => cronIntervalMs('0 13 * * 1')).toThrow('not a shape')
    expect(() => cronIntervalMs('0 13 1 * *')).toThrow('day-of-month')
    expect(cronIntervalMs('9,24,39,54 * * * *')).toBe(15 * 60_000)
    expect(cronIntervalMs('0,30 * * * *')).toBe(30 * 60_000)
    expect(() => cronIntervalMs('0,20 * * * *')).toThrow('not a shape')
    expect(() => cronIntervalMs('9,24,39 * * * *')).toThrow('not a shape')
  })

  it('allows one missed run plus half an interval, at least 30 minutes', () => {
    expect(taskMaxAgeMs('*/5 * * * *')).toBe(35 * 60_000)
    expect(taskMaxAgeMs('41 * * * *')).toBe(1.5 * H)
    expect(taskMaxAgeMs('0 */6 * * *')).toBe(9 * H)
  })
})

describe('checkFreshness', () => {
  const NOW = new Date('2026-11-06T12:00:00Z')
  beforeEach(async () => {
    await db.delete(schema.opsEvents)
  })

  const check = (owedSince: string | null, over: Partial<FreshnessCheck> = {}): FreshnessCheck => ({
    key: 'demo',
    label: 'The demo job',
    kind: 'task_silent',
    maxAgeMs: 60 * 60_000,
    evidence: async () => ({ owedSince, lastOkAt: null, note: 'it threw' }),
    ...over,
  })

  it('records a stale check once, then holds the repeat with the marker', async () => {
    const marker = memoryStore()
    const owed = [check('2026-11-06T09:00:00.000Z')]
    expect(await checkFreshness(db, marker, owed, NOW)).toEqual({ demo: 'stale' })
    expect(await checkFreshness(db, marker, owed, NOW)).toEqual({ demo: 'already-notified' })
    expect(marker.values.get(freshnessMarkerKey('demo'))).toBe(NOW.toISOString())
    const events = await db.select().from(schema.opsEvents)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ kind: 'task_silent' })
    expect(events[0]!.detail).toBe(
      'The demo job: work owed since 2026-11-06T09:00:00.000Z, no success ever (limit 1h); it threw',
    )
  })

  it('keeps going past a check whose evidence throws, and says which', async () => {
    const broken = check(null, {
      key: 'broken',
      evidence: async () => {
        throw new Error('no such table')
      },
    })
    const verdicts = await checkFreshness(
      db,
      memoryStore(),
      [broken, check('2026-11-06T09:00:00.000Z')],
      NOW,
    )
    expect(verdicts).toEqual({ broken: 'check-failed', demo: 'stale' })
    const kinds = (await db.select().from(schema.opsEvents)).map((e) => e.kind).sort()
    expect(kinds).toEqual([FRESHNESS_CHECK_FAILED_KIND, 'task_silent'])
  })
})

describe('task heartbeats', () => {
  beforeEach(async () => {
    await db.delete(schema.taskHeartbeats)
    await db.delete(schema.opsEvents)
  })

  const clock = (iso: string) => () => new Date(iso)

  it('records a completed run, and a throw as a failure, spooling it once', async () => {
    const ok = withHeartbeat(
      { meta: { name: 'demo:ok' }, run: async () => ({ result: 1 }) },
      () => db,
      clock('2026-11-06T10:00:00.000Z'),
    )
    expect(await ok.run({ name: 'demo:ok', payload: {}, context: {} })).toEqual({ result: 1 })

    const boom = withHeartbeat(
      {
        meta: { name: 'demo:boom' },
        run: async () => {
          throw new Error('CPU limit')
        },
      },
      () => db,
      clock('2026-11-06T10:05:00.000Z'),
    )
    // Resolves: a rejection would settle the cron invocation under its siblings.
    expect(await boom.run({ name: 'demo:boom', payload: {}, context: {} })).toEqual({})

    const rows = await db.select().from(schema.taskHeartbeats)
    expect(rows.find((r) => r.task === 'demo:ok')).toMatchObject({
      last_completed_at: '2026-11-06T10:00:00.000Z',
      last_failed_at: null,
    })
    expect(rows.find((r) => r.task === 'demo:boom')).toMatchObject({
      last_completed_at: null,
      last_failed_at: '2026-11-06T10:05:00.000Z',
      last_error: 'Error: CPU limit',
    })
    const events = await db.select().from(schema.opsEvents)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      kind: TASK_FAILED_KIND,
      detail: 'demo:boom: Error: CPU limit',
    })
  })

  it('lets the other tasks in one cron invocation finish when the first throws', async () => {
    // How Nitro runs a cron's tasks: Promise.all over them, inside one waitUntil.
    let release = () => {}
    const slow = new Promise<void>((resolve) => (release = resolve))
    const tasks = [
      withHeartbeat(
        {
          meta: { name: 'demo:first' },
          run: async () => {
            throw new Error('D1 down')
          },
        },
        () => db,
        clock('2026-11-06T10:00:00.000Z'),
      ),
      withHeartbeat(
        {
          meta: { name: 'demo:second' },
          run: async () => {
            await slow
            return { result: 'done' }
          },
        },
        () => db,
        clock('2026-11-06T10:00:30.000Z'),
      ),
    ]
    const invocation = Promise.all(
      tasks.map((t) => t.run({ name: t.meta!.name!, payload: {}, context: {} })),
    )
    release()
    expect(await invocation).toEqual([{}, { result: 'done' }])
    const rows = await db.select().from(schema.taskHeartbeats)
    expect(rows.find((r) => r.task === 'demo:first')).toMatchObject({ last_completed_at: null })
    expect(rows.find((r) => r.task === 'demo:second')).toMatchObject({
      last_completed_at: '2026-11-06T10:00:30.000Z',
    })
  })

  it('keeps first_seen_at from the first run, and the task result when the write fails', async () => {
    const at = (iso: string, error: string | null = null) =>
      recordHeartbeat(db, { task: 't', started_at: iso, finished_at: iso, error })
    await at('2026-11-06T08:00:00.000Z')
    await at('2026-11-06T09:00:00.000Z', 'Error: x')
    await at('2026-11-06T10:00:00.000Z')
    const [row] = await db.select().from(schema.taskHeartbeats)
    expect(row).toMatchObject({
      first_seen_at: '2026-11-06T08:00:00.000Z',
      last_completed_at: '2026-11-06T10:00:00.000Z',
      last_failed_at: '2026-11-06T09:00:00.000Z',
    })

    const unwritable = withHeartbeat(
      { meta: { name: 'demo:ok' }, run: async () => ({ result: 'kept' }) },
      () => {
        throw new Error('D1 down')
      },
    )
    expect(await unwritable.run({ name: 'demo:ok', payload: {}, context: {} })).toEqual({
      result: 'kept',
    })
  })

  it('refuses a task with no name to key the row on', () => {
    expect(() => withHeartbeat({ run: async () => ({}) })).toThrow('no meta.name')
  })

  it('gives a task a deploy just added its full window before calling it silent', async () => {
    await recordHeartbeat(db, {
      task: 'ops:watch',
      started_at: '2026-11-06T10:00:00.000Z',
      finished_at: '2026-11-06T10:00:00.000Z',
      error: null,
    })
    const sweep = taskHeartbeatCheck('events:sweep', '41 * * * *')
    const marker = memoryStore()
    const at = (iso: string) => new Date(iso)
    // Seen first at 17:30, before its first :41 run: not owed yet.
    expect(await checkFreshness(db, marker, [sweep], at('2026-11-07T17:30:00Z'))).toEqual({
      'task:events:sweep': 'not-owed',
    })
    expect(marker.values.get(expectedMarkerKey('events:sweep'))).toBe('2026-11-07T17:30:00.000Z')
    // Still inside its 90-minute limit an hour later.
    expect(await checkFreshness(db, marker, [sweep], at('2026-11-07T18:30:00Z'))).toEqual({
      'task:events:sweep': 'not-owed',
    })
    // Two hours with no run: silent.
    expect(await checkFreshness(db, marker, [sweep], at('2026-11-07T19:31:00Z'))).toEqual({
      'task:events:sweep': 'stale',
    })
  })

  it('says nothing before monitoring starts, then flags a task that never ran or keeps throwing', async () => {
    const hourly = taskHeartbeatCheck('bulk:build', '41 * * * *')
    const NOW = new Date('2026-11-06T12:00:00Z')
    expect(await checkFreshness(db, memoryStore(), [hourly], NOW)).toEqual({
      'task:bulk:build': 'not-owed',
    })

    // Another task's first heartbeat starts monitoring; bulk:build never runs.
    await recordHeartbeat(db, {
      task: 'ops:watch',
      started_at: '2026-11-06T10:00:00.000Z',
      finished_at: '2026-11-06T10:00:00.000Z',
      error: null,
    })
    // A task the checker first expected three hours ago and that still has no row.
    const expectedEarlier = memoryStore()
    expectedEarlier.values.set(expectedMarkerKey('bulk:build'), '2026-11-06T09:00:00.000Z')
    expect(await checkFreshness(db, expectedEarlier, [hourly], NOW)).toEqual({
      'task:bulk:build': 'stale',
    })
    const [never] = await db.select().from(schema.opsEvents)
    expect(never!.detail).toContain('it has never recorded a run')

    await db.delete(schema.opsEvents)
    await recordHeartbeat(db, {
      task: 'bulk:build',
      started_at: '2026-11-06T09:41:00.000Z',
      finished_at: '2026-11-06T09:41:30.000Z',
      error: null,
    })
    await recordHeartbeat(db, {
      task: 'bulk:build',
      started_at: '2026-11-06T11:41:00.000Z',
      finished_at: '2026-11-06T11:41:05.000Z',
      error: 'Error: Unexpected end of file',
    })
    expect(await checkFreshness(db, memoryStore(), [hourly], NOW)).toEqual({
      'task:bulk:build': 'stale',
    })
    const [threw] = await db.select().from(schema.opsEvents)
    expect(threw!.detail).toContain(
      'it threw at 2026-11-06T11:41:05.000Z: Error: Unexpected end of file',
    )

    await recordHeartbeat(db, {
      task: 'bulk:build',
      started_at: '2026-11-06T11:50:00.000Z',
      finished_at: '2026-11-06T11:51:00.000Z',
      error: null,
    })
    expect(await checkFreshness(db, memoryStore(), [hourly], NOW)).toEqual({
      'task:bulk:build': 'fresh',
    })
  })
})

describe('the producers off the Worker', () => {
  const NOW = new Date('2026-11-06T12:00:00Z')

  beforeEach(async () => {
    await db.delete(schema.opsEvents)
    await db.delete(schema.trackRecordSearches)
    await db.delete(schema.alerts)
    await db.delete(schema.changes)
    await db.delete(schema.socialPosts)
  })

  it('flags the GDELT job when files have been owed for two hours and none was read', async () => {
    await db.delete(schema.gdeltFiles)
    const run = () => checkFreshness(db, memoryStore(), [gdeltFreshnessCheck], NOW)
    // Nothing read: the queue has been owed since 2026-09-01.
    expect(await run()).toEqual({ 'gdelt-search': 'stale' })

    // A backlog still owed, but the job read a file an hour ago: it is working through it.
    await db.insert(schema.gdeltFiles).values({
      stamp: '20260901000000',
      url: 'http://data.gdeltproject.org/gdeltv2/20260901000000.gkg.csv.zip',
      status: 'ok',
      rows: 1200,
      matched: 0,
      raw_key: null,
      fetched_at: '2026-11-06T11:00:00.000Z',
      recorded_at: '2026-11-06T11:00:00.000Z',
    })
    expect(await run()).toEqual({ 'gdelt-search': 'fresh' })

    // A run that spent its 40 minutes on the archive, then the next run.
    await db.update(schema.gdeltFiles).set({ recorded_at: '2026-11-06T10:00:00.000Z' })
    expect(await run()).toEqual({ 'gdelt-search': 'fresh' })

    await db.update(schema.gdeltFiles).set({ recorded_at: '2026-11-06T09:50:00.000Z' })
    expect(await run()).toEqual({ 'gdelt-search': 'stale' })
  })

  it('says nothing for GDELT before any file is due', async () => {
    await db.delete(schema.gdeltFiles)
    const early = new Date('2026-09-01T00:20:00Z')
    expect(await checkFreshness(db, memoryStore(), [gdeltFreshnessCheck], early)).toEqual({
      'gdelt-search': 'not-owed',
    })
  })

  it('checks the social outbox by its rows: a due post still queued after an hour', async () => {
    const run = () => checkFreshness(db, memoryStore(), [socialOutboxFreshnessCheck], NOW)
    expect(await run()).toEqual({ 'social-outbox': 'not-owed' })
    await db.insert(schema.socialPosts).values({
      service: 'x',
      kind: 'alert',
      ref: 'a1',
      body: 'hello',
      notBefore: new Date('2026-11-06T10:00:00Z'),
    })
    expect(await run()).toEqual({ 'social-outbox': 'stale' })
  })
})

describe('hand-checked listing status', () => {
  const NOW = new Date('2026-12-02T12:00:00Z')

  const filing = (form: string, file_date: string, accession_no: string) => ({
    source_id: 'edgar-submissions-anthropic',
    entity_key: `filing:${accession_no}`,
    entity_type: 'filing',
    provider: 'anthropic',
    content_hash: accession_no,
    payload: JSON.stringify({ form, file_date, accession_no }),
    snapshot_id: 's1',
    first_seen_at: `${file_date}T12:00:00.000Z`,
    source_url: 'https://data.sec.gov/submissions/CIK0002130357.json',
    fetched_at: `${file_date}T12:00:00.000Z`,
  })

  beforeEach(async () => {
    await db.delete(schema.opsEvents)
    await db.delete(schema.entities)
  })

  it('owes a review once a filer still listed as registered files its 424B4', async () => {
    const check = listingStatusCheckOf([{ entity_id: 'anthropic', listing_status: 'registered' }])
    const run = () => checkFreshness(db, memoryStore(), [check], NOW)
    await db.insert(schema.entities).values(filing('S-1/A', '2026-11-10', '0001628280-26-070001'))
    expect(await run()).toEqual({ 'listing-status': 'not-owed' })

    await db.insert(schema.entities).values(filing('424B4', '2026-12-01', '0001628280-26-080001'))
    expect(await run()).toEqual({ 'listing-status': 'stale' })
    const [event] = await db.select().from(schema.opsEvents)
    expect(event).toMatchObject({ kind: 'listing_status_stale' })
    expect(event!.detail).toContain('anthropic filed a 424B4 on 2026-12-01')
  })

  it('owes nothing for Anthropic’s 424B4 of 2026-11-19, now its rows say listed', async () => {
    await db.insert(schema.entities).values(filing('424B4', '2026-11-19', '0001628280-26-074944'))
    expect(await checkFreshness(db, memoryStore(), [listingStatusCheck], NOW)).toEqual({
      'listing-status': 'not-owed',
    })
  })
})

describe('files read by hand', () => {
  const at = (iso: string) => new Date(iso)
  const run = (check: FreshnessCheck, now: Date) => checkFreshness(db, memoryStore(), [check], now)
  const spooled = () => db.select().from(schema.opsEvents)

  beforeEach(async () => {
    await db.delete(schema.opsEvents)
  })

  it('reads the newest stamp whatever precision each was written in', () => {
    expect(newestStamp(['2026-12-05T22:15:44Z', '2026-12-05T22:10:49.000Z'])).toBe(
      '2026-12-05T22:15:44Z',
    )
    expect(newestStamp([])).toBeNull()
  })

  it('owes a re-read of the token claims 45 days after the newest read', async () => {
    const check = tokenClaimsCheckOf([
      { read_at: '2026-12-05T15:48:10Z' },
      { read_at: '2026-12-05T15:55:00Z' },
    ])
    expect(await run(check, at('2027-01-19T15:00:00Z'))).toEqual({ 'token-claims': 'not-owed' })
    expect(await run(check, at('2027-01-19T16:00:00Z'))).toEqual({ 'token-claims': 'stale' })
    const [event] = await spooled()
    expect(event).toMatchObject({ kind: 'token_claims_stale', path: '/api/token-claims' })
    expect(event!.detail).toBe(
      'The hand-read token claims (layers/companies/server/curated/token-claims.json): work owed since 2026-12-05T15:55:00Z, nothing records a success (limit 45d); newest of 2 hand reads is 2026-12-05',
    )
  })

  it('owes a re-read of the compute contracts 60 days after the newest read', async () => {
    const check = frontierContractsCheckOf([
      { fetched_at: '2026-12-05T22:10:49.000Z' },
      { fetched_at: '2026-12-05T22:15:44.000Z' },
    ])
    expect(await run(check, at('2027-02-03T22:00:00Z'))).toEqual({
      'frontier-contracts': 'not-owed',
    })
    expect(await run(check, at('2027-02-03T23:00:00Z'))).toEqual({ 'frontier-contracts': 'stale' })
    const [event] = await spooled()
    expect(event).toMatchObject({ kind: 'frontier_contracts_stale', path: '/api/utilization' })
    expect(event!.detail).toContain('(limit 60d); newest of 2 hand reads is 2026-12-05')
  })

  it('owes a re-read of the EIA-861 map a year after it was read', async () => {
    const check = gridAreasCheckOf({ fetched_at: '2026-11-21T05:52:00.000Z' })
    expect(await run(check, at('2027-11-21T05:00:00Z'))).toEqual({ 'grid-areas': 'not-owed' })
    expect(await run(check, at('2027-11-21T06:00:00Z'))).toEqual({ 'grid-areas': 'stale' })
    const [event] = await spooled()
    expect(event).toMatchObject({ kind: 'grid_areas_stale', path: '/api/grid-load' })
    expect(event!.detail).toContain('(limit 365d); newest of 1 hand reads is 2026-11-21')
  })

  describe('the hardware ties', () => {
    const filing = (source_title: string, published: string) => ({
      source_kind: 'filing' as const,
      source_title,
      published,
      fetched_at: '2026-11-21T05:37:56Z',
    })
    const statement = {
      source_kind: 'company_statement' as const,
      source_title: 'Computer Industry Joins NVIDIA to Build AI Factories',
      published: '2024-06-02',
      fetched_at: '2026-11-21T05:38:24Z',
    }

    it('owes the next 10-K 45 days past the anniversary of the one quoted, and names it', async () => {
      const check = printTiesCheckOf([
        filing('NVIDIA 10-K, fiscal year ended January 25, 2026', '2026-02-25'),
        filing('AMD 10-K, fiscal year ended December 27, 2025', '2026-02-04'),
        statement,
      ])
      expect(await run(check, at('2027-03-20T12:00:00Z'))).toEqual({ 'print-ties': 'not-owed' })
      expect(await run(check, at('2027-03-21T12:00:00Z'))).toEqual({ 'print-ties': 'stale' })
      const [event] = await spooled()
      expect(event).toMatchObject({ kind: 'print_ties_stale', path: '/api/prints' })
      expect(event!.detail).toContain(
        'work owed since 2027-02-04T00:00:00.000Z, nothing records a success (limit 45d); AMD 10-K, fiscal year ended December 27, 2025 was published 2026-02-04, so the next year’s is due',
      )
    })

    it('owes a company statement a year after its last read, once the filings are current', async () => {
      const check = printTiesCheckOf([
        filing('NVIDIA 10-K, fiscal year ended January 31, 2027', '2027-02-24'),
        statement,
      ])
      expect(await run(check, at('2028-01-05T05:00:00Z'))).toEqual({ 'print-ties': 'not-owed' })
      expect(await run(check, at('2028-01-05T06:00:00Z'))).toEqual({ 'print-ties': 'stale' })
      const [event] = await spooled()
      expect(event!.detail).toContain(
        '“Computer Industry Joins NVIDIA to Build AI Factories” was last read 2026-11-21',
      )
    })

    it('owes nothing for a file with no ties', async () => {
      expect(await run(printTiesCheckOf([]), at('2030-01-01T00:00:00Z'))).toEqual({
        'print-ties': 'not-owed',
      })
    })
  })

  it('owes nothing for the four files as committed, and tells the owner what to re-read', async () => {
    const checks = [tokenClaimsCheck, frontierContractsCheck, printTiesCheck, gridAreasCheck]
    expect(await checkFreshness(db, memoryStore(), checks, at('2026-12-10T12:00:00Z'))).toEqual({
      'token-claims': 'not-owed',
      'frontier-contracts': 'not-owed',
      'print-ties': 'not-owed',
      'grid-areas': 'not-owed',
    })
    for (const check of checks) {
      const policy = TERMINAL_OPS_SEVERITY[check.kind]!
      expect(policy.severity).toBe('warning')
      // The action names the file to open.
      expect(policy.action).toContain(/\((layers\/[^)]+\.json)\)/.exec(check.label)![1])
    }
  })
})

describe('the deploy of main', () => {
  // A merge whose build times out before starting leaves production on the old
  // sha for hours: main's head must not drift from the deployed build unnoticed.
  const DEPLOYED = 'c2aa4d101fdc3e2e5375a3eb33e8ec5b1c656a32'
  const HEAD = '188fab3f94a7ad466729a472c8d1359a30f98b96'
  const at = (hhmm: string) => new Date(`2026-11-03T${hhmm}:00Z`)
  const driftEvents = async () =>
    (await db.select().from(schema.opsEvents)).filter((r) => r.kind === 'deploy_drift')

  // Shape of GitHub's real answer, trimmed: pkt-line lengths, HEAD with its
  // capability list after a NUL, then one line per ref.
  const ADVERTISEMENT =
    '001e# service=git-upload-pack\n0000' +
    `0159${HEAD} HEAD\0multi_ack thin-pack symref=HEAD:refs/heads/main agent=git/github\n` +
    `003f${'a'.repeat(40)} refs/heads/feat/other\n` +
    `003d${HEAD} refs/heads/main\n0000`

  beforeEach(async () => {
    await db.delete(schema.opsEvents)
  })

  it('reads refs/heads/main from the ref advertisement, and nothing from anything else', () => {
    expect(parseRefAdvertisement(ADVERTISEMENT)).toBe(HEAD)
    expect(parseRefAdvertisement(ADVERTISEMENT, 'feat/other')).toBe('a'.repeat(40))
    expect(parseRefAdvertisement(ADVERTISEMENT, 'nope')).toBeNull()
    expect(parseRefAdvertisement('<html>rate limited</html>')).toBeNull()
  })

  it('asks the smart-HTTP endpoint, and is null on a non-2xx or a network error', async () => {
    let url = ''
    const head = await fetchMainHead('https://github.com/o/r/', async (input) => {
      url = String(input)
      return new Response(ADVERTISEMENT)
    })
    expect(url).toBe('https://github.com/o/r.git/info/refs?service=git-upload-pack')
    expect(head).toBe(HEAD)
    expect(
      await fetchMainHead('https://github.com/o/r', async () => new Response('', { status: 503 })),
    ).toBeNull()
    expect(
      await fetchMainHead('https://github.com/o/r', async () => {
        throw new Error('offline')
      }),
    ).toBeNull()
  })

  it('owes nothing when production runs main, or when either sha is unknown', async () => {
    const marker = memoryStore()
    for (const check of [
      deployDriftCheck(HEAD, HEAD),
      deployDriftCheck('', HEAD),
      deployDriftCheck(DEPLOYED, null),
    ]) {
      expect(await checkFreshness(db, marker, [check], at('23:00'))).toEqual({
        [check.key]: 'not-owed',
      })
    }
    expect(marker.values.size).toBe(0)
    expect(await driftEvents()).toHaveLength(0)
  })

  it('treats one disagreeing tick as a deploy in flight, then spools on the next', async () => {
    const marker = memoryStore()
    const check = deployDriftCheck(DEPLOYED, HEAD)
    const key = `deploy:${HEAD}`
    expect(await checkFreshness(db, marker, [check], at('17:00'))).toEqual({ [key]: 'not-owed' })
    expect(marker.values.get(driftFirstSeenKey(HEAD))).toBe(at('17:00').toISOString())
    expect(await checkFreshness(db, marker, [check], at('17:30'))).toEqual({ [key]: 'stale' })
    expect(await checkFreshness(db, marker, [check], at('18:00'))).toEqual({
      [key]: 'already-notified',
    })

    const events = await driftEvents()
    expect(events).toHaveLength(1)
    expect(events[0]!.detail).toContain('production runs c2aa4d1, main is at 188fab3')
    expect(events[0]!.path).toBe('/api/status')

    // The repeat marker expires after FRESHNESS_REPEAT_MS; the drift is spooled again.
    marker.values.delete(freshnessMarkerKey(key))
    expect(await checkFreshness(db, marker, [check], at('23:30'))).toEqual({ [key]: 'stale' })
    expect(await driftEvents()).toHaveLength(2)
  })

  it('restarts the clock when main moves to a new head', async () => {
    const marker = memoryStore()
    await checkFreshness(db, marker, [deployDriftCheck(DEPLOYED, HEAD)], at('17:00'))
    const next = 'b'.repeat(40)
    expect(
      await checkFreshness(db, marker, [deployDriftCheck(DEPLOYED, next)], at('17:30')),
    ).toEqual({ [`deploy:${next}`]: 'not-owed' })
    expect(await driftEvents()).toHaveLength(0)
  })
})
