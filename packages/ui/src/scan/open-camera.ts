import { mediaRefusal } from '../lib/media-refusal'

/** The camera's picture, or why there is none: kept from the page by the person or the browser, or no camera to use. */
export type Camera = { stream: MediaStream } | { missing: 'blocked' | 'none' }

/** Opens the camera at the back of a phone, or the only one there is. A page without https has no camera at all. */
export const openCamera = async (media: MediaDevices | undefined = navigator.mediaDevices): Promise<Camera> => {
  if (!media) return { missing: 'none' }
  try {
    return { stream: await media.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } }) }
  } catch (error) {
    return { missing: mediaRefusal(error) }
  }
}
