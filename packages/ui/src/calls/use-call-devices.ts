import { useCallback, useEffect, useRef, useState } from 'react'
import type { CallDevice } from '@protobase/client/calls'
import { deviceSources, type Devices, type DeviceSource } from './devices'

/** Prefer a newly connected device, fall back to the system default when the selected one goes away. */
export const nextDevice = (kind: MediaDeviceKind, selected: string, before: MediaDeviceInfo[] | undefined, now: MediaDeviceInfo[]) => {
  const available = now.filter((item) => item.kind === kind)
  if (before?.some((item) => item.kind === kind && item.deviceId)) {
    const added = available.find((item) => item.deviceId !== 'default' && !before.some((old) => old.kind === kind && old.deviceId === item.deviceId))
    if (added) return added.deviceId
  }
  if (selected && before?.some((item) => item.kind === kind && item.deviceId === selected) && !available.some((item) => item.deviceId === selected)) return ''
  return selected
}

/** The empty option covers the system default and devices the browser no longer lists. */
export const deviceOptions = (list: MediaDeviceInfo[], kind: MediaDeviceKind, selected?: string) => {
  const options = list.filter((item) => item.kind === kind && item.deviceId !== 'default')
  return { options, value: options.find((item) => item.deviceId === selected)?.deviceId ?? '' }
}

export const useCallDevices = (devices: Devices | undefined, client: typeof import('@protobase/client/calls') | undefined, switchInput: (source: DeviceSource, id: string) => Promise<void>) => {
  const [list, setList] = useState<MediaDeviceInfo[]>([])
  const [speaker, setSpeaker] = useState('')
  const [failed, setFailed] = useState(false)
  const previous = useRef<MediaDeviceInfo[] | undefined>(undefined)
  const select = (source: CallDevice, id: string) => {
    setFailed(false)
    if (source === 'speaker') setSpeaker(id)
    else void switchInput(source, id).catch(() => setFailed(true))
  }
  useEffect(() => {
    if (!client) {
      previous.current = undefined
      return
    }
    if (!devices || !navigator.mediaDevices?.enumerateDevices) return
    const tracks = deviceSources.flatMap((source) => devices[source] ?? [])
    return client.followDevices(tracks, (now) => {
      const before = previous.current
      previous.current = now
      setList(now)
      setSpeaker((id) => nextDevice('audiooutput', id, before, now))
      for (const source of deviceSources) {
        const track = devices[source]
        if (!track) continue
        const current = track.getSettings().deviceId ?? ''
        const id = nextDevice(client.deviceKinds[source], current, before, now)
        if (track.readyState === 'ended' || id !== current) select(source, id === current ? '' : id)
      }
    })
  }, [client, devices])
  const speakerFailed = useCallback(() => {
    setSpeaker('')
    setFailed(true)
  }, [])
  return { list, speaker, select, failed, speakerFailed }
}
