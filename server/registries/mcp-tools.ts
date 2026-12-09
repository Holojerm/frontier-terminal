// The MCP server's tools, in registration order (the order tools/list returns
// them), and the instructions every client is handed: the app's composition
// root for MCP. The server itself is layers/core/server/utils/mcp.ts. A domain's
// tools live in its own server/mcp/<domain>.ts and get one line here.

import { registerAlertTools } from '#layers/alerts/server/mcp/alerts'
import { registerComputeTools, registerGpuPriceTools } from '#layers/compute/server/mcp/compute'
import { registerCreditTools } from '#layers/credit/server/mcp/credit'
import { registerAdoptionTools, registerDemandTools } from '#layers/adoption/server/mcp/demand'
import {
  registerExposureTools,
  registerIdentifierTools,
} from '#layers/companies/server/mcp/exposure'
import { registerFeedTools } from '#layers/terminal/server/mcp/feed'
import { registerFilingTools } from '#layers/companies/server/mcp/filings'
import { registerTokenClaimTools } from '#layers/companies/server/mcp/tokens'
import { registerListedTools } from '#layers/terminal/server/mcp/listed'
import { registerPressTools } from '#layers/press/server/mcp/press'
import { registerHiringTools } from '#layers/talent/server/mcp/hiring'
import { registerRateLimitTools } from '#layers/pricing/server/mcp/limits'
import { registerReliabilityTools } from '#layers/reliability/server/mcp/reliability'
import { registerPriceTools } from '#layers/pricing/server/mcp/prices'
import {
  registerCapabilityTools,
  registerDisclosureTools,
  registerReleaseTools,
} from '#layers/models/server/mcp/models'
import { registerSignalTools } from '#layers/signals/server/mcp/signals'
import { registerThesisTools } from '#layers/theses/server/mcp/theses'
import { registerUtilizationTools } from '#layers/terminal/server/mcp/utilization'

export const MCP_TOOLS: readonly ((kit: McpKit) => void)[] = [
  registerAlertTools,
  registerPriceTools,
  registerReleaseTools,
  registerCapabilityTools,
  registerHiringTools,
  registerReliabilityTools,
  registerRateLimitTools,
  registerDisclosureTools,
  registerDemandTools,
  registerGpuPriceTools,
  registerAdoptionTools,
  registerTokenClaimTools,
  registerFilingTools,
  registerPressTools,
  registerExposureTools,
  registerListedTools,
  registerIdentifierTools,
  registerUtilizationTools,
  registerComputeTools,
  registerCreditTools,
  registerThesisTools,
  registerSignalTools,
  registerFeedTools,
]

export const MCP_INSTRUCTIONS =
  `${MCP_SERVER_NAME}: a free, public, read-only terminal of fundamentals on the frontier AI labs ` +
  '(OpenAI, Anthropic, Google, xAI, Meta, Mistral, DeepSeek, Alibaba, Moonshot AI) and the public companies around them. ' +
  'Per lab: API price lists, hiring boards (with the physical-infrastructure buildout cluster) and posted pay (get_pay), the listed companies’ hiring with their data-center roles (get_listed_hiring), SEC filings and disclosed revenue, ' +
  'status-page incidents, latency probes and published rate limits (get_rate_limits), misalignment disclosures, each model’s capability against the closed frontier at release (get_capability), OpenRouter demand share with its implied spend share, ' +
  'adoption outside the labs’ own numbers (get_adoption), and the token volumes companies state in their own words (get_token_claims). ' +
  'Around the labs: hyperscaler exposure, what Microsoft and Amazon file about OpenAI and Anthropic (get_parents), who sells to and funds whom, suppliers, listed companies, ' +
  'compute (GPU rental prices, utilization readings in get_utilization), hardware (the monthly prints of the foundry and server makers, point in time, in get_hardware_prints), ' +
  'power (Epoch AI’s data-center power in get_datacenters, who powers each lab site in get_power_sites, grid load where those sites are in get_grid_load), ' +
  'credit (what the market charged Oracle, the hyperscalers, SpaceX, the chip makers and the neoclouds for new debt, from their own term sheets and 8-Ks, in get_credit, the leases, guarantees and backstops they keep off their balance sheets, from their 10-Qs and 10-Ks, in get_off_balance_obligations, and every raise they filed since 2024, notes, convertibles, share sales, programs and loans, from the 8-Ks, 6-Ks and prospectus supplements the SEC requires, checked against their cash-flow statements, with the private rounds Crusoe and Lambda report on Form D and the campus vehicles’ notes as the funds that hold them report them, in get_capital_raises), ' +
  'press-reported revenue, valuations and funding (get_reported), and those reports scored against later filings (get_ground_truth), and what the listed companies guided on their earnings calls, scored the same way (get_call_guidance). ' +
  'Theses (get_theses) are arguments built on this data, each claim checked against a kill condition. ' +
  'The signal scorecard (get_signals) tests each series against the stocks it is expected to lead, with a held-out sample. ' +
  'Not investment advice. Start with `describe` (the site map) or `get_overview` (what moved). ' +
  'A null in any series is a day, week or month with no data, never zero: leave it out, don’t fill it with 0. ' +
  'Cite Epoch AI beside its figures (get_datacenters, get_power_sites). Quote an MLCommons figure (get_utilization) only with its round, result ID, the word unverified and the footnote “Result not verified by MLCommons Association”. ' +
  'In get_signals, report a cell that clears only its wave’s bar as that, beside the all-tests bar, prefer a superseded wave’s replacement, and give the wave’s note with any result. ' +
  PROVENANCE
