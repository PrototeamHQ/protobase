import { describe, expect, it } from 'vitest'
import { isSocketTicket, sealSocketTicket, socketTicketSeconds, socketTicketUseSeconds, spentTickets, ticketedRequest } from './socket-ticket'

const secret = 'test-secret-test-secret-test-secret-1234'
const page = new Headers({ cookie: 'session=abc', authorization: 'Bearer page-token', origin: 'https://app.example.com' })
const upgrade = new Request('https://app.example.com/api/functions/console?ticket=x', { headers: { origin: 'null', upgrade: 'websocket' } })
const at = Date.parse('2026-08-01T00:00:00Z')

describe('a socket ticket', () => {
  it("opens its function's socket as the page that asked, from no other origin, and holds nothing its holder can read", async () => {
    const ticket = await sealSocketTicket(secret, 'console', page, { now: at })
    expect(isSocketTicket(ticket)).toBe(true)
    expect(ticket).not.toContain('abc')
    const request = await ticketedRequest(secret, upgrade, 'console', ticket, at + 30_000)
    expect(request.headers.get('cookie')).toBe('session=abc')
    expect(request.headers.get('authorization')).toBe('Bearer page-token')
    expect(request.headers.get('origin')).toBeNull()
    expect(request.headers.get('upgrade')).toBe('websocket')
  })

  it('opens a socket only within a minute', async () => {
    const ticket = await sealSocketTicket(secret, 'console', page, { now: at })
    await expect(ticketedRequest(secret, upgrade, 'console', ticket, at + 61_000)).rejects.toThrow('This socket ticket is too old')
  })

  it('is remembered as used well past the last moment it could open a socket', async () => {
    let now = at
    const { spend } = spentTickets(() => now)
    expect(await spend('one')).toBe(true)
    now = at + socketTicketSeconds * 1000 + 5_000
    expect(await spend('one')).toBe(false)
    expect(socketTicketUseSeconds).toBeGreaterThan(socketTicketSeconds)
  })

  it("opens its socket with the params it sealed as the request's whole query, none of the holder's own", async () => {
    const ticket = await sealSocketTicket(secret, 'console', page, { params: { vm_id: 'vm-1' }, now: at })
    expect(ticket).not.toContain('vm-1')
    const own = new Request(`https://app.example.com/api/functions/console?vm_id=vm-2&extra=1&ticket=${ticket}`, { headers: { upgrade: 'websocket' } })
    const request = await ticketedRequest(secret, own, 'console', ticket, at)
    expect(new URL(request.url).search).toBe('?vm_id=vm-1')
    const bare = await ticketedRequest(secret, own, 'console', await sealSocketTicket(secret, 'console', page, { now: at }), at)
    expect(new URL(bare.url).search).toBe('')
  })

  it("opens no other function's socket, and refuses a ticket another secret sealed or that was changed", async () => {
    const ticket = await sealSocketTicket(secret, 'console', page, { now: at })
    await expect(ticketedRequest(secret, upgrade, 'logs', ticket, at)).rejects.toThrow('opens the socket of console, not logs')
    await expect(ticketedRequest('another-secret-another-secret-1234567', upgrade, 'console', ticket, at)).rejects.toThrow('not one the app made')
    // In the middle, where every character counts: a ticket's end can already be what it would be changed to
    const changed = `${ticket.slice(0, 30)}${ticket[30] === 'A' ? 'B' : 'A'}${ticket.slice(31)}`
    await expect(ticketedRequest(secret, upgrade, 'console', changed, at)).rejects.toThrow('not one the app made')
    expect(isSocketTicket('my-own-ticket')).toBe(false)
  })
})
