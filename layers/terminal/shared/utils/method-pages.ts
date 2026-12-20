// The Methods tab on /data: how each published figure is computed, its window and its
// known gaps, one section per page (`/data#method-<route>`). Panels link here with
// methodPath() instead of carrying the prose. layers/terminal/test/data-page.test.ts fails
// when a product page has no section. The API's `method` and `caveat` fields still carry
// their own text for machine readers.

export type MethodSubject = 'labs' | 'companies' | 'infrastructure' | 'track-record'

export const METHOD_SUBJECTS: readonly { id: MethodSubject; label: string }[] = [
  { id: 'labs', label: 'The labs' },
  { id: 'companies', label: 'Companies' },
  { id: 'infrastructure', label: 'Infrastructure' },
  { id: 'track-record', label: 'Track record' },
]

export interface MethodFigure {
  /** Its anchor under the page's: `#method-<route>-<id>`. */
  id: string
  figure: string
  /** In `how`, `window` and `gaps`, a blank line (`\n\n`) starts a new paragraph. */
  how: string
  window?: string
  gaps?: string
}

export interface MethodPage {
  /** The page's first path segment, `home` for /. */
  route: string
  title: string
  subject: MethodSubject
  /** The paths it covers, as a reader sees them. */
  paths: string[]
  /** Where its link goes. */
  to: string
  figures: MethodFigure[]
}

