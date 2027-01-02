// What every poll lane does last: publish what it stored, and warm the pages that show it.

/** Never fails the poll that called it: the data is stored, and the next tick publishes it. */
export async function publishAfterPoll(context: unknown): Promise<void> {
  try {
    await runTask('publish:run', {
      context: context as Record<string, unknown>,
      payload: { afterPoll: true },
    })
  } catch (error) {
    logEvent('warn', 'publish_after_poll_failed', { error: String(error) })
  }
}
