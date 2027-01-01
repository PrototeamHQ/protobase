import { expect, it } from 'vitest'
import { openCamera } from './open-camera'

const refusing = (error: Error) => ({ getUserMedia: () => Promise.reject(error) }) as unknown as MediaDevices

it('says why there is no picture', async () => {
  expect(await openCamera(refusing(new DOMException('', 'NotAllowedError')))).toEqual({ missing: 'blocked' })
  expect(await openCamera(refusing(new DOMException('', 'NotFoundError')))).toEqual({ missing: 'none' })
})

it('passes on what it does not know', async () => {
  await expect(openCamera(refusing(new TypeError('odd')))).rejects.toThrow('odd')
})
