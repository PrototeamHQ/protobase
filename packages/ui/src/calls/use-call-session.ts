import { useCallback, useEffect, useRef, useState } from 'react'
import type { Call, CallConnection, CallGuestLink, CallLeftReason, CallLobbyGuest, CallRosterMember, CallTrack, CallTrackSource } from '@protobase/client/calls'
import { devicesToSend, openDevice, openDevices, type Devices, type DeviceSource } from './devices'
import { NotLetIn } from './guest-admission'

/** Why the member is out of the call: as the call says, or, for a guest, turned away in the lobby. */
export type CallOutReason = CallLeftReason | 'denied'

/**
 * Where the member stands: checking their devices, waiting in the lobby as a guest, joining, in the call (`resuming`
 * while its link is restored), or out of it.
 */
export type CallPhase = { kind: 'check' } | { kind: 'waiting' } | { kind: 'joining' } | { kind: 'in'; resuming: boolean } | { kind: 'left'; reason: CallOutReason }

/** The call's lobby, for a member who may invite: who waits, and the guest links. */
export type CallLobby = { guests: CallLobbyGuest[]; links: CallGuestLink[] }

export type CallSessionOptions = {
  /** For a guest: their wait in the lobby, which resolves with their token once let in, or rejects with `NotLetIn`. */
  admission?: (signal: AbortSignal) => Promise<string>
}

// How often the connections' state and quality are read while in the call.
const connectionsEveryMs = 2000

const stop = (tracks: readonly (MediaStreamTrack | undefined)[]) => {
  for (const track of tracks) track?.stop()
}

/**
 * The member's session in the call the app's function at `url` admits them to: their devices from the start, for the
 * check before joining; then the call, which `join` joins after the click, with what they send and receive, and who
 * is in it. A guest waits in the lobby first. Leaving the page leaves the call and stops the devices.
 */
