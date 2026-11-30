import Anthropic from '@anthropic-ai/sdk'

import type { JudgeComplete } from './api-run'

// The judge's model call on the Claude API, billed to the console organization
// that NUXT_ANTHROPIC_API_KEY belongs to (the plan's monthly API credits).
//
// - Opus 5.5 at high effort: every alert is grounded word for word by the
//   Worker, and a rejected alert is silence, so accuracy is worth the price.
//   Thinking is always on for this model; effort is the only control.
// - Streamed, because one run can think and write for minutes; a cron
//   invocation has fifteen of wall time.
// - Server-side fallbacks: a safety-classifier decline (a filing excerpt about
//   chips, say) is re-run on the model the API picks, inside the same call.
// - The prompt (~11k tokens, the same every run) is cached for an hour: runs
//   follow each tick that stores new data (judge-trigger.ts), minutes apart
//   on a busy hour, so the 2x write is read back at a twentieth of the price.
//   The data after it changes every run and is never cached.

export const JUDGE_MODEL = 'claude-opus-5-5'
const JUDGE_EFFORT = 'high'
const JUDGE_MAX_TOKENS = 64_000

export function anthropicJudge(apiKey: string): JudgeComplete {
  const client = new Anthropic({ apiKey, timeout: 14 * 60 * 1000 })
  return async (prompt, data) => {
    const message = await client.beta.messages
      .stream({
        model: JUDGE_MODEL,
        max_tokens: JUDGE_MAX_TOKENS,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: JUDGE_EFFORT },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt, cache_control: { type: 'ephemeral', ttl: '1h' } },
              { type: 'text', text: data },
            ],
          },
        ],
      })
      .finalMessage()
    let text = ''
    for (const block of message.content) if (block.type === 'text') text += block.text
    return {
      text,
      stopReason: message.stop_reason,
      model: message.model,
      usage: {
        input_tokens: message.usage.input_tokens,
        output_tokens: message.usage.output_tokens,
        cache_read_input_tokens: message.usage.cache_read_input_tokens ?? 0,
        cache_creation_input_tokens: message.usage.cache_creation_input_tokens ?? 0,
      },
    }
  }
}
