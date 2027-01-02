// Cron task: the careers lane, six-hourly at :17 (layers/talent/server/pipeline/scopes.ts ›
// CAREERS_SOURCES). Same wiring and the same reasons as the shell's poll/edgar.ts.
//
// Its own invocation because its own memory: Alphabet's careers feed is ~20 MB,
// and inside the survey it pushed the tick over the 128 MB limit, which killed
// every source the survey had not yet recorded.

import sourcesYaml from 'raw:~~/sources.yaml'

import { runPoll } from '#layers/core/server/pipeline/poll'

const task = defineTask({
  meta: {
    name: 'poll:careers',
    description: 'Fetch the large careers feeds (Google, DeepMind roles only); diff and store',
  },
  async run({ context }) {
    const config = useRuntimeConfig()
    const result = await runPoll('careers', {
      db,
      raw: blobRawStore(blob),
      lock: unstorageLockStore(kv),
      fetcher: createFetcher({
        secContactEmail: config.secContactEmail,
        appUrl: config.public.appUrl,
      }),
      sourcesYaml,
    })
    await publishAfterPoll(context)
    // The lane's changes and the documents its reviews read are the judge's input.
    await requestJudgeRun()
    return { result }
  },
})

export default withHeartbeat(task)
