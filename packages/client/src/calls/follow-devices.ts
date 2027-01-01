/** Devices a call can follow. An empty speaker id selects the system output. */
export type CallDevice = 'microphone' | 'camera' | 'speaker'
export const deviceKinds = { microphone: 'audioinput', camera: 'videoinput', speaker: 'audiooutput' } as const

/** Follow additions and removals, including a capture track that ends without a devicechange event. */
export const followDevices = (tracks: MediaStreamTrack[], changed: (devices: MediaDeviceInfo[]) => void, media = navigator.mediaDevices) => {
  let generation = 0
  const read = () => {
    const current = ++generation
    void media.enumerateDevices().then((devices) => {
      if (current === generation) changed(devices.filter((device) => device.deviceId))
    }, () => {})
  }
  read()
  media.addEventListener('devicechange', read)
  for (const track of tracks) track.addEventListener('ended', read)
  return () => {
    generation++
    media.removeEventListener('devicechange', read)
    for (const track of tracks) track.removeEventListener('ended', read)
  }
}
