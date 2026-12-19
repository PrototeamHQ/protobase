import { useEffect } from 'react'
import { loadRecorder, sessionRecorder, type RecordingProject } from './session-recording'

const recorder = sessionRecorder(loadRecorder)

/**
 * Records the session in `project` while it is given, which the shell does for someone signed in as themselves whose
 * consent is recorded (`auth.analytics`), and stops once it is not: on signing out, on staff signing in as them, or
 * on a session that no longer has their consent.
 */
export const useSessionRecording = (project: RecordingProject | undefined) => {
  const key = project?.key
  const host = project?.host
  useEffect(() => {
    if (!key || !host) return
    void recorder.start({ key, host })
    return () => void recorder.stop()
  }, [key, host])
}
