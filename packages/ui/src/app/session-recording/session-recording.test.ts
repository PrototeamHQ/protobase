import { describe, expect, it } from 'vitest'
import { recordingOptions } from './recording-options'
import { sessionRecorder } from './session-recording'

const fakeClient = () => {
  const calls: string[] = []
  const client = {
    init: (key: string, options: object) => void calls.push(`init ${key} ${JSON.stringify(options)}`),
    opt_in_capturing: () => void calls.push('opt in'),
    opt_out_capturing: () => void calls.push('opt out'),
    reset: (device?: boolean) => void calls.push(device ? 'reset with the device' : 'reset'),
    set_config: (options: object) => void calls.push(`set ${JSON.stringify(options)}`),
    register: (properties: object) => void calls.push(`register ${JSON.stringify(properties)}`),
  }
  let loads = 0
  const load = async () => {
    loads += 1
    return client as never
  }
  return { calls, load, loads: () => loads }
}

const project = { key: 'phc_project', host: 'https://eu.i.posthog.com' }

describe('the session recorder', () => {
  it('loads nothing until it starts, and nothing when stopped first', async () => {
    const fake = fakeClient()
    const recorder = sessionRecorder(fake.load)
    await recorder.stop()
    expect(fake.loads()).toBe(0)
  })

  it('loads and sets up the library once, opting in on each start and out on each stop', async () => {
    const fake = fakeClient()
    const recorder = sessionRecorder(fake.load)
    await recorder.start(project, '7')
    await recorder.stop()
    await recorder.start(project, '9')
    expect(fake.loads()).toBe(1)
    expect(fake.calls).toEqual([`init phc_project ${JSON.stringify(recordingOptions(project.host))}`, 'set {"advanced_disable_flags":false}', 'register {"consent_record":"7"}', 'opt in', 'set {"advanced_disable_flags":true}', 'reset with the device', 'opt out', 'set {"advanced_disable_flags":false}', 'register {"consent_record":"9"}', 'opt in'])
  })
})

describe('the recording options', () => {
  it('load no script at run time and keep password inputs and sensitive values out of recordings', () => {
    expect(recordingOptions(project.host)).toMatchObject({
      opt_out_capturing_by_default: true,
      api_host: 'https://eu.i.posthog.com',
      disable_external_dependency_loading: true,
      session_recording: { maskInputOptions: { password: true }, blockSelector: '[data-sensitive]' },
    })
  })
})
