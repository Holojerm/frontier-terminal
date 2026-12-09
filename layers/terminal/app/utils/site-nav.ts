// The site map in the header's order (DESIGN.md › Navigation). The header, the drawer, the
// footer and the front page's sections all read these groups, so a dataset has one name.

export interface SiteLink {
  label: string
  to: string
  description: string
}

export interface SiteGroup {
  id: 'labs' | 'companies' | 'infrastructure' | 'track-record'
  label: string
  links: SiteLink[]
}

export const SITE_GROUPS: SiteGroup[] = [
  {
    id: 'labs',
    label: 'The labs',
    links: [
      { label: 'API prices', to: '/prices', description: 'List price per SKU, like for like.' },
      { label: 'Demand', to: '/rankings', description: 'OpenRouter, Ramp, downloads, agents.' },
      { label: 'Releases', to: '/releases', description: 'Every SKU first listed.' },
      {
        label: 'Revenue',
        to: '/revenue',
        description: 'SEC filings, and what the press reports.',
      },
      { label: 'Hiring', to: '/hiring', description: 'Open roles, buildout and posted pay.' },
      {
        label: 'Incidents',
        to: '/incidents',
        description: 'Status pages and published rate limits.',
      },
      {
        label: 'Safety disclosures',
        to: '/disclosures',
        description: 'Misalignment reports the labs publish.',
      },
    ],
  },
  {
    id: 'companies',
    label: 'Companies',
    links: [
      {
        label: 'Who’s tied to whom',
        to: '/dependencies',
        description: 'Who buys from and funds whom, as a graph.',
      },
      {
        label: 'Hyperscalers',
        to: '/exposure',
        description: 'Capex, backlog and lab stakes, from filings.',
      },
      { label: 'Credit', to: '/credit', description: 'What new debt cost, deal by deal.' },
    ],
  },
  {
    id: 'infrastructure',
    label: 'Infrastructure',
    links: [
      {
        label: 'GPU prices',
        to: '/compute',
        description: 'Rental prices per GPU-hour, spot and utilization.',
      },
      {
        label: 'Chips & servers',
        to: '/hardware',
        description: 'Taiwan monthly revenue, Korea chip exports, MLPerf speeds.',
      },
      { label: 'Power', to: '/power', description: 'Data-center power, site ties, grid load.' },
    ],
  },
  {
    id: 'track-record',
    label: 'Track record',
    links: [
      {
        label: 'Claims vs filings',
        to: '/ground-truth',
        description: 'Press reports and earnings-call guidance, scored against later filings.',
      },
      {
        label: 'Signal tests',
        to: '/signals',
        description: 'Each series tested against the stocks it should lead.',
      },
    ],
  },
]

/** After the groups, one click each. */
export const SITE_ENTRY_POINTS: Omit<SiteLink, 'description'>[] = [
  { label: 'Alerts', to: '/alerts' },
  { label: 'Theses', to: '/theses' },
  { label: 'Data', to: '/data' },
]
