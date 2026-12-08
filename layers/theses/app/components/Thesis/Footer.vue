<script setup lang="ts">
// The thesis pages' notes. How a status is computed is on /data#method-theses; the API
// still carries the full caveat for agents.
import manifest from '~~/fleet.json'

const requestUrl = datasetRequestUrl(manifest.links.github)
</script>

<template>
  <TerminalPanel id="thesis-notes" title="Notes">
    <div class="max-w-2xl space-y-2 text-sm text-muted">
      <p>
        A research journal, not investment advice.
        <NuxtLink :to="methodPath('theses')" class="text-primary underline underline-offset-2"
          >How a status is computed</NuxtLink
        >.
      </p>
      <p>
        Testing a claim needs a public number.
        <a
          :href="requestUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="text-primary underline underline-offset-2"
          >Request a dataset</a
        >
        on GitHub.
      </p>
    </div>
  </TerminalPanel>
</template>
