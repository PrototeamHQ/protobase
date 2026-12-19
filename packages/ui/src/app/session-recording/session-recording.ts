import type { PostHog } from 'posthog-js'
import { recordingOptions } from './recording-options'

/** The project the shell records to, as `/meta` names it. */
export type RecordingProject = { key: string; host: string }

type Client = Pick<PostHog, 'init' | 'opt_in_capturing' | 'opt_out_capturing' | 'reset'>

/** Loads the library, only when someone who consented signs in: the bundle that inlines replay and loads no script. */
export const loadRecorder = async (): Promise<Client> => (await import('posthog-js/full/no-external')).default

/**
 * Starts and stops recording on the page. The library loads on the first start and is set up once; each start opts
 * in, as a stop before it, on this page or an earlier one, opted out. Stopping opts out, which ends the recording, and
 * forgets the anonymous id, so the next person's sessions are not joined to it.
 */
export const sessionRecorder = (load: () => Promise<Client>) => {
  let client: Promise<Client> | undefined
  return {
    start: async (project: RecordingProject) => {
      client ??= load().then((loaded) => {
        loaded.init(project.key, recordingOptions(project.host))
        return loaded
      })
      ;(await client).opt_in_capturing({ captureEventName: null })
    },
    stop: async () => {
      if (!client) return
      const loaded = await client
      loaded.opt_out_capturing()
      loaded.reset()
    },
  }
}
