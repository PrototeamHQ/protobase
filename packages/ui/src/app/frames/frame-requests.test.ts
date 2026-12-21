import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@protobase/client'
import type { FrameSpec } from '@protobase/layout'
import { handleFrameRequest, type FrameHandlers } from './frame-requests'
import type { HostSend } from './frame-session'

const spec: FrameSpec = { needs: 'record', actions: ['approve'], tickets: ['console_ticket'], height: { min: 240 }, phone: 'frame' }

const handlers = (over: Partial<FrameHandlers> = {}): FrameHandlers => ({
  height: vi.fn(),
  action: vi.fn(async () => ({ ok: true })),
  navigate: vi.fn(() => true),
  href: vi.fn((destination) => ('href' in destination ? destination.href : undefined)),
  focus: vi.fn(),
  ticket: vi.fn(async () => 't-1'),
  ...over,
})

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('handleFrameRequest', () => {
  it('runs a declared action and answers how it went', async () => {
    const sent: HostSend[] = []
    const given = handlers()
    handleFrameRequest({ kind: 'action.run', id: 'r1', name: 'approve', read: 'tasks', key: '7' }, spec, given, (message) => sent.push(message))
    await settled()
    expect(given.action).toHaveBeenCalledWith({ name: 'approve', read: 'tasks', key: '7' })
    expect(sent).toEqual([{ kind: 'action.done', id: 'r1', ok: true }])
  })

  it('refuses an action or ticket the frame did not declare, and form values outside a form', async () => {
    const sent: HostSend[] = []
    const given = handlers()
    handleFrameRequest({ kind: 'action.run', id: 'r1', name: 'delete' }, spec, given, (message) => sent.push(message))
    handleFrameRequest({ kind: 'ticket', id: 'r2', function: 'admin_token' }, spec, given, (message) => sent.push(message))
    handleFrameRequest({ kind: 'form.set', value: 'x' }, spec, given, (message) => sent.push(message))
    await settled()
    expect(given.action).not.toHaveBeenCalled()
    expect(given.ticket).not.toHaveBeenCalled()
    expect(sent).toEqual([
      { kind: 'error', code: 'undeclared-action', about: 'delete' },
      { kind: 'action.done', id: 'r1', ok: false, problem: '"delete" is not one of the frame\'s actions' },
      { kind: 'error', code: 'undeclared-ticket', about: 'admin_token' },
      { kind: 'ticket.done', id: 'r2', ok: false, problem: '"admin_token" is none of the frame\'s ticket functions or sockets' },
      { kind: 'error', code: 'no-form', about: 'form.set' },
    ])
  })

  it("asks the app for a ticket of one of the frame's sockets, which opens it as the person", async () => {
    const sent: unknown[] = []
    const given = handlers()
    handleFrameRequest({ kind: 'ticket', id: 'r1', function: 'console' }, { ...spec, sockets: ['console'] }, given, (message) => sent.push(message))
    await vi.waitFor(() => expect(sent).toEqual([{ kind: 'ticket.done', id: 'r1', ok: true, ticket: 't-1' }]))
    expect(given.ticket).toHaveBeenCalledWith('console', undefined, undefined)
  })

  it("passes a socket's params on to seal into its ticket, and refuses params to a ticket function of the frame's", async () => {
    const sent: HostSend[] = []
    const given = handlers()
    handleFrameRequest({ kind: 'ticket', id: 'r1', function: 'console', params: { vm_id: 'vm-1' } }, { ...spec, sockets: ['console'] }, given, (message) => sent.push(message))
    handleFrameRequest({ kind: 'ticket', id: 'r2', function: 'console_ticket', params: { vm_id: 'vm-1' } }, spec, given, (message) => sent.push(message))
    await vi.waitFor(() => expect(sent).toHaveLength(2))
    expect(given.ticket).toHaveBeenCalledTimes(1)
    expect(given.ticket).toHaveBeenCalledWith('console', undefined, { vm_id: 'vm-1' })
    expect(sent).toEqual([
      { kind: 'ticket.done', id: 'r2', ok: false, problem: 'console_ticket is a ticket function, which takes a body, not params' },
      { kind: 'ticket.done', id: 'r1', ok: true, ticket: 't-1' },
    ])
  })

  it('passes on the problem a ticket function refused with', async () => {
    const sent: unknown[] = []
    const refused = new ApiError({ type: 'urn:problem:conflict', title: 'Conflict', status: 409, detail: 'The machine is stopped' })
    const untitled = new ApiError({ type: 'urn:problem:conflict', title: 'Conflict', status: 409 })
    handleFrameRequest({ kind: 'ticket', id: 'r1', function: 'console_ticket' }, spec, handlers({ ticket: async () => Promise.reject(refused) }), (message) => sent.push(message))
    handleFrameRequest({ kind: 'ticket', id: 'r2', function: 'console_ticket' }, spec, handlers({ ticket: async () => Promise.reject(untitled) }), (message) => sent.push(message))
    await vi.waitFor(() => expect(sent).toHaveLength(2))
    expect(sent).toEqual([
      { kind: 'ticket.done', id: 'r1', ok: false, problem: 'The machine is stopped' },
      { kind: 'ticket.done', id: 'r2', ok: false, problem: 'Conflict' },
    ])
  })

  it('hands out a declared ticket, and says when none came', async () => {
    const sent: HostSend[] = []
    handleFrameRequest({ kind: 'ticket', id: 'r1', function: 'console_ticket', body: { vm: 3 } }, spec, handlers(), (message) => sent.push(message))
    handleFrameRequest({ kind: 'ticket', id: 'r2', function: 'console_ticket' }, spec, handlers({ ticket: async () => Promise.reject(new Error('down')) }), (message) => sent.push(message))
    await settled()
    expect(sent).toEqual([
      { kind: 'ticket.done', id: 'r1', ok: true, ticket: 't-1' },
      { kind: 'ticket.done', id: 'r2', ok: false, problem: 'console_ticket gave no ticket' },
    ])
  })

  it('reads a sibling of the file it opened, and none where it opened no file', async () => {
    const sent: HostSend[] = []
    const content = new Blob(['# Report'])
    const file = vi.fn(async (name: string) => (name === 'report.md' ? content : Promise.reject(new Error('no sibling'))))
    handleFrameRequest({ kind: 'file.read', id: 'r1', name: 'report.md' }, spec, handlers({ file }), (message) => sent.push(message))
    handleFrameRequest({ kind: 'file.read', id: 'r2', name: 'secret.txt' }, spec, handlers({ file }), (message) => sent.push(message))
    handleFrameRequest({ kind: 'file.read', id: 'r3', name: 'report.md' }, spec, handlers(), (message) => sent.push(message))
    await settled()
    expect(sent).toEqual([
      { kind: 'file.done', id: 'r3', ok: false, problem: 'The frame opened no file, so it has no siblings' },
      { kind: 'file.done', id: 'r1', ok: true, content },
      { kind: 'file.done', id: 'r2', ok: false, problem: 'secret.txt could not be read' },
    ])
  })

  it('tells the frame a destination the app cannot follow', () => {
    const sent: HostSend[] = []
    handleFrameRequest({ kind: 'navigate', newTab: false, href: 'javascript:alert(1)' }, spec, handlers({ navigate: () => false }), (message) => sent.push(message))
    expect(sent).toEqual([{ kind: 'error', code: 'bad-destination' }])
  })

  it('answers the addresses of the links a frame asks for, in order, and none for one the app cannot follow', () => {
    const sent: HostSend[] = []
    handleFrameRequest({ kind: 'links', id: 'r1', destinations: [{ href: 'https://example.com' }, { to: { kind: 'record' } }, null] }, spec, handlers(), (message) => sent.push(message))
    expect(sent).toEqual([{ kind: 'links.done', id: 'r1', hrefs: ['https://example.com', null, null] }])
  })
})
