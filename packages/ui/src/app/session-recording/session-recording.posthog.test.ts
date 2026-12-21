// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { sessionRecorder } from './session-recording'

// The installed library itself, which the fake of session-recording.test.ts cannot stand in for: whether a stop keeps
// capturing off rests on what its own reset does to a stored opt-out.
const load = async () => (await import('posthog-js/full/no-external')).default
const project = { key: 'phc_project', host: 'https://ph.example.com' }

afterEach(() => localStorage.clear())

describe('the session recorder on the real library', () => {
  it('captures once started and nothing after a stop, the anonymous id forgotten', async () => {
    const recorder = sessionRecorder(load)
    await recorder.start(project, '41')
    const posthog = await load()
    expect(posthog.is_capturing()).toBe(true)
    const before = posthog.get_distinct_id()
    const device = posthog.get_property('$device_id')
    expect(device).toEqual(expect.any(String))
    await recorder.stop()
    expect(posthog.has_opted_out_capturing()).toBe(true)
    expect(posthog.is_capturing()).toBe(false)
    expect(posthog.get_distinct_id()).not.toBe(before)
    expect(posthog.get_property('$device_id')).not.toBe(device)
  })
})
