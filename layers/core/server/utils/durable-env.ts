// What code running inside a Durable Object needs to know. Nitro's `$DurableObject`
// class runs this whole app inside the object, so a route meant only for an object
// checks where it is, and the bindings have to be put where the app looks for them.

type Runtime = { cloudflare?: { context?: unknown; env?: unknown } } | undefined

/**
 * Whether this request is running inside a Durable Object. Nitro's
 * `$DurableObject` hands its own request to the app with the object's state as
 * the Cloudflare context, where a Worker request has an ExecutionContext; only
 * the state has `storage`. Takes `event.req.runtime`.
 */
export function insideDurableObject(runtime: Runtime): boolean {
  const context = runtime?.cloudflare?.context
  return typeof context === 'object' && context !== null && 'storage' in context
}

/**
 * Nitro 3's `$DurableObject` hands the object's env only to the request; unlike the
 * Worker's own handlers it never sets `globalThis.__env__`, which NuxtHub's D1 client and
 * emitEvent() read. An object in an isolate that has served no Worker request then fails
 * with "DB binding not found". Copy it across.
 */
export function adoptDurableEnv(
  runtime: Runtime,
  target: { __env__?: unknown } = globalThis as { __env__?: unknown },
): void {
  const env = runtime?.cloudflare?.env
  if (env && insideDurableObject(runtime)) target.__env__ = env
}
