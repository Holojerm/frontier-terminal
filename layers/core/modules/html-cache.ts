// Puts the HTML cache (server/renderer/html-cache.ts) in front of Nuxt's renderer by
// taking its place as Nitro's `renderer.handler`; the wrapper reaches Nuxt's own
// handler through `#html-cache/nuxt-renderer`. On Nitro 3 the render:before and
// render:response hooks fire only under Nuxt's Nitro 2 compatibility layer, which
// Nuxt 6 removes.

import { addTypeTemplate, createResolver, defineNuxtModule } from 'nuxt/kit'

export default defineNuxtModule({
  meta: { name: 'html-cache' },
  setup(_, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    const wrapper = resolve('../server/renderer/html-cache')

    nuxt.hook('nitro:config', (config) => {
      const renderer = config.renderer || {}
      const nuxtRenderer = renderer.handler
      if (!nuxtRenderer) throw new Error('html-cache: Nuxt set no renderer.handler to wrap')
      config.virtual ||= {}
      config.virtual['#html-cache/nuxt-renderer'] =
        `export { default } from ${JSON.stringify(nuxtRenderer)}`
      config.renderer = { ...renderer, handler: wrapper }
    })

    addTypeTemplate(
      {
        filename: 'types/html-cache-renderer.d.ts',
        getContents: () =>
          [
            "declare module '#html-cache/nuxt-renderer' {",
            '  const renderer: { fetch(request: Request): Promise<Response> }',
            '  export default renderer',
            '}',
          ].join('\n'),
      },
      { nitro: true },
    )
  },
})
