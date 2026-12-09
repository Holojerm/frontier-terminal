<script setup lang="ts">
import type { ClaimView } from '../../../shared/utils/thesis-types'

defineProps<{ claim: ClaimView }>()
</script>

<template>
  <TerminalCard :id="`claim-${claim.n}`" :level="2">
    <template #title>
      <span class="text-base"><span class="text-muted">{{ claim.n }}.</span> {{ claim.text }}</span>
    </template>
    <template #meta>
      <ThesisStatusBadge :status="claim.status" />
      <span v-if="claim.status_since">
        since
        <TerminalStamp :at="claim.status_since" />
      </span>
    </template>

    <p class="text-sm text-default">{{ claim.reason }}</p>

    <!-- A measured claim with a reading states its evidence beside the reading on a phone
         (ThesisClaimMeasured), behind a control. -->
    <TerminalFacts
      :items="[
        { key: 'kill', label: 'Kill condition', value: claim.kill_condition },
        {
          key: 'signal',
          label: 'Evidence',
          value: claim.signal_label,
          class: claim.signal_kind === 'measured' && claim.latest ? 'max-sm:hidden' : undefined,
        },
      ]"
      :cols="2"
    />

    <p v-if="claim.data.length" class="flex flex-wrap gap-x-4 text-sm">
      <span class="py-1.5 text-muted">Data:</span>
      <NuxtLink
        v-for="l in claim.data"
        :key="l.to"
        :to="l.to"
        class="py-1.5 text-default underline underline-offset-2 hover:text-highlighted"
        >{{ l.label }}</NuxtLink
      >
    </p>

    <ThesisClaimMeasured v-if="claim.signal_kind === 'measured'" :claim="claim" />
    <ThesisClaimJudged v-else :claim="claim" />

    <ThesisEarlyRead v-if="claim.early_read" :read="claim.early_read" />
  </TerminalCard>
</template>
