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
    // Not runTask: Nitro hands a second caller the in-flight run's promise, and
    // Workers will not settle a promise for a request other than the one that
    // made it, so an overlapping batch failed and retried every minute. The
    // task's KV lease (JUDGE_LOCK) already keeps two runs apart.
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
