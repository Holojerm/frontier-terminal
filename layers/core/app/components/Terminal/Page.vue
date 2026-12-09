<script setup lang="ts">
// Every page's header and its one failure state (DESIGN.md › Terminal primitives).
// The as-of stamp is the payload's own; the error alert never shows a stale number.
// A panel drawn from a route's last good payload (shared/utils/stale-payload.ts) is
// older than that stamp, so the page says from when.
// A data page (not `narrow`) ends with a link to the data license. The license split is
// stated on /license and once on /data, nowhere else.

const stamps = useStamps()
const stale = useStalePayloads()
const staleSince = computed(() => oldestAsOf(stale.value))

withDefaults(
  defineProps<{
    title?: string
    lede?: string
    asOf?: string | null
    back?: { label: string; to: string }
    error?: boolean
    errorTitle?: string
    errorBody?: string
    /** A prose page: cap the column at reading width. */
    narrow?: boolean
    /** The page has time-series charts: show the one date range they share (`?range=`). */
    range?: boolean
    /** The page's section on /data's Methods tab (`method-<route>`), linked beside the stamp. */
    method?: string
  }>(),
  {
    title: undefined,
    lede: undefined,
    asOf: null,
    back: undefined,
    method: undefined,
    errorTitle: 'Part of this page didn’t load',
    errorBody: 'One of our data requests failed. We show the panels that loaded.',
  },
)
</script>

<template>
  <div class="space-y-6" :class="narrow ? 'max-w-3xl' : undefined">
    <header class="space-y-2">
      <UButton
        v-if="back"
        :to="back.to"
        variant="link"
        color="neutral"
        size="sm"
        icon="i-lucide-arrow-left"
        class="px-0 text-muted"
      >
        {{ back.label }}
      </UButton>
      <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h1 class="min-w-0 text-2xl text-highlighted">
          <slot name="title">{{ title }}</slot>
        </h1>
        <p v-if="asOf || method" class="text-xs text-muted">
          <template v-if="asOf">
            as of
            <time :datetime="asOf" :title="exactStamp(asOf)">{{ stamps.absolute(asOf) }}</time>
          </template>
          <template v-if="asOf && method"> · </template>
          <NuxtLink
            v-if="method"
            :to="methodPath(method)"
            class="py-1.5 underline underline-offset-2 hover:text-default"
            >How it’s computed</NuxtLink
          >
        </p>
      </div>
      <p v-if="lede || $slots.lede" class="max-w-3xl text-sm text-muted">
        <slot name="lede">{{ lede }}</slot>
      </p>
      <div v-if="range" class="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>Charts show</span>
        <TerminalRangePicker />
      </div>
      <slot name="header" />
    </header>

    <UAlert
      v-if="error"
      color="error"
      variant="soft"
      icon="i-lucide-database-zap"
      :title="errorTitle"
      :description="errorBody"
    />

    <UAlert
      v-if="stale.length > 0"
      color="warning"
      variant="soft"
      icon="i-lucide-history"
      :title="
        staleSince
          ? `Part of this page is from ${stamps.absolute(staleSince)}`
          : 'Part of this page is from an earlier check'
      "
      description="Our database didn’t answer, so some panels show the last copy we had. Reload for the newest."
    />

    <slot />

    <p v-if="!narrow" class="max-w-3xl text-xs text-muted">
      <NuxtLink to="/license" class="py-1.5 text-primary underline underline-offset-2"
        >How you can reuse this data</NuxtLink
      >.
    </p>
  </div>
</template>
