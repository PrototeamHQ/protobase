import { expect, it } from 'vitest'
import { deviceOptions, nextDevice } from './use-call-devices'

it.each(['audioinput', 'videoinput', 'audiooutput'] as const)('follows changes to %s only', (kind) => {
  const device = (deviceId: string) => ({ kind, deviceId } as MediaDeviceInfo)
  const before = [device('first'), device('second')]
  const added = [...before, device('third')]
  expect(nextDevice(kind, 'first', undefined, before)).toBe('first')
  expect(nextDevice(kind, 'first', before, added)).toBe('third')
  expect(nextDevice(kind, 'second', added, before)).toBe('second')
  expect(nextDevice(kind, 'third', added, before)).toBe('')
  expect(nextDevice(kind, 'first', before, [...before, device('default')])).toBe('first')
})

it.each(['audioinput', 'videoinput', 'audiooutput'] as const)('leaves the selected %s alone when permission first reveals its devices', (kind) => {
  const now = ['first', 'second'].map((deviceId) => ({ kind, deviceId } as MediaDeviceInfo))
  expect(nextDevice(kind, 'second', [], now)).toBe('second')
  expect(nextDevice(kind, '', [{ kind, deviceId: '' } as MediaDeviceInfo], now)).toBe('')
})

it('maps the browser default and an absent input to the system default option', () => {
  const list = ['default', 'headset'].map((deviceId) => ({ kind: 'audioinput', deviceId } as MediaDeviceInfo))
  expect(deviceOptions(list, 'audioinput', 'default')).toEqual({ options: [list[1]], value: '' })
  expect(deviceOptions(list, 'audioinput', 'gone').value).toBe('')
  expect(deviceOptions(list, 'audioinput', 'headset').value).toBe('headset')
})
