import { describe, expect, it } from 'vitest'
import { envelope, frameRequest, isReady } from './protocol'

describe('frameRequest', () => {
  it('reads the requests of this protocol and version', () => {
    expect(frameRequest(envelope({ kind: 'height', height: 320 }))).toEqual({ kind: 'height', height: 320 })
    expect(frameRequest(envelope({ kind: 'action.run', id: 'r1', name: 'open_task', read: 'tasks', key: '7' }))).toEqual({ kind: 'action.run', id: 'r1', name: 'open_task', read: 'tasks', key: '7' })
    expect(frameRequest(envelope({ kind: 'navigate', newTab: false, to: { kind: 'record', resource: 'tasks', key: '7' } }))).toMatchObject({ kind: 'navigate' })
  })

  it('marks a protocol message it cannot read as unknown, and ignores anything else', () => {
    expect(frameRequest(envelope({ kind: 'storage.read' }))).toBe('unknown')
    expect(frameRequest(envelope({ kind: 'height', height: -1 }))).toBe('unknown')
    expect(frameRequest(envelope({ kind: 'navigate', newTab: false }))).toBe('unknown')
    expect(frameRequest({ protobase: 'frame', v: 2, kind: 'height', height: 1 })).toBeUndefined()
    expect(frameRequest({ kind: 'height', height: 1 })).toBeUndefined()
    expect(frameRequest('height')).toBeUndefined()
  })

  it('tells the ready message apart', () => {
    expect(isReady(envelope({ kind: 'ready' }))).toBe(true)
    expect(isReady(envelope({ kind: 'height', height: 1 }))).toBe(false)
  })
})
