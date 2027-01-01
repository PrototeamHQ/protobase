import type { CallClientMessage, CallGuestLink, CallLeftReason, CallLobbyGuest, CallRosterMember, CallServerMessage, CallSound, CallTrackSource } from '@protobase/schema/internal'
import type { CallConnection } from './connection-stats'
import { guestRequests, type CallGuests } from './guest-requests'
import type { CallTrack, MediaLink, MediaLinkInput, PublishOptions } from './media-link'
import { peerLink } from './peer-link'
import { sfuLink } from './sfu-link'

/**
 * Where a call stands: `joined` with the sources the member may send, which a new join or a resume may change; `resuming`
 * while the link to Protobase is restored, with media still flowing.
 */
export type CallState = { state: 'connecting' } | { state: 'joined'; maySend: readonly CallTrackSource[] } | { state: 'resuming' } | { state: 'left'; reason: CallLeftReason; error?: unknown }

export type JoinCallOptions = {
  /**
   * The socket of the app's function that admits the member, such as `/api/functions/meeting?call=42`: a path on the
   * page's origin, or an absolute `http(s)` or `ws(s)` URL. The browser sends its session cookie with it.
   */
  url: string
  /** The receiving preference when the admitting function leaves it to the browser. Defaults to balanced. */
  sound?: CallSound
  /** A guest's token from `guestLobby`, with the lobby's `socketUrl` as `url`: the guest joins as themselves, whom no cookie names. */
  guest?: string
  /** With a member who may invite: who waits in the call's lobby, and its guest links, whenever that changes. */
  onLobby?: (lobby: { guests: CallLobbyGuest[]; links: CallGuestLink[] }) => void
  /** Every track of other members the member hears, whenever one comes, goes or its media arrives. */
  onTracks?: (tracks: CallTrack[]) => void
  /** Everyone in the call, the member too, in the order they came, whenever that changes. */
  onMembers?: (members: CallRosterMember[]) => void
  /** Who speaks how loudly, from 0 to 1, for the members whose level changed. */
  onSpeakers?: (speakers: { member: string; level: number }[]) => void
  onState?: (state: CallState) => void
  /** The media server stopped one of the member's own tracks, such as after a demotion. */
  onUnpublished?: (source: CallTrackSource) => void
  /** How long to wait before the `attempt`th try to restore a lost link. */
  retryDelayMs?: (attempt: number) => number
  /** How many tries in a row to restore a lost link, or to get in while the server fails, before the call is left. Default 8. */
  maxRetries?: number
  WebSocket?: typeof WebSocket
  createPeerConnection?: (configuration: RTCConfiguration) => RTCPeerConnection
}

export type Call = {
  /** The call, as the record's calls list it and `calls.remove` takes it. */
  readonly id: string
  /** The member themselves, as the app's function admitted them and `members` and `tracks` name them. */
  readonly member: string
  /** The sources the member may send: publishing another rejects. */
  readonly maySend: readonly CallTrackSource[]
  /** The member's participant in the media server. */
  readonly participant: string
  /** Everyone in the call now, the member too. */
  members: () => CallRosterMember[]
  /** Sends tracks under the sources they carry, such as `{ camera, microphone }`; rejects when the member may not. */
  publish: (tracks: Partial<Record<CallTrackSource, MediaStreamTrack>>, options?: PublishOptions) => Promise<void>
  /** Switches a published input without renegotiating. The caller owns both tracks and stops the old one after success. */
  replace: MediaLink['replace']
  unpublish: (source: CallTrackSource) => Promise<void>
  mute: (source: CallTrackSource, muted: boolean) => void
  /** How large remote video tracks are shown, so each sender or relay can fit the video. Use `hidden` for none. */
  view: (sids: string[], size: { width: number; height: number } | 'hidden') => void
  /** New ICE credentials, such as after a network change; a failed connection restarts by itself. */
  restartIce: () => Promise<void>
  leave: () => void
  /** The tracks of other members the member hears now. */
  tracks: () => CallTrack[]
  /** How each of the member's connections fares now: to each other member, or to the media server. */
  connections: () => Promise<CallConnection[]>
  /** With a member who may invite: guest links, and letting the lobby's guests in. */
  guests: CallGuests
}

const backoff = (attempt: number) => Math.min(10_000, 500 * 2 ** attempt)

const socketUrl = (url: string) => {
  const resolved = new URL(url, globalThis.location?.href)
  resolved.protocol = resolved.protocol.replace(/^http/, 'ws')
  return resolved.href
}