export const METHOD_PAGES: readonly MethodPage[] = [
  // ── The labs ──────────────────────────────────────────────────────────────
  {
    route: 'home',
    title: 'Overview',
    subject: 'labs',
    paths: ['/'],
    to: '/',
    figures: [
      {
        id: 'readout',
        figure: 'The readout',
        how: 'One row per lab. Flagship $/Mtok is the flagship cell of the price matrix (Prices). SEC revenue is the newest filed period (Revenue), labeled as a segment or as the whole parent where the filer isn’t the lab.\n\nDemand share is the 7-day OpenRouter share (Demand). Open roles and their change come from the lab’s own board (Hiring). Incidents compare the last 30 days with the 30 before (Incidents).',
        gaps: 'A lab with no SEC filing shows none, never a press run-rate. A lab whose page names no flagship shows “Not mapped”.',
      },
      {
        id: 'around',
        figure: 'Around the labs',
        how: 'Four figures from other pages. The median error of press reports against later filings (Claims vs filings). How many listed companies a filing or a site ties to a lab (Who’s tied to whom). The median on-demand H100 price (GPU prices). A utilization reading.\n\nThe utilization reading is spot as a share of on-demand once 4 providers print a spot price. Until then it’s CoreWeave’s revenue against what its power bills at list price. Failing that, it’s OpenRouter’s average day against its busiest.',
      },
      {
        id: 'changes',
        figure: 'What changed',
        how: 'Alerts, minor changes, and a count of every change by source type in the window. A change is a difference between two checks of the same page, so changes start from the second check.',
      },
    ],
  },
  {
    route: 'labs',
    title: 'Lab pages and tear sheets',
    subject: 'labs',
    paths: ['/labs/<lab>', '/labs/<lab>/tear-sheet'],
    to: '/labs/openai',
    figures: [
      {
        id: 'sections',
        figure: 'Every section',
        how: 'A lab page and its tear sheet show the site’s datasets narrowed to one lab. Each is read the same way as on its own page, and its method is under that page’s heading here.\n\nThey cover prices, revenue, demand and spend, Ramp adoption, downloads, agent pull requests, hiring and pay, incidents, probes, disclosures, rate limits, power, and the listed companies tied to the lab.',
      },
      {
        id: 'parents',
        figure: 'The parents’ figures',
        how: 'The investor’s own figures from its newest 10-Q or 10-K. None of them is the lab’s. Microsoft accounts for OpenAI at hypothetical liquidation value and books dilution gains in the same line. Dividing by the stake doesn’t give OpenAI’s result.\n\nAmazon’s marks follow observable prices. The 12% is a cap and isn’t its stake. None of it is Anthropic’s valuation.',
      },
      {
        id: 'power',
        figure: 'Power',
        how: 'Epoch AI’s estimate of the sites that name the lab as a confident or likely user (Power). A shared site counts in full for each lab.',
        gaps: 'A site still being built reads 0 MW. A lab Epoch names only as a speculative user has no site counted.',
      },
      {
        id: 'tear-sheet',
        figure: 'The tear sheet',
        how: 'One printable page per lab, built from the lab page’s own data. Each figure carries a numbered source with its URL and fetch time. A figure with no value prints why. Probes show the newest complete UTC day.',
      },
      {
        id: 'calls',
        figure: 'Listed companies’ hiring and call guidance',
        how: 'The job boards and earnings-call guidance of the listed companies tied to the lab, read as on Hiring and Claims vs filings.',
      },
    ],
  },
  {
    route: 'compare',
    title: 'Compare',
    subject: 'labs',
    paths: ['/compare/<lab>-vs-<lab>'],
    to: '/compare/openai-vs-anthropic',
    figures: [
      {
        id: 'sections',
        figure: 'Every row',
        how: 'One row per measure, each read as on its own page. Listed companies tied to each lab and to both follow Who’s tied to whom. SEC revenue, the revenue reports scored against it and the deal sizes a later filing checked follow Revenue and Claims vs filings.\n\nOpenRouter demand share and the Ramp AI Index follow Demand. The flagship price follows API prices. The newest model’s Epoch capability score, the best of a same-day release, follows Releases. Open roles follow Hiring.\n\nStatus-page incidents, data-center power and the probes rate limited or failed, with working-hours speed against night, follow Incidents and Power. Capability, probes and press reports are the lab page’s own figures. A row neither lab has a source for is left out and named under the table.',
      },
      {
        id: 'lead',
        figure: 'Which lab leads',
        how: 'A word beside the figure: higher, more, fewer, or cheaper when the flagship is no dearer on input or output and cheaper on one. Revenue is marked only when both are the lab’s own figure for periods of the same length.',
        gaps: 'Listed companies, press reports and probe speeds are never marked: a tie is what a source names, and each lab reasons for as long as it chooses.',
      },
      {
        id: 'buildout',
        figure: 'Infrastructure roles',
        how: 'Open roles in departments labeled Data Center, Infrastructure, Facilities, Energy, Construction, Compute, Hardware, Supercompute or Physical Infra, without “Software”.',
        gaps: 'A board with no department by those names reads “Not labeled”. It may still be hiring for them.',
      },
    ],
  },
  {
    route: 'prices',
    title: 'API prices',
    subject: 'labs',
    paths: ['/prices', '/prices/<sku>'],
    to: '/prices',
    figures: [
      {
        id: 'matrix',
        figure: 'Like-for-like matrix',
        how: 'Each vendor’s page names its flagship, balanced and economy models. We map each to a SKU by hand and quote the sentence that names it. The cell shows that SKU’s standard-tier list price per million input and output tokens. Batch, long-context, promo-window and cached-only prices are in the full catalog.',
        gaps: 'A lab whose page doesn’t say which model it recommends for a class shows “Not mapped” in that cell. We don’t pick one for it. When the quoted sentence leaves the vendor’s page, the cell is marked under review until we read the page again.',
      },
      {
        id: 'catalog',
        figure: 'Full catalog',
        how: 'Every SKU on each vendor’s model catalog and price list, as the page states it. A SKU listed with no price is catalog-only. One that leaves the page is marked delisted. The change beside a price is against the previous price we read for that SKU.',
        window: 'Model catalogs are read every 5 minutes and price lists every 30.',
        gaps: 'OpenAI’s catalog page lists no prices. OpenRouter’s copy of vendor prices is a third party’s, so we use it only as a cross-check.',
      },
      {
        id: 'history',
        figure: 'Price history before our first read',
        how: 'Each SKU’s history starts at our first read of its pricing page. Before that it comes from the Internet Archive’s copies of the same page, read back with a parser for each era of the page.\n\nThose rows are marked archived on the SKU’s page and in archived_prices. Their date is when the Archive saw the page. We read the copies later.',
        gaps: 'A stretch with no readable copy is a gap. The table below lists each lab’s gaps. The like-for-like matrix uses live reads only.',
      },
    ],
  },
  {
    route: 'revenue',
    title: 'Revenue',
    subject: 'labs',
    paths: ['/revenue'],
    to: '/revenue',
    figures: [
      {
        id: 'filed',
        figure: 'Disclosed revenue',
        how: 'Revenue from XBRL (the SEC’s tagged financial data) in each company’s own filings. Each period counts once, from the newest filing that reports it. A value a later filing restates stays on record, marked superseded.\n\nA lab that files for itself is an issuer. A public parent that consolidates a lab is labeled parent, and its figure is the parent’s, never the lab’s. Where the lab sits inside one segment (Google inside Alphabet’s Google Cloud), the figure is that segment’s and is labeled so.',
        window:
          'EDGAR is checked every 30 minutes. Segment revenue is read from each 10-Q and 10-K every 6 hours.',
        gaps: 'Most labs file nothing. Their row says so instead of showing a press run-rate.',
      },
      {
        id: 'first-filing',
        figure: 'A lab’s first filing',
        how: 'Two full-text searches look for S-1s that mention Anthropic or OpenAI. When one comes from a company whose name matches the lab, we read its CIK (the SEC’s company ID) from the filing. We raise a critical alert and track its filings and XBRL from the next check on.',
        gaps: 'A confidential draft registration isn’t on EDGAR until the company makes it public.',
      },
      {
        id: 'prospectus',
        figure: 'Registration-statement detail',
        how: 'The statement of operations, commitments, customer concentration, share counts and risk-factor headings, read from the printed tables in a lab’s S-1 and its amendments. Each column comes from the newest filing that reports it. Earlier versions stay in prospectus_statements.',
        gaps: 'An S-1 has no XBRL, so these figures are read from its printed tables. Interim figures in it are unaudited.',
      },
      {
        id: 'press',
        figure: 'Reported in the press',
        how: 'Revenue, valuations and funding as GDELT (a public index of news sites) headlines state them. A model labels the amount, and we keep it only when the amount and the lab’s name are in the headline as written. We never fetch the article.\n\nPress figures are never mixed with filed ones. Claims vs filings scores them against later filings.',
        gaps: 'GDELT doesn’t read Bloomberg, Reuters, the Wall Street Journal or the Financial Times, so a figure they break shows up when another outlet repeats it.',
      },
    ],
  },
  {
    route: 'rankings',
    title: 'Demand',
    subject: 'labs',
    paths: ['/rankings'],
    to: '/rankings',
    figures: [
      {
        id: 'share',
        figure: 'OpenRouter share',
        how: 'Tokens OpenRouter routed to each lab’s models, as a share of all tokens it routed. It’s one aggregator’s traffic, not market share. Direct API and enterprise volume never pass through OpenRouter. A share here measures a lab’s standing among developers who use an aggregator. It doesn’t measure revenue.',
        window:
          'The newest 7 days against the 7 before. OpenRouter’s rankings are read every 6 hours. Each read covers the trailing 30 completed UTC days, so a late revision shows up as a changed row.',
      },
      {
        id: 'spend',
        figure: 'Implied spend share',
        how: 'Tokens OpenRouter routed in the window times each vendor’s list price for the matched SKU. The rankings don’t split input from output, so each dollar figure is a range. The low end prices every token at the input price and the high end at the output price.\n\nThe share is of the labs we could price. Coverage is the share of each lab’s tokens that matched a priced SKU.',
        window: 'The same 7 days as the share.',
        gaps: 'We compute it from list prices. Nobody reported it, and it isn’t revenue. Models the catalog doesn’t list, and OpenRouter’s free-tier variants, count in tokens but not in dollars.',
      },
      {
        id: 'month',
        figure: 'This month so far, and its pace',
        how: 'Tokens and implied spend per lab since the 1st of the month. At this pace is the daily average of the days on record times the days in the month. It assumes the rest of the month runs the same. Spend is at today’s list prices, as a low–high range.',
        gaps: 'The pace starts once the month has enough days on record. A prior month with missing days isn’t compared.',
      },
      {
        id: 'series',
        figure: 'Series, weekly share, regions and top models',
        how: 'Four views of the same tokens. Tokens per UTC day stacked by lab. Each lab’s share per week. Tokens by where each lab is based (the US, China or the EU). Each lab’s most-routed models as a share of its own total.',
      },
      {
        id: 'ramp',
        figure: 'Enterprise adoption (Ramp)',
        how: 'The share of US businesses on Ramp that spent anything with the vendor in the month, by card or bill pay. It counts businesses and says nothing about how much they spent. It covers Ramp’s customers only.',
        window:
          'Monthly. Ramp restates past months between releases. We show the newest release, and each earlier one is in the export.',
        gaps: 'Google and Meta aren’t in Ramp’s vendor series.',
      },
      {
        id: 'downloads',
        figure: 'SDK and coding-agent downloads',
        how: 'Downloads of each lab’s official SDKs and coding agents on npm and PyPI. Every download counts, including CI and bots, so read the trend and not the level, and don’t read downloads as users.',
        window: 'The last 28 days against the 28 before, and every week on record.',
        gaps: 'Days when npm’s stats were down are left out, so a week with one is partial.',
      },
      {
        id: 'sdk-share',
        figure: 'SDK share by week',
        how: 'Each lab’s main SDK against the other tracked labs’ main SDKs on the same registry.',
        gaps: 'The openai package also calls other labs’ OpenAI-compatible APIs, so it overstates OpenAI.',
      },
      {
        id: 'sdk-adjusted',
        figure: 'SDK downloads against npm',
        how: 'npm downloads divided by the median of react, typescript, express, lodash and axios, each against its own June 2025 average. That cancels swings across all of npm.',
        gaps: 'It doesn’t cancel the growth AI coding brings to every package.',
      },
      {
        id: 'agent-prs',
        figure: 'Coding-agent pull requests',
        how: 'Public pull requests on GitHub that each coding agent opened, one trend per agent. Each agent leaves a different trace (a default-on footer users can turn off, a bot author, a branch name), so the counts can’t be read as shares of one market.',
        gaps: 'Public repositories only. Days before we started counting were counted later, from the pull requests that still existed then, and are marked retrospective.',
      },
      {
        id: 'stated',
        figure: 'Stated token volumes',
        how: 'Token volumes companies state in their own words, on their earnings calls and their own sites, quoted with the date and the source.',
        gaps: 'Each company counts tokens its own way, so the figures don’t compare across companies.',
      },
    ],
  },
  {
    route: 'hiring',
    title: 'Hiring',
    subject: 'labs',
    paths: ['/hiring'],
    to: '/hiring',
    figures: [
      {
        id: 'open-roles',
        figure: 'Open roles over time',
        how: 'Each lab’s own job board, read every hour. A day’s count is the board at the end of that UTC day, rebuilt by undoing the change log back from the current listing.',
        gaps: 'Meta has no public hiring feed. Google’s line starts in November 2026 and Mistral’s in November 2026. Since December 2026 xAI’s board mixes SpaceX and xAI roles, and the board doesn’t say which is which.\n\nThe xAI line breaks on December 3, 2026. Its roles moved from its own board to SpaceX’s under new job ids.',
      },
      {
        id: 'infrastructure',
        figure: 'Physical-infrastructure roles',
        how: 'Roles in data-center, facilities, energy, construction, compute and hardware departments, mapped by hand per board. A board with no such department shows none, which isn’t a count of zero hires.',
      },
      {
        id: 'departments',
        figure: 'Department mix',
        how: 'Open roles per department now against 30 days ago, or against the first day on record when that’s later.',
        gaps: 'Rows before we read a board’s departments show “(no department)”. Rows imported from before our first check are shown as they stand today.',
      },
      {
        id: 'archived',
        figure: 'Each lab since 2023',
        how: 'Open roles on the Internet Archive’s weekly copies of each lab’s board, then on our own daily reads of it. The dashed line marks our first read.\n\nA line breaks where a lab changed boards and across each gap in the table below. Google’s copies are DeepMind’s Greenhouse board, which doesn’t join with the careers feed we read live.\n\nAnthropic posted on Lever until spring 2024 and OpenAI on Greenhouse until March 2024. Mistral posted on Lever until July 2026. Each used other department names then. xAI’s copies from 2025 on mix SpaceX roles.',
        gaps: 'Meta’s careers site draws its listing with scripts and has no public board API, so it has no copies to read. The table below lists each lab’s gaps.',
      },
      {
        id: 'listed',
        figure: 'Listed companies’ hiring',
        how: 'Open roles on the job boards of the neoclouds, miners and chipmakers around the labs, read once a day. For Google we read its data-center roles only, so there is no total.',
        gaps: 'Companies whose boards we can’t read (their terms, robots.txt, or no public API) are listed with the reason.',
      },
      {
        id: 'pay',
        figure: 'Posted pay',
        how: 'The median midpoint of each posted US annual salary band, for all roles, research, and software engineering. Departments are mapped by hand per board, and sales is left out. Compare each cell with itself over time. Don’t compare one lab with another.',
        gaps: 'Bands are the ranges a lab posts. Offers can differ, and bands leave out equity, the larger part of pay at these labs. xAI and Mistral post no usable pay.',
      },
    ],
  },
  {
    route: 'releases',
    title: 'Releases',
    subject: 'labs',
    paths: ['/releases'],
    to: '/releases',
    figures: [
      {
        id: 'listings',
        figure: 'New listings',
        how: 'A SKU that appears on a vendor’s pricing page or catalog for the first time, with the price beside it that day. SKUs already listed at our first check of a page are left out.',
        window: 'Since our first check of each page.',
      },
      {
        id: 'capability',
        figure: 'Capability at release',
        how: 'Each model’s Epoch Capabilities Index (ECI) score against the closed frontier on its release day. The closed frontier is the highest score among closed-weight models released before it, from any developer. It counts models Epoch lists with API or hosted access.\n\nA release is ahead when its whole credible interval sits above that score, behind when it all sits below, and at it otherwise. The lag is the time since a closed model first scored at least as high, in days under 45 and in months after.',
        gaps: 'ECI is fitted from benchmark scores. It says nothing about use, cost or quality in production. Epoch refits the index when it adds benchmarks, so a past model’s score and lag can change.',
      },
      {
        id: 'cost',
        figure: 'Best score at each price',
        how: 'Each scored model is matched to the row its lab sells it under at the standard tier, by name within the lab and never across two version numbers. Its price is one number, 3 parts input to 1 part output, in dollars per million tokens.\n\nA model is on a line when it outscores every model at or under its price. Today’s line counts the models a lab still lists. The earlier line counts the models released by the same day a year before.',
        gaps: 'Both lines use today’s list price, or the last one listed for a model since removed. What a model cost a year ago may have been different. A model with no price row, or with only an input price, is left out.',
      },
    ],
  },
  {
    route: 'incidents',
    title: 'Incidents',
    subject: 'labs',
    paths: ['/incidents'],
    to: '/incidents',
    figures: [
      {
        id: 'counts',
        figure: 'Incidents by lab',
        how: 'Status-page incidents in the vendor’s own words, counted by the vendor’s posted start time. A count is what the vendor chose to post. It isn’t an SLA. Duration is resolution minus start, as the feed states them.\n\nTime open is the time in the window with at least one incident open. Overlapping incidents count once, and an incident still open runs to our last read. Median length is over the window’s incidents with both times.\n\nImpact is put on one scale (minor, major or outage) from each vendor’s word. Statuspage’s none and minor, xAI’s info and Google’s low are minor. Major, disruption and Google’s medium are major. Critical, outage and Google’s high are outages. The vendor’s word is in the tooltip.',
        window:
          'The last 30 days against the 30 before, back from the last time we read each lab’s feed. The list covers 90 days. Status feeds are read every 15 minutes.',
        gaps: `Meta, Alibaba and Moonshot AI publish no feed we can read. Anthropic and DeepSeek publish no impact, so theirs reads “${EMPTY.notDisclosed}”. DeepSeek’s feed calls some incidents resolved without a resolution time, which add nothing to time open.\n\nGoogle’s feed is filtered to Gemini and Vertex AI. Mistral’s, DeepSeek’s and xAI’s feeds cover their other products too (Le Chat, DeepSeek’s chat app, Cursor under SpaceX’s status page). The prior window is partial until our checks cover all of it.`,
      },
      {
        id: 'surfaces',
        figure: 'API and apps',
        how: 'A lab’s incidents by the product group its status page files them under, for the three labs whose feeds name components.\n\nOpenAI’s page groups its components into APIs, ChatGPT and Codex. xAI prefixes each component with its group: Grok API, Grok, Grok Build or Grok Bot. DeepSeek names its API components “API Service”.\n\nAn incident counts in every group it names, so the rows add to more than the lab’s total. “No group named” holds the rest: incidents with no component, or only one in no group.',
        window: 'The lab’s own two 30-day windows.',
        gaps: 'Anthropic’s and Mistral’s feeds name no components, and Google’s is already filtered to Gemini and Vertex AI.\n\nOpenAI lists Login under both APIs and ChatGPT and its feed prints the name alone, so Login counts in neither. OpenAI’s groups are transcribed from its status page (2026-12-20), and a daily check flags a component the map lacks.',
      },
      {
        id: 'products',
        figure: 'Agent products',
        how: 'The incidents a lab filed under its always-on agent’s own status component: OpenAI’s Dots, and xAI’s Grok Bot with its parts, over the lab’s own windows. Most incidents name several components, so a count includes those the product shares with others.\n\nxAI’s feed names components on every incident. OpenAI’s JSON feed names none, so each incident takes its components from the page’s RSS feed by incident id. The RSS feed lists about three months of incidents where the JSON feed holds 25, so an incident we stored earlier keeps its impact and times and takes only its components from there.',
        window: 'The lab’s own two 30-day windows.',
        gaps: 'OpenAI’s incidents that started before late September 2026 carry no components: its RSS feed reached no further back when we first read it. A window that opens earlier is marked partial. Meta’s Muse and Anthropic’s Duet have no status component.',
      },
      {
        id: 'limits',
        figure: 'Published rate limits',
        how: 'The limits each lab publishes in its docs. We store a new reading only when a limit changes. They reflect tier design and abuse control as much as capacity, and they change in announced steps.',
        gaps: 'Google and Mistral publish no per-model limits. Anthropic’s history before our first read is from Internet Archive copies of the same page.',
      },
      {
        id: 'probes',
        figure: 'Measured strain (probes)',
        how: 'Once an hour we send each lab’s flagship model the same short request and time the streamed reply. The model is the one in the price matrix, at its newest point release. The request goes through OpenRouter, pinned to the lab’s own endpoint.\n\nTime to first token includes any reasoning. Tokens per second leaves reasoning tokens out. A day’s reading is the median of its working-hours probes against the median of its night probes, and the share of probes rate limited, errored or timed out.\n\nA window needs three good probes. Failures from our key or the router aren’t counted.',
        window:
          'The last 7 complete UTC days. Peak and off-peak hours are fixed per region: 15:00–21:00 against 03:00–09:00 UTC for the Americas, 08:00–14:00 against 00:00–06:00 for Europe, 02:00–08:00 against 16:00–22:00 for China.',
        gaps: 'One account, one router, one sample an hour, so it misses short bursts. It reads strain and doesn’t measure utilization, and we haven’t shown it predicts anything. Models that reason do so for as long as they choose, so compare a lab with its own history.\n\nDeepSeek isn’t probed (OpenRouter serves it only through other hosts), nor are Meta and Mistral (their models spend the output cap reasoning). Probes leave from one Cloudflare data center in eastern North America. Earlier ones are kept apart.',
      },
      {
        id: 'monthly',
        figure: 'Incidents per month',
        how: 'Each month counts the incidents that started in it. Before our first read of a lab’s status feed they come from the Internet Archive’s copies of it. After that they come from our own reads, and the chart marks where those begin.\n\nA feed lists only its newest incidents. A copy speaks for the stretch from the oldest start it lists to when the Archive took it. Our reads run from the oldest start they hold to the last read. An incident in both is counted once.',
        gaps: 'A month is drawn only where the copies or our reads reach all of it, so the current month isn’t drawn until it ends. A break in the line means missing data. It doesn’t mean zero incidents.\n\nNo uptime or durations come from copies. Mistral has no copies, so its months come from our reads alone. Archived incidents never reach the live windows or alerts.',
      },
    ],
  },
  {
    route: 'disclosures',
    title: 'Safety disclosures',
    subject: 'labs',
    paths: ['/disclosures'],
    to: '/disclosures',
    figures: [
      {
        id: 'reports',
        figure: 'Reports and notices',
        how: 'Each entry on a lab’s own misalignment-disclosure index, with its title and one-sentence observation as written. Dates are as printed on each report’s own page. A notice is an outside incident the lab posted about, linked to its update and never followed.',
        gaps: 'A count is what a lab chooses to disclose. It doesn’t show how often models misbehave, and it’s never a safety ranking. Only OpenAI publishes an index. We re-check the others every week and list why each has none.',
      },
      {
        id: 'median',
        figure: 'Days from discovery to publication',
        how: 'The median, over reports that print both dates, of the days from the discovery date a report prints to the date it was published. A report that prints no publication date uses the earliest date the index listed beside it in any copy we hold.\n\nWhere the discovery line carries a note or several dates, the first date counts. Where it reads “By” a date, that date counts and the days are a floor.',
        gaps: 'The index date moves when a report is revised.',
      },
    ],
  },
  // ── Companies ─────────────────────────────────────────────────────────────
  {
    route: 'exposure',
    title: 'Hyperscalers',
    subject: 'companies',
    paths: ['/exposure'],
    to: '/exposure',
    figures: [
      {
        id: 'capex',
        figure: 'Capex and backlog',
        how: 'Microsoft, Alphabet, Amazon, Meta and Oracle, quarterly from 2020, from the XBRL in each 10-Q and 10-K. Capex is cash spent on property and equipment. Backlog is remaining performance obligations at each quarter end, with the cloud figure where the filer tags one.\n\nA quarter no filing prints is the year-to-date figure less the one a quarter shorter, marked derived. Each period shows the newest filing’s value. A restated value stays on record.\n\nThe five-filer capex total is on /exposure and the home page. It counts each filer’s quarter in the calendar quarter it ends in, so Oracle’s quarter to Aug 31 counts with the others’ to Sep 30. It moves to a new quarter once all five have filed it.',
        window:
          'Filings are checked every 30 minutes. Fiscal years end June 30 (Microsoft), May 31 (Oracle) and December 31 (the rest).',
        gaps: 'Microsoft’s and Meta’s finance leases are a second line, never added to capex. Amazon’s capex is gross of the proceeds and incentives it reports apart. Meta tags no backlog.\n\nFrom 2026 Alphabet’s backlog also counts contracts of a year or less, so later quarters don’t compare with earlier ones. Each filer’s own limits are noted on its card.',
      },
      {
        id: 'labs',
        figure: 'Microsoft on OpenAI, Amazon on Anthropic',
        how: 'Every figure each filer tags on the lab, from the first filing that tags it. Before Amazon tagged Anthropic in its XBRL, its figures are read from the filing’s words, each quoting its sentence.',
        gaps: 'These are the filer’s numbers. They aren’t the lab’s results or valuation. Microsoft books its share of OpenAI’s results and dilution gains in one line, and it can lag a quarter.\n\nAmazon’s marks follow prices for its preferred stock. Where Amazon says “primarily”, the figure includes other companies. Alphabet’s Anthropic stake isn’t named in its filings.',
      },
    ],
  },
  {
    route: 'dependencies',
    title: 'Who’s tied to whom',
    subject: 'companies',
    paths: ['/dependencies'],
    to: '/dependencies',
    figures: [
      {
        id: 'graph',
        figure: 'The graph',
        how: 'A line is a number one company’s SEC filing puts on another, read from the filer’s XBRL. Buys from points at the supplier, funds points at the lab.\n\nA circle is sized by the company’s own filed figure, a cloud’s backlog or a lab’s obligations from its prospectus. Line width follows the first figure on the line, so compare widths only between lines with the same words.',
        window: 'Filings are checked every 30 minutes.',
        gaps: 'Filed figures only. Deals reported in the press aren’t drawn. Microsoft’s figure on OpenAI is its own equity-method line, and Amazon’s on Anthropic is its own marks. Neither is the lab’s result or valuation.\n\nBefore Amazon tagged Anthropic in its XBRL, its figures are read from the filing’s words, and “primarily” means other companies are included.',
      },
      {
        id: 'sizes',
        figure: 'Circle sizes',
        how: 'A cloud company’s contracts are its remaining performance obligations (backlog). A lab’s are the obligations its own filing states.',
        gaps: 'Microsoft tags commercial backlog and no Microsoft Cloud figure. Amazon’s is its total, mainly AWS. Oracle tags only its total. From 2026 Alphabet also counts contracts of a year or less, so later quarters don’t compare with earlier ones. Meta tags no backlog.',
      },
      {
        id: 'suppliers',
        figure: 'Chip and compute suppliers',
        how: 'One passage from a company’s own SEC filing per row, quoted. The first rows were read by hand. A model reads each new 10-Q, 10-K, 8-K, 20-F or 6-K. We keep a passage only where the quote and every figure in it are in the filing word for word.\n\nA passage a later filing of the same form no longer has is dropped. A share is the filing’s figure for one customer in its own period, and fiscal years differ.',
        gaps: 'A customer a filing doesn’t name stays unnamed. Exhibits to an 8-K or 6-K are read by hand only. Suppliers that don’t file with the SEC (memory makers and foundries listed only in Korea, Taiwan or Japan) aren’t read. A deal known only from a press report isn’t listed.',
      },
      {
        id: 'listed',
        figure: 'Listed companies',
        how: 'One row per listed company that the graph, the suppliers table, the power table or the hardware prints name. Each tie is what a filing or a cited page says. The tables measure different things, so the rows aren’t ranked, and a row isn’t a view on the stock.',
      },
      {
        id: 'not-drawn',
        figure: 'What isn’t drawn',
        how: 'A line needs a filing that names the other company. Lines and sizes no filing we read gives are listed with the reason.',
        gaps: 'Alphabet’s Anthropic stake isn’t in its filings (EDGAR full-text search, checked 2026-11-04). Its 10-Q describes an investment in one private company without naming it, and we don’t attach that to Anthropic.',
      },
    ],
  },
  {
    route: 'filings',
    title: 'Filings',
    subject: 'companies',
    paths: ['/filings/<accession>'],
    to: '/revenue',
    figures: [
      {
        id: 'periods',
        figure: 'Reported revenue per filing',
        how: 'Every period one filing reported, newest first, from its XBRL or, for an S-1, its printed statement of operations. A value a later filing restates is marked. The page says whether the filer is the lab, a parent that consolidates it, or a parent that reports it as a segment.',
        gaps: 'xAI’s figure is all of SpaceX, its parent since the 2025 merger. Google’s is the Google Cloud segment, which also holds Workspace and GCP. Anthropic’s S-1 of 2026-10-26 tags no financial XBRL, and its interim columns are unaudited.',
      },
    ],
  },
  {
    route: 'credit',
    title: 'Credit',
    subject: 'companies',
    paths: ['/credit'],
    to: '/credit',
    figures: [
      {
        id: 'spreads',
        figure: 'New-issue spreads',
        how: 'The spread over Treasuries at 5 and 10 years that each pricing term sheet or 8-K states, the day the deal priced, with the ratings printed on it. A company’s row reads its newest deal with a spread, so a newer euro or floating-rate deal doesn’t blank it.\n\nA deal sold to institutions with no term sheet is approximated as its coupon less the Treasury yield, marked ≈. The market line is the monthly median 5-year spread by rating across every issuer’s term sheets, in months with five deals or more.\n\nThe curve chart draws a company’s last three deals that priced two or more US dollar maturities, each tranche at its years to maturity.',
        window:
          'Deals since 2018. The reader works back a few dozen filings an hour, so older months fill in over the first days.',
        gaps: 'Where the bonds trade now, and credit default swaps, come from licensed data we don’t publish. Convertible notes have no spread, so they are under Money raised. Private campus debt (Meta’s Hyperion, the Stargate sites) has no SEC filing.',
      },
      {
        id: 'raises',
        figure: 'Money raised',
        how: 'Every raise a company’s 8-K (items 2.03 and 3.02) or prospectus supplement (424B2 to 424B7) reports. That covers straight and convertible notes, mandatory convertibles, preferred, shares with any warrants, private sales, at-the-market programs and loans.\n\nWe find the filings in the company’s EDGAR list, so a raise is read with or without a press release. Notes that price and later close count once. A loan is what the lenders committed, and a program is the most it may sell, so neither counts as money sold.',
        window:
          'Filings since 2024. The reader works through a few each hour, newest first, so older ones fill in over the first days.',
        gaps: 'A filing the reader can’t size is listed as unread, never guessed. Raises outside SEC filings (private credit, the campus vehicles’ own debt) aren’t here.',
      },
      {
        id: 'raise-checks',
        figure: 'The cash-flow check',
        how: 'Each 10-Q, 10-K and 20-F’s cash-flow statement says what the company borrowed and raised in shares. We set that beside the raises read for those months and flag a gap either way over $250 million and a fifth of the total. The same reports give shares sold at the market.',
        window:
          'Each fiscal year since 2024 and the latest year to date, from the newest report that states it.',
        gaps: 'A statement counts loans when drawn, so a facility drawn that year widens the gap. Nebius files no quarterly XBRL, so its check is yearly. Private rounds come from Form D notices, which give no valuation.',
      },
      {
        id: 'campus-vehicles',
        figure: 'The campus vehicles’ notes',
        how: 'Some campuses are funded by a vehicle that sells its own notes and files nothing. Another company’s filing names the vehicle, its campus and its tenant, and we quote it.\n\nFunds that hold the notes report them each quarter on Form N-PORT, with the price they marked them at. We read up to 12 funds a quarter and show the median price.',
        window: 'Fund reports filed in the 200 days before each daily search.',
        gaps: 'A fund’s price is its own valuation. No trade sets it. Only vehicles a filing names are read, and bank loans to a vehicle rarely reach a fund’s report.',
      },
      {
        id: 'off-balance',
        figure: 'Off the balance sheet',
        how: 'What each company has signed for but keeps off its balance sheet, as its own 10-Q, 10-K or 20-F states it. That covers leases not yet started, leases signed for others, guarantees, residual value guarantees, backstops, and the most it could lose in unconsolidated entities.\n\nEach figure is at the company’s own quarter end. They overlap, so we never add them up.',
        window: '10-Qs and 10-Ks back to 2024.',
        gaps: 'Guarantees and backstops are read only where the filing tags them in XBRL. A lease not yet started is also read from the filing’s words. What a campus vehicle owes is in no filing of its own. The notes funds hold are under the campus vehicles’ notes.',
      },
    ],
  },
  // ── Infrastructure ────────────────────────────────────────────────────────
  {
    route: 'compute',
    title: 'GPU prices',
    subject: 'infrastructure',
    paths: ['/compute'],
    to: '/compute',
    figures: [
      {
        id: 'gpu',
        figure: 'GPU rental prices',
        how: 'On-demand list price per GPU-hour from each provider’s own page, the instance price over its GPU count. Each provider counts once, at the median of its rows. The figure is the median across providers. SXM, HGX and unlabeled rows count. PCIe and NVL rows are kept but not counted.',
        gaps: 'List prices only. Reserved terms, spot markets and negotiated contracts are lower. When we audited these sources, Vast.ai listed H100 SXM offers at about half the first-party median. A provider whose page failed today is named and left out, never carried forward.',
      },
      {
        id: 'spot',
        figure: 'Spot against on-demand',
        how: 'The same instance’s spot price over its on-demand price, on the same page. Spot capacity can be taken back at short notice, so it sells for less. When spare capacity runs short, the spot price moves toward on-demand.',
        gaps: 'Each provider sets its own spot price, and some rarely change it. Each provider is shown alone until 4 publish a spot price for the same GPU.',
      },
      {
        id: 'history',
        figure: 'Prices over time',
        how: 'A point per day a page changed. An unchanged page keeps its last price.\n\nBefore our live reads, one Internet Archive copy a week, counted the same way. A week’s median uses each provider’s newest copy in that week or the 90 days before. Archived dates are when the Archive saw the page.',
        gaps: 'The median moves when a provider joins or a page fails, noted under the chart. The archived weekly median and the live median count different providers, so the point where live reads start is marked on the chart. A break in a line means missing data.',
      },
      {
        id: 'implied-load',
        figure: 'Implied load on Google’s fleet',
        how: 'Alphabet’s stated tokens per minute through its own model APIs, divided by each MLPerf benchmark model’s tokens per second per H100-equivalent. The result is a share of Epoch AI’s estimate of Google’s fleet.\n\nThe low end pairs the fastest result with the top of Epoch’s range, the high end the slowest with the bottom.',
        gaps: 'Each row assumes one model served every token, which never holds. Alphabet counts input and output tokens, the benchmark output only. Google serves on its own TPUs, and the benchmarks ran on other accelerators. Epoch’s estimate is for year end, and the fleet also trains models.\n\nIt bounds a model size and isn’t a utilization estimate. Above 100%, Google’s average token can’t be running at that model’s size. Results on an accelerator Epoch gives no H100-equivalent rating are left out.',
      },
      {
        id: 'demand-shape',
        figure: 'Demand shape',
        how: 'OpenRouter’s average day against its busiest day in the window. A fleet sized for its busiest day can’t run fuller than this on average.',
        gaps: 'One aggregator’s traffic, and a daily total hides the busiest hour, so the real ceiling is lower. Needs at least 7 days.',
      },
      {
        id: 'benchmark-rounds',
        figure: 'Benchmark speed, round over round',
        how: 'MLPerf Inference, Datacenter, Closed division, Server scenario: the fastest result per chip, benchmark and accelerator count, divided by the accelerators. Rounds are compared at the same accelerator count. MLPerf’s chip names are kept as printed (H200 SXM and NVL apart).',
        gaps: 'Mixed-chip systems, and accelerator counts in one round only, are left out. Results aren’t verified by MLCommons.',
      },
      {
        id: 'revenue-per-mw',
        figure: 'CoreWeave revenue per megawatt',
        how: 'Filed quarterly revenue over the average of the active power CoreWeave states at the quarter’s start and end. The floor sets that against what the same power would bill at CoreWeave’s on-demand list prices today, using Epoch’s average H100-equivalents per megawatt.',
        gaps: 'CoreWeave rounds active power in a sentence (“over 1.7 GW”). Most of its capacity sells on long contracts below list, and filings don’t separate contract discount from idle capacity.',
      },
      {
        id: 'frontier-scale',
        figure: 'Frontier scale against one GPU',
        how: 'Every figure is USD per H100-equivalent hour, using Epoch AI’s rating of each chip. A contract’s disclosed value is spread evenly over its term and divided by the H100-equivalents it covers. That is its GPUs where it gives a count, otherwise its megawatts at Epoch’s average per MW.\n\nCoreWeave is filed revenue per average active MW. Each is set against the on-demand median in the week it was announced.',
        gaps: 'A headline contract value isn’t a price per hour. It can include power, networking and services, “up to” depends on delivery, and capacity arrives in tranches. Newer chips fit more H100-equivalents into a megawatt than Epoch’s average. A contract is listed once its parties publish value, capacity and term.',
      },
    ],
  },
  {
    route: 'hardware',
    title: 'Chips & servers',
    subject: 'infrastructure',
    paths: ['/hardware'],
    to: '/hardware',
    figures: [
      {
        id: 'prints',
        figure: 'Hardware prints',
        how: 'Monthly revenue of TSMC, the Taiwan server builders and their suppliers, from the Taiwan exchange’s open data and TSMC’s 6-Ks. Korea’s semiconductor exports, all chip codes, from Korea Customs Service for the first 10 days, 20 days and whole month.\n\nKorea’s HS 8542 integrated-circuit exports, a narrower code, from UN Comtrade, which publishes a month several months after it ends. Year-on-year change for HS 8542 is ours, from the values.\n\nEach figure is kept as first printed. A later, different figure for the same month is a new row. “Released” is when the source published a figure, or when our daily read first found it where the source states no time.',
        gaps: 'Taiwan history before our first read is held only for TSMC (since 2015) and Accton (since July 2023), so the other companies’ trend lines start at our first read. The exchange’s archive (MOPS) is closed to automated reading.\n\nKorea Customs Service figures for January to September 2026 carry no open licence mark, so we don’t show them. 2013 to 2025 comes from UN Comtrade.',
      },
      {
        id: 'suppliers',
        figure: 'Hardware suppliers',
        how: 'The suppliers table from Dependencies, kept to chip and hardware makers.',
      },
    ],
  },
  {
    route: 'power',
    title: 'Power',
    subject: 'infrastructure',
    paths: ['/power'],
    to: '/power',
    figures: [
      {
        id: 'sites',
        figure: 'Data-center power per lab',
        how: 'Epoch AI’s estimates (CC BY 4.0) for sites where Epoch names the lab a confident or likely user. A shared site counts in full for each lab, so the labs don’t add up to the total.',
        gaps: '80% of Epoch’s power estimates fall within a factor of 1.4, and coverage starts with sites operational in 2024 or later. Its data counts power already online, so a site still being built reads 0 MW, shown as planned. The site list shows the 25 largest first.',
      },
      {
        id: 'suppliers',
        figure: 'Who powers the lab sites',
        how: 'The utility, generator, equipment maker or host for each site, each read from a cited page (a filing, a regulator’s page or the company’s own). A row ties a company to a site and doesn’t say how much of its power it supplies.\n\nNew SEC filings naming a site are searched every day and read by a model. A row is kept only where the quote, company, site and any MW figure are in the filing word for word. Other pages are read by hand and re-read every week.',
        gaps: 'Sites in Europe, the Gulf or Asia, whose power companies don’t file with the SEC, wait for a hand read.',
      },
      {
        id: 'campus-debt',
        figure: 'Filed debt behind the sites',
        how: 'Notes a listed builder sold to fund a site’s campus, from its own SEC filings. ≈ is the coupon less the Treasury yield.',
        gaps: 'Most campus debt is private. Hyperion and the Stargate sites borrow through private bonds and bank loans with no SEC filing.',
      },
      {
        id: 'grid-load',
        figure: 'Grid load where the sites are',
        how: 'Average demand on each balancing authority that holds a lab site, from EIA-930, placed by the page that names the site’s grid or by its utility in EIA-861. The newest whole month against the same month a year before.',
        gaps: 'This is demand on the whole grid. It moves with weather, the economy and every other customer. A plant behind a site’s meter (the gas plant beside Meta Prometheus) serves it without the grid.\n\nA site no page places on a grid is left out. The small charts draw the last two years.',
      },
      {
        id: 'ercot',
        figure: 'Large loads on ERCOT',
        how: 'Large load ERCOT has approved to energize, and the sum of each one’s own monthly peak, from the newest monthly report that states the month.',
        gaps: 'The sum of each load’s own peak isn’t their combined draw at any one time.',
      },
    ],
  },
  // ── Track record ──────────────────────────────────────────────────────────
  {
    route: 'ground-truth',
    title: 'Claims vs filings',
    subject: 'track-record',
    paths: ['/ground-truth'],
    to: '/ground-truth',
    figures: [
      {
        id: 'revenue',
        figure: 'Press reports against filings',
        how: 'A headline that states a lab’s revenue counts when GDELT read it before the filing day. A report from the filing day or later repeats the filing and isn’t scored.\n\nOnly a headline that names its period is scored, because only it can miss. It names a year or month, a quarter or half by number (“Q3”, “first half”), or nine months. With no year, it means the latest such period over by its date.\n\nA quarter no filing prints is the year-to-date figure minus the earlier one, public from the later filing.\n\nA hit is within 5% of the filed figure, and a positive error means the press was high. The hit rate and the median error count these reports alone.\n\nA headline that names no period is listed apart. When it comes within 5% of a figure not yet public, its amount picked that figure, so it couldn’t miss. We show it and leave it out of the score.',
        gaps: 'Only a lab that files for itself is scored on revenue. A parent’s revenue isn’t the lab’s. GDELT’s time is the quarter hour it read the article. It misses Bloomberg, Reuters, the WSJ and the FT.\n\nStored before counts the reports we held before the filing day. The rest we read back from GDELT’s archive later.',
      },
      {
        id: 'deals',
        figure: 'Deal sizes against filings',
        how: 'A model labels a headline’s amount as a contract, an investment or a loan and names the other company. We keep it only when the amount, the lab and that company are in the headline.\n\nThe filed side is the other company’s own number, or the lab’s prospectus for its total commitments. A report of an amount added is held to the quarter it was published in. A report of a total is held to the first balance dated on or after it.\n\nA balance dated more than a quarter after the report doesn’t settle it. A report within 5% of a figure already filed repeats it and isn’t scored.\n\nOnly a report whose date picks its filed figure is scored, so a report can miss. Two kinds are matched by amount alone and listed apart, unscored.\n\nOne is a report of an amount added in a quarter that had already ended. The other is a total whose filer dates its last change before the report, as Microsoft does for its $13 billion in OpenAI.\n\nA deal with a supplier whose filings the dependencies page reads is held to the dollar figures those filings state for the lab. They settle only reports made after the filing. We keep a supplier’s figure from the newest filing that states it and don’t hold the first.',
        gaps: 'Amazon files the backlog left on its OpenAI contract, which falls as it delivers, so no headline is scored against it. Amazon files no dollar amount invested in Anthropic. A headline in euros isn’t scored against filings in dollars.\n\nBefore we labeled deal sizes, a headline was kept only when it used a revenue, valuation or funding word.',
      },
      {
        id: 'guidance',
        figure: 'Capex guidance against filings',
        how: 'The sentence in each earnings release (the 8-K’s exhibit 99.1) that names capital expenditures, says expect or anticipate, names a year and states an amount in billions. It’s compared with the capex the annual report files for that year.\n\nA range is met when the filed figure is inside it, a single figure within 5%. Meta’s filed figure adds finance-lease principal. Oracle’s year ends May 31.',
        window: 'Releases filed since 2024-01-01.',
        gaps: 'Amazon guides net capex and we read the gross line, so its figures are listed without a score. Microsoft gives guidance only on its call.',
      },
      {
        id: 'calls',
        figure: 'Earnings-call guidance against filings',
        how: 'What management guided, read from the company’s release, its transcript or remarks, or our machine transcript of its replay (AssemblyAI). Quotes are at most 25 words. It’s scored against the later 10-Q or 10-K for the same measure and period.\n\nA range is met when the filed figure is inside it, a single figure within 5% (half a point for a percentage). Error is the filed figure less the guided midpoint, over the midpoint. A dollar figure more than 60% from the filed total is treated as a different measure.',
        window:
          'Each call is read within the hour of its release or transcript. A period with no filing 150 days after it ends is marked unscored.',
        gaps: 'Segment, AI and non-GAAP figures are listed without a score. Foreign private issuers file 6-Ks with no XBRL. Some companies’ transcripts or replays can’t be read (403s, registration walls, terms), listed per company. Audio and transcripts are never published.',
      },
      {
        id: 'alerts',
        figure: 'Alerts against the press',
        how: 'The same comparison as the track record on Alerts: each notable or critical alert against the first article and the lab’s own post about it.',
        window: 'Alerts since 2026-09-08.',
      },
    ],
  },
  {
    route: 'signals',
    title: 'Signal tests',
    subject: 'track-record',
    paths: ['/signals'],
    to: '/signals',
    figures: [
      {
        id: 'scorecard',
        figure: 'Every series',
        how: 'Each series’ change in a period against the forward return of the stocks it should lead, less SPY. Returns run 1, 5, 20 and 60 trading days from the first session after the figure was public.\n\nAn event series is the mean abnormal return from the close before each event. Figures older than the price history are dropped, same-day figures count as one, and a source that restates is read as first released.\n\nThe p-value chart counts every held-out p in 20 equal ranges. If no series led anything, each range would hold about the same number of tests.',
        window:
          'A series in no wave holds out its newest third, recut on every run. A series in a wave keeps the cut from the day the wave was registered, and everything after is held out.\n\nA result needs 10 held-out periods, or 4 held-out event days, before it gets a number. The scorecard runs once a day after the US close.',
        gaps: 'Highlighted results clear 0.05 divided by every registered cell, with a result or not, with the same sign in sample. Most series are too short to clear it yet, so a miss doesn’t rule a series out.\n\nEach p is the latest of daily reads of a growing held-out sample. A test stopped at the first read under its bar would pass by chance more often than the bar says. Nothing here stops: a cell that held and no longer does reads as not holding.\n\nA retired series stays on the page, folded, keeps running and stays in the count. Prices are Databento daily closes, split-adjusted, without dividends, used for internal statistics only and never shown.',
      },
      {
        id: 'waves',
        figure: 'Registered waves',
        how: 'Each wave’s cells were written down before they were run, and each wave links the commit that registered them. A build fails if a registered cell is changed or removed.\n\nA cell holds when its held-out result clears 0.05 divided by the number of cells the wave registered, with the sign the wave predicted and the same sign in sample.\n\nThe all-tests bar divides 0.05 by every registered cell on the page, retired series included. For a pooled cell, events are signed, averaged per calendar quarter and tested across quarters, with a placebo that draws every event’s sign at random.',
        gaps: 'Each wave’s note gives its limits. With 10 to 13 held-out periods, a correlation has to reach about 0.8 to hold. Ramp counts each month only as its first release put it, from 2026-11-11.',
      },
      {
        id: 'forward-calls',
        figure: 'Forward calls',
        how: 'Each call is dated, holds every method we ran with its inputs as they stood, and is never edited. It’s scored against the 10-Q or 10-K filed after it. The score is each method’s error, and whether the actual fell between the lowest and highest non-control estimate.\n\nThe scoreboard groups methods by what they rest on. The kinds are guidance, guidance moved by its usual error, an outside series, the company’s own past, and controls. A call counts once per kind, at the median of its methods’ absolute errors.',
        gaps: 'A kind’s error is shown once five calls that ran it have settled. Controls run on unrelated data. A control that scores as well as the real input shows the input adds no information of its own.',
      },
    ],
  },
  {
    route: 'alerts',
    title: 'Alerts',
    subject: 'track-record',
    paths: ['/alerts', '/alerts/<id>'],
    to: '/alerts',
    figures: [
      {
        id: 'rules',
        figure: 'Alerts and their rules',
        how: 'An alert is a change big enough to matter, such as a price move, a new SKU, a hiring shift or a filing. Most are set by a fixed rule with a stated threshold. Each alert page names its rule.\n\nExamples are every new S-1, 10-Q or 10-K and a missed filing deadline. Others are a 5% move in the H100 or B200 median over 7 days and a published rate limit moving 10%.\n\nA judged alert is written by a model that can cite only fields from the changes it links to. Minor changes (a role added or closed, a retitle) are listed apart.',
        gaps: 'An alert cites the changes it’s based on. One whose cited changes aren’t in the change log is shown as stored and can’t be checked.',
      },
      {
        id: 'track-record',
        figure: 'Against the press',
        how: '“We saw it” is when we fetched the page that showed the change, the earliest one when an alert cites several. Once 7 days have passed, we search GDELT and the lab’s newsroom feed 7 days either side, with terms from the changes themselves.\n\nA model reads each headline and says whether it reports the same event. The earliest match counts. A positive lead means we saw it first. Leads are rounded to a tenth of an hour.',
        window: 'Notable and critical alerts since 2026-09-08.',
        gaps: 'The press time is when GDELT read the article, which can be after it was published. GDELT gives headlines only, and wires and newsletters are thin in it. A lead isn’t a trading signal.\n\nAnthropic and xAI publish no newsroom feed. We don’t read DeepSeek’s, Alibaba’s or Moonshot AI’s. Meta’s feed holds its newest 10 posts. Mistral stamps its posts near noon UTC, so read those as dates.',
      },
    ],
  },
  {
    route: 'theses',
    title: 'Theses',
    subject: 'track-record',
    paths: ['/theses', '/theses/<id>'],
    to: '/theses',
    figures: [
      {
        id: 'status',
        figure: 'Claim status',
        how: 'Each claim has a kill condition written before the data arrived. Its status is computed from our stored data against that condition on every run. A change of mapped flagship, of the labs counted or of the GPUs counted is noted on the reading.',
        gaps: 'A judged claim stays unresolved until the judge (a model) rates the events behind it. OpenRouter is one aggregator’s traffic, so claims that read it are a rough read on demand. A status isn’t a forecast.',
      },
    ],
  },
]
