// Products a lab's status page files incidents under by name, counted as rows
// of their own beside the lab's total: the always-on agents, which no lab
// publishes usage or uptime for. A row is "incidents filed under this
// component", and most incidents name several.

import type { LabId } from '../../../core/shared/types/common'

export interface StatusProduct {
  key: string
  provider: LabId
  display: string
  /** The vendor's component names this product is filed under. */
  pattern: RegExp
}

export const STATUS_PRODUCTS: readonly StatusProduct[] = [
  // status.openai.com's "Dots" component.
  { key: 'dots', provider: 'openai', display: 'Dots', pattern: /^Dots$/ },
  // status.x.ai's "Grok Bot", and its parts ("Grok Bot: Imagine", "Grok Bot: Bot computer").
  { key: 'grok-bot', provider: 'xai', display: 'Grok Bot', pattern: /^Grok Bot(?:$|: )/ },
]

/** True when the incident is one of `provider`'s and names one of the product's components. */
export function filedUnder(
  product: Pick<StatusProduct, 'provider' | 'pattern'>,
  incident: { provider: string; components: readonly string[] },
): boolean {
  return (
    incident.provider === product.provider &&
    incident.components.some((c) => product.pattern.test(c))
  )
}

// ---- API and apps -----------------------------------------------------------

/**
 * A lab's incidents split by the product group its status page files them
 * under, so "the API had an incident" is not read off a count that mixes in the
 * chat app. Groups are the vendor's own: OpenAI's page groups its components
 * (read from status.openai.com on 2026-12-20, where the feeds print only the
 * component), xAI prefixes each component with its group, and DeepSeek names
 * each API component "API Service". An incident counts in every group it names.
 */
export interface StatusSurface extends StatusProduct {
  /** api: the developer API. app: the lab's own apps and tools. */
  surface: 'api' | 'app'
  /** The group as the vendor's status page labels it. */
  group: string
}

const oneOf = (names: readonly string[]) =>
  new RegExp(`^(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`)

export const STATUS_SURFACES: readonly StatusSurface[] = [
  {
    key: 'openai-api',
    provider: 'openai',
    display: 'API',
    surface: 'api',
    group: 'APIs',
    pattern: oneOf([
      'Chat Completions',
      'Responses',
      'Agents',
      'Decisions',
      'Fine-tuning',
      'Embeddings',
      'Images',
      'Batch',
      'Audio',
      'Moderations',
      'Realtime',
      'Files',
      'Live',
    ]),
  },
  {
    key: 'openai-chatgpt',
    provider: 'openai',
    display: 'ChatGPT',
    surface: 'app',
    group: 'ChatGPT',
    pattern: oneOf([
      'Conversations',
      'ChatGPT Work',
      'Codex in ChatGPT Desktop',
      'Compliance API',
      'Search',
      'File uploads',
      'Voice mode',
      'Image Generation',
      'Deep Research',
      'Agent',
      'Dots',
      'Space',
      'Sites',
      'Plugins',
    ]),
  },
  {
    key: 'openai-codex',
    provider: 'openai',
    display: 'Codex',
    surface: 'app',
    group: 'Codex',
    pattern: oneOf(['Codex on Web', 'Codex API', 'CLI', 'VS Code extension']),
  },
  // xAI's feed has prefixed each component with its group since late 2026. Before that
  // it printed the part alone ("Cloud Agents", "Global (api.x.ai)"). The older names are
  // placed as the vendor relabelled them: the same 50 incidents are in the feed as read
  // on 2026-11-04 and on 2026-12-20, under the old name and then the new.
  {
    key: 'xai-api',
    provider: 'xai',
    display: 'API',
    surface: 'api',
    group: 'Grok API',
    pattern: /^(?:Grok API(?:$|: )|(?:Global \(api|US \(us\.api)\.x\.ai\)$)/,
  },
  {
    key: 'xai-grok',
    provider: 'xai',
    display: 'Grok',
    surface: 'app',
    group: 'Grok',
    pattern: /^(?:Grok(?:$|: )|Grok \((?!Build\))|Grok in X$|grok\.com$)/,
  },
  // The Cursor products, which SpaceX's page lists as Grok Build.
  {
    key: 'xai-grok-build',
    provider: 'xai',
    display: 'Grok Build',
    surface: 'app',
    group: 'Grok Build',
    pattern:
      /^(?:Grok Build(?:$|: )|Grok \(Build\)$|Cursor IDE \(|(?:Automations|Bugbot|CLI|Cloud Agents|Enterprise Dashboard|cursor\.com)$)/,
  },
  {
    key: 'xai-grok-bot',
    provider: 'xai',
    display: 'Grok Bot',
    surface: 'app',
    group: 'Grok Bot',
    pattern: /^Grok Bot(?:$|: )/,
  },
  // "DeepSeek V4 Pro API服务(API Service)", "搜索API服务(Search API Service)".
  {
    key: 'deepseek-api',
    provider: 'deepseek',
    display: 'API',
    surface: 'api',
    group: 'API Service',
    pattern: /API Service\)$/,
  },
  // The chat app's services: "对话服务(Chatservice)", "搜索服务(Search Service)",
  // "上传文件服务(File Upload Service)".
  {
    key: 'deepseek-apps',
    provider: 'deepseek',
    display: 'Chat app',
    surface: 'app',
    group: 'Chat, search and upload services',
    pattern: /\((?![^()]*API Service\)$)[^()]*service\)$/i,
  },
]

/**
 * Components counted in no group, on purpose. OpenAI lists "Login" under both
 * APIs and ChatGPT and its feed prints the name alone, so it says nothing about
 * which; FedRAMP and the ads tools are groups of their own. xAI's "Origin" is
 * shared infrastructure, "Third-party Model Providers" is other labs' outages, and
 * its older "Voice" and "Imagine" became both a Grok and a Grok API component.
 */
export const STATUS_UNGROUPED: Partial<Record<LabId, RegExp>> = {
  openai: /^(?:Login|FedRAMP|Ads Manager|Ads API)$/,
  xai: /^(?:Origin|Third-party Model Providers|Voice|Imagine)$/,
}

/** The labs whose status feed names components we group, in registry order. */
export const SURFACE_LABS: readonly LabId[] = [...new Set(STATUS_SURFACES.map((s) => s.provider))]

/** True when the incident names a component in none of its lab's groups. */
export function inNoSurface(incident: {
  provider: string
  components: readonly string[]
}): boolean {
  return !STATUS_SURFACES.some((s) => filedUnder(s, incident))
}

/** Component names on a grouped lab's incidents that no group and no stated exception covers. */
export function unmappedComponents(
  incidents: readonly { provider: string; components: readonly string[] }[],
): string[] {
  const out = new Set<string>()
  for (const i of incidents) {
    const groups = STATUS_SURFACES.filter((s) => s.provider === i.provider)
    if (groups.length === 0) continue
    const ungrouped = STATUS_UNGROUPED[i.provider as LabId]
    for (const c of i.components) {
      if (!groups.some((s) => s.pattern.test(c)) && !ungrouped?.test(c)) {
        out.add(`${i.provider}: ${c}`)
      }
    }
  }
  return [...out].sort()
}
