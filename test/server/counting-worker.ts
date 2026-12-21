// The built Worker with every D1 statement counted, for scripts/check-read-load.ts, which
// writes it beside the build's index.mjs and points a wrangler config at it. It answers
// /__stats with what D1 did since the last call.
//
// Each round trip takes D1_ONE_WAY_MS each way, because a local D1 answers in
// microseconds and would never show two reads at once.

// @ts-expect-error -- the build's entry, beside the copy of this file that runs.
import * as app from './index.mjs'

export interface Statement {
  sql: string
  from: number
  to: number
}

const D1_ONE_WAY_MS = 10

const statements: Statement[] = []
const payloadPuts: string[] = []
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function counted<T>(sql: string, run: () => Promise<T>): Promise<T> {
  const statement = { sql, from: Date.now(), to: Infinity }
  statements.push(statement)
  await sleep(D1_ONE_WAY_MS)
  try {
    return await run()
  } finally {
    await sleep(D1_ONE_WAY_MS)
    statement.to = Date.now()
  }
}

type Wrapped = D1PreparedStatement & { real: D1PreparedStatement; sql: string }

function countStatement(sql: string, real: D1PreparedStatement): Wrapped {
  return {
    real,
    sql,
    bind: (...values: unknown[]) => countStatement(sql, real.bind(...values)),
    all: () => counted(sql, () => real.all()),
    run: () => counted(sql, () => real.run()),
    first: (...args: []) => counted(sql, () => real.first(...args)),
    raw: (...args: []) => counted(sql, () => real.raw(...args)),
  } as unknown as Wrapped
}

function countDatabase(db: D1Database): D1Database {
  return {
    prepare: (sql: string) => countStatement(sql, db.prepare(sql)),
    batch: (list: Wrapped[]) =>
      counted(list.map((s) => s.sql).join(';'), () => db.batch(list.map((s) => s.real))),
    exec: (sql: string) => counted(sql, () => db.exec(sql)),
  } as unknown as D1Database
}

function notePuts(kv: KVNamespace): KVNamespace {
  return new Proxy(kv, {
    get(target, name) {
      const value = Reflect.get(target, name) as unknown
      if (typeof value !== 'function') return value
      if (name !== 'put') return value.bind(target) as unknown
      return (key: string, ...rest: unknown[]) => {
        if (key.startsWith('terminal:')) payloadPuts.push(key)
        return (value as (...args: unknown[]) => unknown).call(target, key, ...rest)
      }
    },
  })
}

interface Env {
  DB: D1Database
  KV: KVNamespace
  COMPUTE_GATE: unknown
  /** Set on the isolate whose gate turns every compute away. */
  GATE_CLOSED?: string
}

/** A gate that never lets a compute start: whatever still reads D1 went around it. */
const closedGate = {
  idFromName: () => 'closed',
  get: () => ({
    fetch: async () => new Response('', { headers: { 'x-compute-grant': 'busy' } }),
  }),
}

let wrapped: Env | undefined
const counting = (env: Env): Env =>
  (wrapped ??= {
    ...env,
    DB: countDatabase(env.DB),
    KV: notePuts(env.KV),
    COMPUTE_GATE: env.GATE_CLOSED ? closedGate : env.COMPUTE_GATE,
  })

export class $DurableObject extends app.$DurableObject {
  constructor(state: DurableObjectState, env: Env) {
    super(state, counting(env))
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/__stats') {
      return Response.json({ statements: statements.splice(0), puts: payloadPuts.splice(0) })
    }
    if (pathname === '/__sql') {
      return Response.json(await env.DB.prepare(await request.text()).run())
    }
    return app.default.fetch(request, counting(env), ctx) as Promise<Response>
  },
}
