<script setup lang="ts">
// The Methods tab on /data: one panel per page (`#method-<route>`), and under it one entry
// per published figure, with how it is computed, its window and its known gaps. Panels
// across the site link here instead of carrying the prose (method-pages.ts). A slot named
// after a route adds to its panel (the archive-reach tables under prices and hiring).

const subjects = METHOD_SUBJECTS.map((s) => ({
  ...s,
  pages: METHOD_PAGES.filter((p) => p.subject === s.id),
})).filter((s) => s.pages.length > 0)

const ROWS = [
  { key: 'how', label: 'How' },
  { key: 'window', label: 'Window' },
  { key: 'gaps', label: 'Gaps' },
] as const
</script>

<template>
  <div class="space-y-6">
    <nav aria-label="Methods by page" class="space-y-3 text-sm">
      <p class="max-w-3xl text-default">
        How each figure on the site is computed, the window it covers, and what it misses. Each page
        links its figures here.
      </p>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div v-for="s in subjects" :key="s.id" class="space-y-1">
          <p class="text-xs text-muted">{{ s.label }}</p>
          <ul class="space-y-1">
            <li v-for="p in s.pages" :key="p.route">
              <NuxtLink
                :to="`#${methodAnchor(p.route)}`"
                class="inline-block py-0.5 text-primary underline underline-offset-2"
                >{{ p.title }}</NuxtLink
              >
            </li>
          </ul>
        </div>
      </div>
    </nav>

    <TerminalPanel
      v-for="p in METHOD_PAGES"
      :id="methodAnchor(p.route)"
      :key="p.route"
      :title="p.title"
      :note="p.paths.join(' · ')"
      :more="{ label: p.title, to: p.to }"
      class="scroll-mt-24"
    >
      <div class="space-y-4">
        <section
          v-for="f in p.figures"
          :id="`${methodAnchor(p.route)}-${f.id}`"
          :key="f.id"
          :aria-labelledby="`${methodAnchor(p.route)}-${f.id}-heading`"
          class="max-w-3xl scroll-mt-24 space-y-1"
        >
          <h3 :id="`${methodAnchor(p.route)}-${f.id}-heading`" class="text-sm text-highlighted">
            {{ f.figure }}
          </h3>
          <dl class="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[4.5rem_1fr]">
            <template v-for="r in ROWS" :key="r.key">
              <template v-if="f[r.key]">
                <dt class="text-xs text-muted sm:pt-0.5">{{ r.label }}</dt>
                <dd class="whitespace-pre-line text-default">{{ f[r.key] }}</dd>
              </template>
            </template>
          </dl>
        </section>
        <slot :name="p.route" />
      </div>
    </TerminalPanel>
  </div>
</template>
