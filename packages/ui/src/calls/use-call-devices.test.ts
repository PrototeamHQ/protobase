import { expect, it } from 'vitest'
import { nextDevice } from './use-call-devices'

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