export const useCallSession = (url: string, { admission }: CallSessionOptions = {}) => {
  const [phase, setPhase] = useState<CallPhase>({ kind: 'check' })
  const [lobby, setLobby] = useState<CallLobby>()
  const waiting = useRef(new AbortController())
  const [devices, setDevices] = useState<Devices>()
  const [microphoneOn, setMicrophoneOn] = useState(true)
  const [cameraOn, setCameraOn] = useState(true)
  const [tracks, setTracks] = useState<CallTrack[]>([])
  const [members, setMembers] = useState<CallRosterMember[]>([])
  const [connections, setConnections] = useState<CallConnection[]>([])
  const [screen, setScreen] = useState<{ video: MediaStreamTrack; audio?: MediaStreamTrack }>()
  const [refusedSending, setRefusedSending] = useState(false)
  // What the call lets the member send, once they are in it.
  const [maySend, setMaySend] = useState<readonly CallTrackSource[]>()
  // The device and video helpers share the client loaded on join, keeping it out of the app's initial bundle.
  const client = useRef<typeof import('@protobase/client/calls') | undefined>(undefined)
  const call = useRef<Call | undefined>(undefined)
  const gone = useRef(false)
  const own = useRef<(MediaStreamTrack | undefined)[]>([])
  const seen = useRef(new Map<string, number>())

  // The devices as they open: a join clicked before they did waits for them.
  const opening = useRef<Promise<Devices | undefined>>(Promise.resolve(undefined))

  useEffect(() => {
    let cancelled = false
    gone.current = false
    opening.current = openDevices().then((opened) => {
      if (cancelled) {
        stop([opened.microphone, opened.camera])
        return
      }
      own.current.push(opened.microphone, opened.camera)
      setDevices(opened)
      return opened
    })
    return () => {
      cancelled = true
      gone.current = true
      waiting.current.abort()
      call.current?.leave()
      call.current = undefined
      stop(own.current)
      own.current = []
    }
  }, [])

  useEffect(() => {
    for (const { member } of members) if (!seen.current.has(member)) seen.current.set(member, Date.now())
  }, [members])

  useEffect(() => {
    if (phase.kind !== 'in') return
    const timer = setInterval(() => void call.current?.connections().then(setConnections), connectionsEveryMs)
    return () => clearInterval(timer)
  }, [phase.kind])

  // What `joinCall` takes for who joins: nothing more for a member, a guest's token once let in, `undefined` for a guest
  // who was not.
  const admitted = async () => {
    if (!admission) return {}
    setPhase({ kind: 'waiting' })
    waiting.current = new AbortController()
    const guest = await admission(waiting.current.signal).then(
      (token) => token,
      (error: unknown) => {
        if (!(error instanceof NotLetIn)) throw error
        setPhase({ kind: 'left', reason: error.reason })
        return
      },
    )
    return guest === undefined ? undefined : { guest }
  }

  const keep = (next: Devices) => {
    setDevices(next)
    opening.current = Promise.resolve(next)
  }
  // Stops the devices the call does not let the member send, and gives the others.
  const keepAllowed = async (joined: Call) => {
    const opened = await opening.current
    if (!opened) return
    const { devices: allowed, unused } = devicesToSend(opened, joined.maySend)
    stop(unused.map((source) => opened[source]))
    keep(allowed)
    await Promise.all(unused.map((source) => joined.unpublish(source)))
    return allowed
  }
  // Whether the call took the tracks.
  const send = async (joined: Call, tracks: Partial<Record<CallTrackSource, MediaStreamTrack>>) => {
    const { PublishRefused } = await import('@protobase/client/calls')
    const refused = await joined.publish(tracks, { simulcast: true }).then(
      () => false,
      (error: unknown) => {
        if (!(error instanceof PublishRefused)) throw error
        return true
      },
    )
    setRefusedSending(refused)
    return !refused
  }

  const join = useCallback(async () => {
    const guest = await admitted()
    if (!guest || gone.current) return
    setPhase({ kind: 'joining' })
    client.current = await import('@protobase/client/calls')
    const joined = await client.current.joinCall({
      url,
      ...guest,
      onLobby: setLobby,
      onTracks: setTracks,
      onMembers: setMembers,
      onState: (state) => {
        if (state.state === 'joined') {
          setMaySend(state.maySend)
          // In the call already: a new join or a resume, whose rights may be others. The first time, `join` goes on below.
          if (call.current) void keepAllowed(call.current)
        }
        if (state.state === 'joined' || state.state === 'resuming') setPhase({ kind: 'in', resuming: state.state === 'resuming' })
        if (state.state !== 'left') return
        call.current = undefined
        setPhase({ kind: 'left', reason: state.reason })
      },
    }).then(
      (made) => made,
      // A join that failed is left, and `onState` said why.
      () => undefined,
    )
    if (!joined) return
    if (gone.current) return joined.leave()
    call.current = joined
    const allowed = await keepAllowed(joined)
    if (!allowed) return
    const { microphone, camera } = allowed
    const sending = { ...(microphone && { microphone }), ...(camera && { camera }) }
    if (!(await send(joined, sending))) return
    if (sending.microphone) joined.mute('microphone', !microphoneOn)
    if (sending.camera) joined.mute('camera', !cameraOn)
  }, [url, admission, microphoneOn, cameraOn])

  // Serialize capture with permissions changes and other device opens. Keep the old track until
  // every sender has accepted its replacement, including when a headset changes both inputs.
  const switchInput = async (source: DeviceSource, id: string) => {
    const joined = call.current
    const changed = opening.current.then(async (open) => {
      const old = open?.[source]
      if (!old || !joined || call.current !== joined || !joined.maySend.includes(source)) return open
      const stream = await navigator.mediaDevices.getUserMedia({ [old.kind]: id ? { deviceId: { exact: id } } : true })
      const track = stream.getTracks()[0]!
      try {
        if (call.current !== joined || !joined.maySend.includes(source)) return open
        await joined.replace(source, track)
        if (call.current !== joined) return open
        old.stop()
        own.current = own.current.filter((item) => item !== old)
        own.current.push(track)
        const next = { ...open, [source]: track }
        setDevices(next)
        return next
      } finally {
        if (!own.current.includes(track)) track.stop()
      }
    })
    const before = opening.current
    opening.current = changed.catch(() => before)
    await changed
  }

  // A device that does not run, as one stopped while the call did not take it, opens on the press that turns it on, so
  // nobody is heard or seen without asking for it.
  const reopening = useRef(new Set<DeviceSource>())
  const reopen = async (source: DeviceSource, joined: Call) => {
    if (reopening.current.has(source)) return
    reopening.current.add(source)
    // One after the other, so each adds its device to those open by then.
    opening.current = opening.current.then((open) => open && openDevice(open, source)).finally(() => reopening.current.delete(source))
    const opened = await opening.current
    const track = opened?.[source]
    if (call.current !== joined) return stop([track])
    own.current.push(track)
    setDevices(opened)
    if (track) await send(joined, { [source]: track })
  }
  const toggle = (source: DeviceSource, isOn: boolean, setOn: (on: boolean) => void) => {
    const track = devices?.[source]
    const next = !(track && isOn)
    setOn(next)
    if (track) {
      track.enabled = next
      call.current?.mute(source, !next)
      return
    }
    if (call.current) void reopen(source, call.current)
  }
  const toggleMicrophone = () => toggle('microphone', microphoneOn, setMicrophoneOn)
  const toggleCamera = () => toggle('camera', cameraOn, setCameraOn)

  const stopSharing = useCallback(async (shared: { video: MediaStreamTrack; audio?: MediaStreamTrack }) => {
    setScreen(undefined)
    stop([shared.video, shared.audio])
    await call.current?.unpublish('screen')
    if (shared.audio) await call.current?.unpublish('screen-audio')
  }, [])

  const toggleScreen = useCallback(async () => {
    if (screen) return stopSharing(screen)
    let display: MediaStream
    try {
      display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: maySend?.includes('screen-audio') ?? false })
    } catch (error) {
      // The person closed the browser's picker without sharing.
      if (error instanceof DOMException && error.name === 'NotAllowedError') return
      throw error
    }
    const shared = { video: display.getVideoTracks()[0]!, ...(maySend?.includes('screen-audio') && display.getAudioTracks()[0] && { audio: display.getAudioTracks()[0] }) }
    own.current.push(shared.video, shared.audio)
    shared.video.addEventListener('ended', () => void stopSharing(shared))
    await call.current?.publish({ screen: shared.video, ...(shared.audio && { 'screen-audio': shared.audio }) })
    setScreen(shared)
  }, [screen, stopSharing, maySend])

  const canShare = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'

  return {
    phase,
    call: call.current,
    client: phase.kind === 'in' ? client.current : undefined,
    devices,
    microphoneOn,
    cameraOn,
    tracks,
    members,
    connections,
    screen,
    refusedSending,
    maySend,
    seen: seen.current,
    self: call.current?.member,
    /** The lobby, once the server tells a member who may invite of it. */
    lobby,
    guests: call.current?.guests,
    join,
    switchInput,
    toggleMicrophone,
    toggleCamera,
    ...(canShare && maySend?.includes('screen') && { toggleScreen }),
  }
}
