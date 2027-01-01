import { describe, expect, it, vi } from 'vitest'
import type { CallServerMessage } from '@protobase/schema/internal'
import { joinCall, type CallState, type JoinCallOptions } from './join-call'

// Sockets the call opens, which the test answers as the server would.
const fakeSockets = () => {
  const opened: FakeSocket[] = []
  class FakeSocket {
    static OPEN = 1
    static CONNECTING = 0
    /** Off, a new socket never opens, as one to a server that is not up. */
    static reachable = true
    readyState = 0
    sent: unknown[] = []
    onopen?: () => void
    onmessage?: (event: { data: string }) => void
    onclose?: (event: { code: number }) => void
    constructor(readonly url: string) {
      opened.push(this)
      if (!FakeSocket.reachable) return
      queueMicrotask(() => {
        this.readyState = 1
        this.onopen?.()
      })
    }
    send(data: string) {
      this.sent.push(JSON.parse(data))
    }
    close() {
      this.readyState = 3
    }
    receive(message: CallServerMessage) {
      this.onmessage?.({ data: JSON.stringify(message) })
    }
    drop(code: number) {
      this.readyState = 3
      this.onclose?.({ code })
    }
  }
  return { opened, WebSocket: FakeSocket as unknown as typeof WebSocket, reachable: (reachable: boolean) => (FakeSocket.reachable = reachable) }
}

// A peer connection that has agreed on descriptions and never offers.
const fakePeerConnection = () =>
  ({ getTransceivers: () => [], signalingState: 'stable', localDescription: { sdp: 'v=0 offer' }, remoteDescription: { sdp: 'v=0 answer' }, close: vi.fn() }) as unknown as RTCPeerConnection

const start = (more: Partial<JoinCallOptions> = {}) => {
  const { opened, WebSocket, reachable } = fakeSockets()
  const states: CallState[] = []
  const call = joinCall({ url: 'https://app.example.com/api/functions/meeting?call=1', WebSocket, createPeerConnection: fakePeerConnection, onState: (state) => void states.push(state), retryDelayMs: () => 0, ...more })
  return { opened, states, call, reachable }
}

