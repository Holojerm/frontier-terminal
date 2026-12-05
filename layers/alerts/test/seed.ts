// Rows the outbox tests seed: a licensee key, its webhooks, alerts with the
// change each cites, and a sender that records what it was asked to send.

export const SIGNING_KEY = 'k'.repeat(40)
export const KEY_ID = 'key_00000000aa'

export async function seedKey(issued: Date, overrides: Partial<schema.ApiKeyRow> = {}) {
  await db.insert(schema.apiKeys).values({
    id: KEY_ID,
    key_hash: 'h'.repeat(64),
    client: 'Acme Capital',
    tier: 'research',
    issued_at: issued.toISOString(),
    expires_at: expiryAfter(issued, 12),
    revoked: false,
    revoked_at: null,
    ...overrides,
  })
}

export async function seedWebhook(id: string, min_severity: string, created_at: Date) {
  await db.insert(schema.webhooks).values({
    id,
    api_key_id: KEY_ID,
    url: `https://hooks.acme.example.org/${id}`,
    min_severity,
    secret_hash: 'x',
    signing_key_id: await signingKeyId(SIGNING_KEY),
    status: 'active',
    created_at: created_at.toISOString(),
  })
}

interface AlertOptions {
  rule?: string
  created_at?: Date
  recorded_at?: Date
}

/** Seeds an alert and the price change it cites; `created_at` defaults to `defaultAt`. */
export function alertSeeder(defaultAt: Date) {
  let n = 0
  return async (severity: string, opts: AlertOptions = {}) => {
    const id = (++n).toString(16).padStart(64, '0')
    const created_at = (opts.created_at ?? defaultAt).toISOString()
    const changeId = `c${id.slice(1)}`
    await db.insert(schema.changes).values({
      id: changeId,
      entity_key: `price:openai:${id}`,
      entity_type: 'price',
      provider: 'openai',
      change_type: 'modified',
      before_json: '{"p":1}',
      after_json: '{"p":2}',
      detected_at: created_at,
      source_url: 'https://openai.com/api/pricing',
      fetched_at: created_at,
    })
    await db.insert(schema.alerts).values({
      id,
      severity,
      headline: `Alert ${id.slice(-4)}`,
      explanation: 'p went from 1 to 2',
      change_ids: JSON.stringify([changeId]),
      rule: opts.rule ?? 'rule-x',
      created_at,
      source_url: 'https://openai.com/api/pricing',
      fetched_at: created_at,
      recorded_at: opts.recorded_at?.toISOString() ?? created_at,
    })
    return id
  }
}

/** A webhook sender that answers `status` and keeps each request. */
export function webhookRecorder(status = 200) {
  const sent: WebhookRequest[] = []
  const send = async (request: WebhookRequest) => {
    sent.push(request)
    return status >= 200 && status < 300
      ? { ok: true as const, status }
      : { ok: false as const, status, error: `HTTP ${status}` }
  }
  return { sent, send }
}
