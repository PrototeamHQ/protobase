import type { PostHog } from 'posthog-js'
import { recordingOptions } from './recording-options'

/** The project the shell records to, as `/meta` names it. */
export type RecordingProject = { key: string; host: string }

type Client = Pick<PostHog, 'init' | 'opt_in_capturing' | 'opt_out_capturing' | 'reset' | 'register' | 'set_config'>

/** Loads the library, only when someone who consented signs in: the bundle that inlines replay and loads no script. */
export const loadRecorder = async (): Promise<Client> => (await import('posthog-js/full/no-external')).default

/**
 * Starts and stops recording on the page. The library loads on the first start and is set up once; each start opts
 * in, as a stop before it, on this page or an earlier one, opted out, and marks every event and recording with the id
 * of the consent record it rests on (`consent_record`), so each traces back to the choice that allowed it. Stopping
 * forgets the anonymous id and the device's, so the next person's sessions are not joined to them, and then opts out, which ends the
 * recording: the library's reset clears a stored opt-out, so opting out first would capture again. The reset also asks
 * the host for feature flags again, as whoever it just made up, so flags are off from a stop until the next start:
 * nothing leaves the browser once the choice is withdrawn.
 */
export const sessionRecorder = (load: () => Promise<Client>) => {
  let client: Promise<Client> | undefined
  return {
    start: async (project: RecordingProject, consentRecord: string) => {
      client ??= load().then((loaded) => {
        loaded.init(project.key, recordingOptions(project.host))
        return loaded
      })
      const loaded = await client
      loaded.set_config({ advanced_disable_flags: false })
      loaded.register({ consent_record: consentRecord })
      loaded.opt_in_capturing({ captureEventName: null })
    },
    stop: async () => {
      if (!client) return
      const loaded = await client
      loaded.set_config({ advanced_disable_flags: true })
      // The device's id too, which every event carries, so the next person in the tab gets a new one
      loaded.reset(true)
      loaded.opt_out_capturing()
    },
  }
}
