// NuxtHub's KV as a CacheStore, for the scheduled-drain markers (events.ts),
// the judge's trigger and spend ledger (judge-trigger.ts).

export const kvStore: CacheStore = {
  get: (key) => kv.getItem(key),
  set: (key, value, opts) => kv.setItem(key, value as never, opts),
}
