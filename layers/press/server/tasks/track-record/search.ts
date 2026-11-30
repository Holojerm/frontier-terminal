// Cron task: the track record search for material alerts whose window has
// closed (layers/press/server/pipeline/track-record/search.ts): the newsroom
// side, and the GDELT side's search row once every GKG file in the window is
// read. Runs on the */5 tick and fetches nothing: the newsroom posts are
// stored by the poll, and the GDELT files are read on the owner's Mac mini
// (scripts/gdelt-search.ts).

import { runTrackRecordSearch } from '../../pipeline/track-record/search'

const task = defineTask({
  meta: {
    name: 'track-record:search',
    description:
      'Search the lab newsrooms, and close the GDELT side once its files are read, for each material alert',
  },
  async run() {
    const result = await runTrackRecordSearch(db, { now: () => new Date() })
    // New candidates wait for the judge's TRACK RECORD REVIEW.
    if (result.candidates > 0) await requestJudgeRun()
    return { result }
  },
})

export default withHeartbeat(task)
