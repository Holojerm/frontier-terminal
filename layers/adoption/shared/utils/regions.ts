// OpenRouter share folded by where each lab is based: the US, China or the EU (Mistral,
// in France). The untracked labs stay `other`, never dropped, so the regions and `other`
// add up to the whole of OpenRouter's traffic. Pure.

import type { LabId } from '../../../core/shared/types/common'
import { absent, type Gap } from '../../../core/shared/utils/empty-states'
import type {
  LabRegion,
  ProviderShare,
  RankingWeek,
  RegionShare,
  RegionWeek,
  ShareRegion,
} from '../types/rankings'

export const LAB_REGION: Record<LabId, LabRegion> = {
  openai: 'us',
  anthropic: 'us',
  google: 'us',
  xai: 'us',
  meta: 'us',
  deepseek: 'china',
  alibaba: 'china',
  moonshot: 'china',
  mistral: 'eu',
}

export const SHARE_REGIONS: readonly ShareRegion[] = ['us', 'china', 'eu', 'other']

export const REGION_DISPLAY: Record<ShareRegion, string> = {
  us: 'US labs',
  china: 'Chinese labs',
  eu: 'EU labs',
  other: 'Other',
}

const regionOf = (p: ProviderShare['provider']): ShareRegion =>
  p === 'other' ? 'other' : LAB_REGION[p]

export function regionShares(shares: readonly ProviderShare[]): RegionShare[] {
  return SHARE_REGIONS.map((region) => {
    const members = shares.filter((s) => regionOf(s.provider) === region)
    // A lab below OpenRouter's top-50 cut has a null share and adds nothing; the region is
    // null only when no member was measured.
    const sum = (f: (s: ProviderShare) => number | null) => {
      const measured = members.map(f).filter((v): v is number => v !== null)
      return measured.length ? measured.reduce((acc, v) => acc + v, 0) : null
    }
    const share = sum((s) => s.share)
    const prior_share = sum((s) => s.prior_share)
    return {
      region,
      display: REGION_DISPLAY[region],
      labs: members.map((s) => s.provider).filter((p): p is LabId => p !== 'other'),
      tokens: members.reduce((acc, s) => acc + s.tokens, 0),
      share,
      prior_tokens: members.reduce((acc, s) => acc + s.prior_tokens, 0),
      prior_share,
      delta_pp: share !== null && prior_share !== null ? (share - prior_share) * 100 : null,
    }
  })
}

export function regionWeeks(weeks: readonly RankingWeek[]): RegionWeek[] {
  return weeks.map((w) => {
    const share = { us: null, china: null, eu: null, other: null } as Record<
      ShareRegion,
      number | null
    >
    for (const [p, s] of Object.entries(w.share) as [ProviderShare['provider'], number | null][]) {
      if (s === null) continue
      const r = regionOf(p)
      const before = share[r]
      share[r] = before === null ? s : before + s
    }
    return { week: w.week, from: w.from, to: w.to, days: w.days, share }
  })
}

/**
 * Why a group of labs has no share in a period: none of its labs made OpenRouter's top 50
 * then, so there is nothing to add up. Null when it has one.
 */
export function regionShareGap(
  share: number | null,
  opts: { display?: string; unread?: boolean } = {},
): Gap | null {
  if (share !== null) return null
  const name = opts.display === undefined ? undefined : `Why ${opts.display} have no share`
  // `unread`: the window holds no rankings at all, so no group has a share to add up.
  return opts.unread
    ? absent('notReadable', 'We hold no OpenRouter rankings for this window yet.', name)
    : absent(
        'notDisclosed',
        'No lab in this group made OpenRouter’s top 50 in this period. OpenRouter names only its 50 most-used models each day and adds up the rest in one unnamed “other” row.',
        name,
      )
}
