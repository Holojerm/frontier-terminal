// Stored entity rows the thesis evaluations read, as the pipeline would write them.

export const RANKINGS_URL = 'https://openrouter.ai/api/v1/datasets/rankings-daily'
export const BOARD_URL = 'https://boards-api.greenhouse.io/v1/boards/anthropic/jobs'

/** An entity row builder whose rows were all read at `fetched_at`. */
export const entityMaker =
  (fetched_at: string) =>
  (
    source_id: string,
    entity_key: string,
    entity_type: string,
    provider: string,
    payload: Record<string, unknown>,
    source_url: string,
  ) => ({
    source_id,
    entity_key,
    entity_type,
    provider,
    content_hash: entity_key,
    payload: JSON.stringify(payload),
    snapshot_id: `snap-${source_id}`,
    first_seen_at: '2026-08-25T00:00:00Z',
    source_url,
    fetched_at,
  })
