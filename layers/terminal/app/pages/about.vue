<script setup lang="ts">
import manifest from '~~/fleet.json'

definePageMeta({
  publicPage: {
    changefreq: 'monthly',
    priority: '0.5',
    title: 'About',
    summary:
      'What Frontier Terminal tracks, who runs it, the provenance rule every number follows, privacy, and where the code lives. How each figure is computed, data latency and the corrections log are on /data.',
  },
})

const config = useRuntimeConfig()
const repo = manifest.links.github

// `pick`: the rest of the coverage report (every source with its caveat and
// terms) was 200KB of payload this page never renders.
const { data: coverage } = await useFetch<CoverageData>('/api/coverage', { pick: ['as_of'] })

useSeo({
  title: 'About',
  description:
    'What Frontier Terminal tracks, who runs it, the provenance rule behind every number, and how we handle privacy.',
  dateModified: coverage.value?.as_of,
})
</script>

<template>
  <TerminalPage title="About" :lede="config.public.appDescription" narrow>
    <TerminalPanel id="what" title="What this is">
      <div class="max-w-2xl space-y-3 text-default">
        <p>
          A free, public, read-only terminal of fundamentals on the frontier AI labs, for analysts
          who cover AI infrastructure. We track OpenAI, Anthropic, Google, xAI, Meta, Mistral,
          DeepSeek, Alibaba, and Moonshot AI.
        </p>
        <p>
          For each lab we follow API prices, hiring (including the roles that build data centers and
          power), SEC filings and disclosed revenue. We follow OpenRouter demand share and the spend
          share it implies at list price. We also follow status-page incidents, response times, and
          misalignment disclosures.
        </p>
        <p>
          Around the labs we follow the public companies tied to them. That covers hyperscaler capex
          and backlog, who sells to and funds whom, chip and power suppliers, and GPU rental prices.
          Claims vs filings scores press reports of lab revenue and deals against the filings that
          came later.
        </p>
        <p>
          Most of these labs are still private, so hiring, prices, and usage are the best data there
          is on them. We check EDGAR for each lab’s first public filing.
        </p>
        <p>
          Anthropic has filed an S-1 and its final prospectus, and its revenue panel reads from
          them. A lab that hasn’t filed shows “{{ EMPTY.noneFiled }}” instead of a run-rate from the
          press.
        </p>
        <p>
          We check every source on a schedule, keep a copy of each page we read, and record what
          changed since the last check. Pages show what each source says now and what has changed.
          An alert only ever describes those recorded changes.
        </p>
        <p>
          Theses sit on top of the data. Each one is a short argument about a company, with the
          claims it rests on and the numbers that would break them. They’re Jeremy’s, and each shows
          his position.
        </p>
      </div>
    </TerminalPanel>

    <TerminalPanel id="author" title="Who runs it">
      <div class="max-w-2xl space-y-3 text-default">
        <p>
          Built and run by
          <a
            href="https://linkedin.com/in/jeremy-ettlinger"
            target="_blank"
            rel="noopener noreferrer"
            class="text-primary underline underline-offset-2"
            >Jeremy Ettlinger</a
          >, a software engineer in New York who builds data platforms for institutional finance,
          previously at FactSet. Frontier Terminal is an independent project. It isn’t affiliated
          with any lab, bank, or employer, and no one pays for it.
        </p>
        <p class="text-sm text-muted">
          Jeremy follows a written trading policy. Each thesis shows his position. He doesn’t trade
          a covered company within 48 hours after a notable or critical alert on it. He holds
          positions at least 30 days.
        </p>
        <p class="text-sm text-muted">
          He doesn’t trade against a published thesis before revising it, and doesn’t take IPO
          allocations in a covered company. The full policy is available on request. Write to
          <a
            href="mailto:contact@frontierterm.com"
            class="text-primary underline underline-offset-2"
            >contact@frontierterm.com</a
          >.
        </p>
      </div>
    </TerminalPanel>

    <TerminalPanel id="provenance" title="The provenance rule">
      <div class="max-w-2xl space-y-3 text-default">
        <p>
          Every number links to the page we read it from and shows when we read it. Times are in New
          York time, and the settings menu switches them to your own zone, UTC or any other. If we
          can’t fetch it again, we don’t store it.
        </p>
        <p>
          When a source publishes no figure, the page says so. Meta has no public hiring feed, and
          neither Meta nor Alibaba publishes its incident history.
        </p>
        <p>
          OpenRouter’s price list is a third party’s copy of vendor prices, so we only use it as a
          cross-check. Its usage rankings are one aggregator’s traffic, so we don’t treat them as
          market share.
        </p>
        <p>
          We check sources every 5 minutes to 6 hours.
          <NuxtLink to="/data?tab=methods" class="text-primary underline underline-offset-2"
            >How each figure is computed</NuxtLink
          >, the
          <NuxtLink to="/data#latency" class="text-primary underline underline-offset-2"
            >check schedule</NuxtLink
          >
          and
          <NuxtLink to="/data#corrections" class="text-primary underline underline-offset-2"
            >every correction</NuxtLink
          >
          are on the Data page.
        </p>
      </div>
    </TerminalPanel>

    <TerminalPanel id="privacy" title="Privacy">
      <div class="max-w-2xl space-y-3 text-default">
        <p>
          There are no accounts, no ads and no cookies of ours. Cloudflare serves the site. It keeps
          standard request logs and counts visits without cookies. PostHog counts them too, also
          without cookies (see
          <a href="#analytics" class="text-primary underline underline-offset-2">Analytics</a>).
        </p>
        <p>
          If you subscribe to the weekly digest, we store your email address, when you signed up,
          and the page you signed up from. We use them to send the digest and for nothing else. We
          don’t sell or share them.
        </p>
        <p>
          Resend, our mail provider, sends the emails and sees the address and the message. An
          address that never confirms is deleted after 30 days.
        </p>
        <p>
          The unsubscribe link in every digest stops the mail. We keep the address, marked as
          unsubscribed, so it isn’t added again by mistake. To have it deleted, write to
          <a
            href="mailto:contact@frontierterm.com"
            class="text-primary underline underline-offset-2"
            >contact@frontierterm.com</a
          >.
        </p>
      </div>
    </TerminalPanel>

    <TerminalPanel id="analytics" title="Analytics">
      <div class="max-w-2xl space-y-3 text-sm text-default">
        <p>
          We use PostHog to see which pages people read. It records page views, clicks and errors.
          It stores nothing in your browser, so no cookie and nothing in local storage.
        </p>
        <p>
          It counts visitors with a hash that changes every day, so it can’t follow you from one day
          to the next. PostHog also uses your IP address to estimate your location. We don’t record
          your screen, and there’s no account or email to tie any of it to you.
        </p>
        <p>
          Calls to the MCP server go to PostHog too: which tool, its arguments, and the client’s
          name. So do the optional <span class="font-mono">context</span> an agent gives for the
          call, and which of our pages its address was copied from.
        </p>
        <p>
          A direct caller is counted with the same daily hash. A call relayed through Claude arrives
          from Anthropic’s servers, so it counts only as a call. Neither records the IP address.
        </p>
        <p>
          When ChatGPT loads one of our pages to answer a question, we send PostHog the page’s path,
          whether it loaded, and the network the request came from. We don’t see who asked.
        </p>
        <p>
          The tokens in digest links are removed before anything reaches PostHog. Cloudflare Web
          Analytics also counts page loads, without a cookie.
        </p>
      </div>
    </TerminalPanel>

    <TerminalPanel id="disclaimer" title="Not investment advice">
      <p class="max-w-2xl text-sm text-default">
        This isn’t investment advice. We report what public sources say and when they said it.
        Nothing here is personalized or a solicitation. Judged alerts are a model’s reading of the
        changes we record, and they’re labeled that way.
      </p>
    </TerminalPanel>

    <TerminalPanel id="code" title="Code and data">
      <ul class="space-y-1 text-sm">
        <li>
          <a
            :href="repo"
            target="_blank"
            rel="noopener noreferrer"
            class="text-primary underline underline-offset-2"
          >
            Source on GitHub
          </a>
          <span class="text-muted"> (MIT). Every source and parser is in the repo.</span>
        </li>
        <li>
          <NuxtLink to="/data" class="text-primary underline underline-offset-2"
            >Bulk exports</NuxtLink
          >
          <span class="text-muted"> of every table, as CSV or JSON.</span>
        </li>
        <li>
          <NuxtLink to="/license" class="text-primary underline underline-offset-2"
            >License</NuxtLink
          >
          <span class="text-muted"> for our data, and the attribution line.</span>
        </li>
        <li>
          <TerminalFileLink
            to="/alerts.xml"
            label="Atom feed"
            class="text-primary underline underline-offset-2"
          />
          <span class="text-muted"> of notable and critical alerts.</span>
        </li>
        <li>
          <NuxtLink to="/data#agents" class="text-primary underline underline-offset-2"
            >Connect an agent</NuxtLink
          >
          <span class="text-muted"> over MCP.</span>
        </li>
        <li>
          <NuxtLink to="/contact" class="text-primary underline underline-offset-2"
            >Contact</NuxtLink
          >
          <span class="text-muted"> for corrections, press and anything else.</span>
        </li>
      </ul>
    </TerminalPanel>
  </TerminalPage>
</template>