/** Close codes after which the member is out of the call: left, or refused by the app. */
const leftCodes: Record<number, CallLeftReason> = { 1000: 'ended', 1008: 'removed' }
/** Close codes of a server that failed, or was too busy, for now: getting in is tried again. */
const failedCodes = new Set([1011, 1013])

/**
 * Joins a call through the app's function socket and resolves once the member is in it. Media flows over plain
 * `RTCPeerConnection`s, to the media server or straight to the other members, as the app's calls are configured;
 * Protobase relays their offers and answers and decides who is in the call and who hears whom. A lost socket, such as during a deploy, is restored with the browser's own state while
 * media keeps flowing; when the media server no longer knows the member, the call is joined again with the same tracks.
 */
export const joinCall = (options: JoinCallOptions): Promise<Call> => {
  const WebSocketOf = options.WebSocket ?? WebSocket
  const retryDelay = options.retryDelayMs ?? backoff
  const maxRetries = options.maxRetries ?? 8
  const url = socketUrl(options.url)

  let sound: CallSound
  let sampling: ReturnType<typeof setInterval> | undefined
  let socket: WebSocket
  let link: MediaLink | undefined
  let participant = ''
  let member = ''
  let maySend: readonly CallTrackSource[] = []
  let callId = ''
  let members: CallRosterMember[] = []
  let remote: CallTrack[] = []
  let ended = false
  let rejoin = false
  // Whether the socket reached the server, and whether the server took the resume it sent.
  let opened = false
  let resumedSinceOpen = false
  let restart = false
  let failures = 0
  let chain: Promise<void> = Promise.resolve()
  let joined: { resolve: (call: Call) => void; reject: (error: unknown) => void }
  const result = new Promise<Call>((resolve, reject) => (joined = { resolve, reject }))

  const send = (message: CallClientMessage) => {
    if (socket.readyState === WebSocketOf.OPEN) socket.send(JSON.stringify(message))
  }
  const requests = guestRequests(send)
  const guest = options.guest !== undefined ? { guest: options.guest } : {}
  const setState = (state: CallState) => options.onState?.(state)

  const end = (reason: CallLeftReason, error?: unknown) => {
    if (ended) return
    ended = true
    clearInterval(sampling)
    globalThis.removeEventListener?.('online', online)
    link?.close()
    link = undefined
    if (socket.readyState === WebSocketOf.OPEN || socket.readyState === WebSocketOf.CONNECTING) socket.close(1000)
    joined.reject(error ?? new Error(`The call was left: ${reason}`))
    setState({ state: 'left', reason, ...(error !== undefined && { error }) })
  }

  // The link the call's mode needs: to a media server, or to each other member.
  const newLink = (joined: Extract<CallServerMessage, { type: 'joined' }>) => {
    const input: MediaLinkInput = {
      iceServers: joined.iceServers,
      sound: () => sound,
      onPathLost: reconnect,
      send,
      onTracks: (tracks) => {
        remote = tracks
        if (ended || !tracks.some((track) => track.kind === 'audio')) {
          clearInterval(sampling)
          sampling = undefined
        } else if (!sampling) {
          sampling = setInterval(() => {
            if (socket.readyState === WebSocketOf.OPEN && !restart) void link?.connections().catch(() => {})
          }, 3000)
        }
        options.onTracks?.(tracks)
      },
      onUnpublished: (source) => options.onUnpublished?.(source),
      ...(options.createPeerConnection && { createPeerConnection: options.createPeerConnection }),
    }
    return joined.mode === 'peer' ? peerLink(joined.participant, input) : sfuLink(input)
  }

  const handle = async (message: CallServerMessage) => {
    switch (message.type) {
      case 'joined': {
        const before = link?.sending()
        link?.close()
        participant = message.participant
        member = message.member
        sound = message.sound ?? options.sound ?? 'balanced'
        maySend = message.publish
        callId = message.call
        restart = false
        link = newLink(message)
        failures = 0
        setState({ state: 'joined', maySend })
        joined.resolve(call)
        // A rejoin sends the same tracks again, those it still may, outside the message chain, since its answer is a later message.
        for (const [source, { track, simulcast }] of before ?? []) if (maySend.includes(source)) void call.publish({ [source]: track }, { simulcast }).catch((error: unknown) => end('ended', error))
        return
      }
      case 'resumed': {
        // Consume only this socket's request. Another path can be lost while the link resumes.
        const shouldRestart = restart
        restart = false
        resumedSinceOpen = true
        failures = 0
        sound = message.sound ?? options.sound ?? 'balanced'
        maySend = message.publish
        setState({ state: 'joined', maySend })
        await link?.resumed(shouldRestart, message.iceServers)
        return
      }
      case 'speakers':
        options.onSpeakers?.(message.speakers)
        return
      case 'members':
        members = message.members
        options.onMembers?.(members)
        return
      case 'left':
        if (message.reason === 'rejoin') rejoin = true
        else end(message.reason)
        return
      case 'lobby':
        options.onLobby?.({ guests: message.guests, links: message.links })
        return
      default:
        if (requests.receive(message)) return
        await link?.receive(message)
    }
  }

  // A handover can strand the socket without a close event. Coalesce losses from several peers.
  const reconnect = () => {
    if (ended || !link || restart) return
    restart = true
    if (socket.readyState !== WebSocketOf.OPEN || globalThis.navigator?.onLine === false) return
    replaceSocket()
  }
  const online = () => {
    if (link && !ended && (restart || failures === 0)) {
      restart = true
      replaceSocket()
    }
  }
  const replaceSocket = () => {
    socket.onclose = socket.onmessage = socket.onopen = null
    socket.close()
    requests.lost()
    setState({ state: 'resuming' })
    connect('resume')
  }

  const connect = (mode: 'join' | 'resume') => {
    opened = false
    resumedSinceOpen = false
    const current = new WebSocketOf(url)
    socket = current
    // The browser can report online before the new interface can route packets. A pending
    // handshake on the old route can outlast the entire resume window.
    const opening = restart ? setTimeout(() => {
      if (current === socket && current.readyState === WebSocketOf.CONNECTING) current.close()
    }, 2000) : undefined
    socket.onopen = () => {
      clearTimeout(opening)
      opened = true
      chain = chain.then(async () => {
        const resume = mode === 'resume' && link ? await link.resumeState(participant) : undefined
        if (socket !== current || ended) return
        send(resume ? { type: 'resume', call: callId, ...resume, ...guest } : { type: 'join', ...guest })
      })
    }
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as CallServerMessage
      chain = chain.then(() => socket === current && !ended ? handle(message) : undefined).catch((error: unknown) => end('ended', error))
    }
    socket.onclose = (event) => {
      clearTimeout(opening)
      requests.lost()
      chain = chain.then(() => { if (socket === current) closed(mode, event.code) })
    }
  }

  const closed = (mode: 'join' | 'resume', code: number) => {
    if (ended) return
    if (rejoin) {
      rejoin = false
      return connect('join')
    }
    const left = leftCodes[code]
    if (left) return end(left)
    if (!participant && !failedCodes.has(code)) return end('refused')
    failures++
    if (failures > maxRetries) return end(participant ? 'ended' : 'unavailable')
    setState(participant ? { state: 'resuming' } : { state: 'connecting' })
    // A resume the server got but did not take is not tried again: the member joins anew with the same tracks. One that
    // never reached a server, such as during a deploy, is tried again.
    const next = mode === 'resume' && opened && !resumedSinceOpen ? 'join' : 'resume'
    const lost = socket
    setTimeout(() => {
      if (!ended && socket === lost) connect(next)
    }, retryDelay(failures - 1))
  }

  const call: Call = {
    get id() {
      return callId
    },
    get member() {
      return member
    },
    get maySend() {
      return maySend
    },
    get participant() {
      return participant
    },
    members: () => members,
    publish: async (tracks, publishOptions) => {
      if (!link) throw new Error('The call was left')
      await link.publish(tracks, publishOptions)
    },
    replace: async (source, track) => {
      if (!link) throw new Error('The call was left')
      await link.replace(source, track)
    },
    unpublish: async (source) => {
      await link?.unpublish(source)
    },
    mute: (source, muted) => link?.mute(source, muted),
    view: (sids, size) => send(size === 'hidden' ? { type: 'view', sids, width: 0, height: 0, hidden: true } : { type: 'view', sids, ...size }),
    restartIce: async () => {
      await link?.restartIce()
    },
    leave: () => {
      if (ended) return
      send({ type: 'leave' })
      end('ended')
    },
    tracks: () => remote,
    connections: async () => (link ? link.connections() : []),
    guests: requests.guests,
  }

  setState({ state: 'connecting' })
  globalThis.addEventListener?.('online', online)
  connect('join')
  return result
}
