// Builds the production EventDeps (event-work.ts) from runtime config and the
// Worker env, for the queue consumer and the events:sweep backstop. Each
// outbox is null when its secret is unset, which is how an unconfigured
// outbox stays free: its steps never touch D1.

import judgeTask from '../../../core/server/tasks/judge/run'
import { parsePressList } from '../../../press/server/pipeline/press'

export function eventDeps(env: Record<string, unknown> | undefined): EventDeps {
  const runtime = useRuntimeConfig()
  const origin = runtime.public.appUrl
  const social = readSocialConfig(runtime.social)
  const signingKey = runtime.webhookSigningKey
  const contacts = parsePressList(runtime.pressList)
  const mailer = getOwnerMailer(env)

  return {
    db,
    store: kvStore,
    now: () => new Date(),
    social: social
      ? { config: social, publisher: createBufferPublisher(social.apiKey), origin }
      : null,
    webhooks: signingKeyRefusal(signingKey)
      ? null
      : {
          signingKey,
          origin,
          schemaVersion: SCHEMA_VERSION,
          stamp: async () => (await terminalStamps(db)).poll,
          send: fetchWebhookSender(),
        },
    press:
      contacts.length && mailer
        ? {
            contacts,
            mailer,
            origin,
            briefed: kvStore,
            send: pressSender(runtime),
            replyTo: runtime.ownerEmailTo,
          }
        : null,
    record: (kind, detail) => recordOpsEvent(db, { kind, detail }),
    // Not runTask: Nitro shares one in-flight promise per task name across the isolate,
    // so a message arriving while another invocation judges awaited that invocation's
    // promise, which Workers refuses ("created by a request that has since ended";
    // every judge.run failed from 2026-12-05 11:00 UTC). The task's KV lease already
    // keeps two runs apart.
    judge: async () =>
      judgeTask.run({ name: 'judge:run', payload: { trigger: 'event' }, context: {} }),
  }
}

/** Resend, sending from the press address; null until both are configured. */
function pressSender(runtime: ReturnType<typeof useRuntimeConfig>) {
  const resend = subscribeConfig({
    resendApiKey: runtime.resendApiKey,
    subscribeEmailFrom: runtime.pressEmailFrom,
    public: runtime.public,
  })
  return resend ? (message: MailMessage) => sendMail(resend, [message]) : null
}