describe('joining a call', () => {
  it('joins over the function socket and resolves once joined', async () => {
    const { opened, call, states } = start()
    await vi.waitFor(() => expect(opened[0]?.sent).toEqual([{ type: 'join' }]))
    expect(opened[0]!.url).toBe('wss://app.example.com/api/functions/meeting?call=1')
    opened[0]!.receive({ type: 'joined', call: '7', mode: 'sfu', member: 'ann', publish: ['microphone'], participant: 'PA_ann', iceServers: [] })
    // Who the member is in the call, apart from their id in the media server, and what they may send.
    expect(await call).toMatchObject({ participant: 'PA_ann', member: 'ann', maySend: ['microphone'] })
    expect(states).toEqual([{ state: 'connecting' }, { state: 'joined', maySend: ['microphone'] }])
  })

  it('resumes on a new socket with the browser\'s state after a lost one', async () => {
    const { opened, call, states } = start()
    await vi.waitFor(() => expect(opened[0]?.sent).toHaveLength(1))
    opened[0]!.receive({ type: 'joined', call: '7', mode: 'sfu', member: 'ann', publish: ['microphone'], participant: 'PA_ann', iceServers: [] })
    await call
    opened[0]!.drop(1012)
    await vi.waitFor(() => expect(opened[1]?.sent).toEqual([{ type: 'resume', call: '7', participant: 'PA_ann', offer: 'v=0 offer', answer: 'v=0 answer', tracks: [] }]))
    opened[1]!.receive({ type: 'resumed', publish: ['microphone', 'screen'] })
    await vi.waitFor(() => expect(states.map((state) => state.state)).toEqual(['connecting', 'joined', 'resuming', 'joined']))
    // The function ran again for the resume, and lets the member send more.
    expect(states.at(-1)).toEqual({ state: 'joined', maySend: ['microphone', 'screen'] })
    expect((await call).maySend).toEqual(['microphone', 'screen'])
  })

  it('abandons a handshake stranded on the old route and stops following the network on leave', async () => {
    const network = new EventTarget()
    vi.stubGlobal('addEventListener', network.addEventListener.bind(network))
    vi.stubGlobal('removeEventListener', network.removeEventListener.bind(network))
    try {
      const { opened, call, reachable } = start()
      opened[0]!.receive({ type: 'joined', call: '7', mode: 'peer', member: 'ann', publish: [], participant: 'ann', iceServers: [] })
      const member = await call
      vi.useFakeTimers()
      reachable(false)
      network.dispatchEvent(new Event('online'))
      expect(opened[1]!.readyState).toBe(0)
      await vi.advanceTimersByTimeAsync(2000)
      expect(opened[1]!.readyState).toBe(3)
      reachable(true)
      opened[1]!.drop(1006)
      await vi.advanceTimersByTimeAsync(1)
      expect(opened[2]?.sent).toEqual([{ type: 'resume', call: '7', participant: 'ann', tracks: [] }])
      member.leave()
      network.dispatchEvent(new Event('online'))
      expect(opened).toHaveLength(3)
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it.each(['peer', 'sfu'] as const)('resumes a disconnected %s path even while its socket stays open', async (mode) => {
    const pc = Object.assign(fakePeerConnection(), {
      iceConnectionState: 'disconnected' as const,
      restartIce: vi.fn(),
      getConfiguration: () => ({ bundlePolicy: 'max-bundle' }),
      setConfiguration: vi.fn(),
    })
    const { opened, call, states } = start({ createPeerConnection: () => pc })
    await vi.waitFor(() => expect(opened[0]?.sent).toHaveLength(1))
    opened[0]!.receive({ type: 'joined', call: '7', mode, member: 'ann', publish: [], participant: 'ann', iceServers: [] })
    await call
    if (mode === 'peer') opened[0]!.receive({ type: 'peers', members: ['bob'] })
    await vi.waitFor(() => expect(pc.oniceconnectionstatechange).toBeTypeOf('function'))
    pc.oniceconnectionstatechange!(new Event('iceconnectionstatechange'))
    pc.oniceconnectionstatechange!(new Event('iceconnectionstatechange'))
    expect(opened).toHaveLength(2)
    expect(opened[0]!.readyState).toBe(3)
    await vi.waitFor(() => expect(opened[1]?.sent).toEqual([expect.objectContaining({ type: 'resume', participant: 'ann' })]))
    const iceServers = [{ urls: ['turn:relay.example.org'], username: 'new', credential: 'fresh' }]
    opened[1]!.receive({ type: 'resumed', publish: [], iceServers })
    await vi.waitFor(() => expect(pc.restartIce).toHaveBeenCalledTimes(1))
    if (mode === 'sfu') expect(pc.setConfiguration).toHaveBeenCalledWith({ bundlePolicy: 'max-bundle', iceServers })
    expect(states.map(({ state }) => state)).toEqual(['connecting', 'joined', 'resuming', 'joined'])
    ;(await call).leave()
  })

  it.each(['online', 'disconnected'])('keeps a second restart requested by %s during resume', async (event) => {
    const network = new EventTarget()
    vi.stubGlobal('addEventListener', network.addEventListener.bind(network))
    vi.stubGlobal('removeEventListener', network.removeEventListener.bind(network))
    try {
      const pc = Object.assign(fakePeerConnection(), { iceConnectionState: 'disconnected' as const, restartIce: vi.fn() })
      const { opened, call } = start({ createPeerConnection: () => pc })
      opened[0]!.receive({ type: 'joined', call: '7', mode: 'sfu', member: 'ann', publish: [], participant: 'ann', iceServers: [] })
      const member = await call
      const online = () => network.dispatchEvent(new Event('online'))
      pc.restartIce.mockImplementationOnce(() => {
        if (event === 'online') online()
        else pc.oniceconnectionstatechange!(new Event('iceconnectionstatechange'))
      })
      online()
      for (const index of [1, 2]) {
        await vi.waitFor(() => expect(opened[index]?.sent).toEqual([expect.objectContaining({ type: 'resume' })]))
        opened[index]!.receive({ type: 'resumed', publish: [] })
      }
      await vi.waitFor(() => expect(pc.restartIce).toHaveBeenCalledTimes(2))
      member.leave()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('tries a resume again when it reached no server', async () => {
    const { opened, call, reachable } = start()
    await vi.waitFor(() => expect(opened[0]?.sent).toHaveLength(1))
    opened[0]!.receive({ type: 'joined', call: '7', mode: 'sfu', member: 'ann', publish: ['microphone'], participant: 'PA_ann', iceServers: [] })
    await call
    reachable(false)
    opened[0]!.drop(1012)
    await vi.waitFor(() => expect(opened).toHaveLength(2))
    reachable(true)
    opened[1]!.drop(1006)
    await vi.waitFor(() => expect(opened[2]?.sent).toEqual([expect.objectContaining({ type: 'resume' })]))
  })

  it('joins anew when a resume was not taken', async () => {
    const { opened, call } = start()
    await vi.waitFor(() => expect(opened[0]?.sent).toHaveLength(1))
    opened[0]!.receive({ type: 'joined', call: '7', mode: 'sfu', member: 'ann', publish: ['microphone'], participant: 'PA_ann', iceServers: [] })
    await call
    opened[0]!.drop(1012)
    await vi.waitFor(() => expect(opened[1]?.sent).toHaveLength(1))
    opened[1]!.drop(4000)
    await vi.waitFor(() => expect(opened[2]?.sent).toEqual([{ type: 'join' }]))
  })

  it('leaves the call when the app refuses the member, and rejects a join it refused', async () => {
    const joined = start()
    await vi.waitFor(() => expect(joined.opened[0]?.sent).toHaveLength(1))
    joined.opened[0]!.receive({ type: 'joined', call: '7', mode: 'sfu', member: 'ann', publish: ['microphone'], participant: 'PA_ann', iceServers: [] })
    await joined.call
    joined.opened[0]!.drop(1008)
    await vi.waitFor(() => expect(joined.states.at(-1)).toEqual({ state: 'left', reason: 'removed' }))

    const refused = start()
    await vi.waitFor(() => expect(refused.opened).toHaveLength(1))
    refused.opened[0]!.drop(1006)
    await expect(refused.call).rejects.toThrow('The call was left: refused')
  })

  it('knows its call and who is in it, the member too', async () => {
    const onMembers = vi.fn()
    const { opened, call } = start({ onMembers })
    await vi.waitFor(() => expect(opened[0]?.sent).toHaveLength(1))
    opened[0]!.receive({ type: 'joined', call: '7', mode: 'peer', member: 'ann', publish: ['microphone'], participant: 'ann', iceServers: [] })
    const joined = await call
    const members = [{ member: 'ann', joined_at: '2026-10-29T10:00:00.000Z' }, { member: 'bob', joined_at: '2026-10-29T10:00:01.000Z' }]
    opened[0]!.receive({ type: 'members', members })
    await vi.waitFor(() => expect(onMembers).toHaveBeenCalledWith(members))
    expect(joined.id).toBe('7')
    expect(joined.members()).toEqual(members)
  })

  it('leaves with the reason the server refused the member for, such as a full call', async () => {
    const { opened, call, states } = start()
    await vi.waitFor(() => expect(opened[0]?.sent).toHaveLength(1))
    opened[0]!.receive({ type: 'left', reason: 'full' })
    opened[0]!.drop(1008)
    await expect(call).rejects.toThrow('The call was left: full')
    expect(states.at(-1)).toEqual({ state: 'left', reason: 'full' })
  })

  it('tries to get in again while the server fails, then leaves as unavailable', async () => {
    const { opened, call, states } = start({ maxRetries: 2 })
    for (const index of [0, 1, 2]) {
      await vi.waitFor(() => expect(opened[index]?.sent).toEqual([{ type: 'join' }]))
      opened[index]!.drop(1011)
    }
    await expect(call).rejects.toThrow('The call was left: unavailable')
    expect(states.map((state) => state.state)).toEqual(['connecting', 'connecting', 'connecting', 'left'])
  })

  it("sends a guest's token in their join and resume, and nowhere else", async () => {
    const { opened, call } = start({ url: 'https://app.example.com/api/calls/guests/socket', guest: 'pbg_eve' })
    await vi.waitFor(() => expect(opened[0]?.sent).toEqual([{ type: 'join', guest: 'pbg_eve' }]))
    expect(opened[0]!.url).not.toContain('pbg_eve')
    opened[0]!.receive({ type: 'joined', call: '7', mode: 'sfu', member: 'eve', publish: ['microphone'], participant: 'PA_eve', iceServers: [] })
    await call
    opened[0]!.drop(1012)
    await vi.waitFor(() => expect(opened[1]?.sent).toEqual([expect.objectContaining({ type: 'resume', call: '7', guest: 'pbg_eve' })]))
  })

  it("tells a member who invites of the lobby, and pairs the server's answers with their guest requests", async () => {
    const lobbies: unknown[] = []
    const { opened, call } = start({ onLobby: (lobby) => void lobbies.push(lobby) })
    await vi.waitFor(() => expect(opened[0]?.sent).toHaveLength(1))
    opened[0]!.receive({ type: 'joined', call: '7', mode: 'sfu', member: 'ann', publish: ['microphone'], participant: 'PA_ann', iceServers: [] })
    const joined = await call
    opened[0]!.receive({ type: 'lobby', guests: [{ guest: 'g1', name: 'Eve', since: 't' }], links: [] })
    await vi.waitFor(() => expect(lobbies).toEqual([{ guests: [{ guest: 'g1', name: 'Eve', since: 't' }], links: [] }]))
    const link = joined.guests.link({ publish: ['microphone'] })
    const admit = joined.guests.admit('g1')
    const deny = joined.guests.deny('g2')
    expect(opened[0]!.sent.slice(1)).toEqual([{ type: 'guest-link', publish: ['microphone'] }, { type: 'guest-decide', guest: 'g1', admit: true }, { type: 'guest-decide', guest: 'g2', admit: false }])
    const made = { id: 'l1', created_by: 'ann', publish: ['microphone' as const], expires_at: null }
    opened[0]!.receive({ type: 'guest-link', link: made, token: 'pbgl_x' })
    opened[0]!.receive({ type: 'guest-done' })
    opened[0]!.receive({ type: 'guest-refused', reason: 'gone' })
    expect(await link).toEqual({ link: made, token: 'pbgl_x' })
    await expect(admit).resolves.toBeUndefined()
    await expect(deny).rejects.toMatchObject({ name: 'GuestRefused', reason: 'gone' })
    const lost = joined.guests.remove('g1')
    opened[0]!.drop(1012)
    await expect(lost).rejects.toThrow('The link to the call was lost before the server answered')
  })
})
