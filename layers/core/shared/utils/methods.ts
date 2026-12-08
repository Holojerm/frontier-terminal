// Every figure's method lives in one place, the Methods tab on /data, under one anchor
// per page. Panels link there instead of carrying the prose.

/** The anchor on /data for one page's methods: `method-<route>`. */
export const methodAnchor = (route: string): string => `method-${route}`

/** The link to one page's methods on /data. */
export const methodPath = (route: string): string => `/data#${methodAnchor(route)}`
