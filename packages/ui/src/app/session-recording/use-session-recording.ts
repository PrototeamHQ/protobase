import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useClient } from '../../data/api-provider'
import { loadRecorder, sessionRecorder, type RecordingProject } from './session-recording'

const recorder = sessionRecorder(loadRecorder)

/**
 * Records the session in `project` while it is given, which the shell does for someone signed in as themselves, once
 * their latest consent choice, which the app reads as each page of it opens, accepts analytics; and stops once it is
 * not: on signing out, on staff signing in as them, or on a choice that no longer accepts it. Nothing loads before the
 * choice is read, and a choice that cannot be read records nothing.
 */
export const useSessionRecording = (project: RecordingProject | undefined) => {
  const client = useClient()
  const key = project?.key
  const host = project?.host
  // Read anew on each page load, never from the start cache: a choice withdrawn since the last visit records nothing
  const consent = useQuery({ queryKey: ['consent', 'own'], queryFn: () => client.consent.own(), enabled: Boolean(key && host), retry: false, staleTime: 5 * 60 * 1000, meta: { startCache: false } })
  const record = consent.data?.analytics ? consent.data.id : undefined
  useEffect(() => {
    if (!key || !host || !record) return
    void recorder.start({ key, host }, record)
    return () => void recorder.stop()
  }, [key, host, record])
}
