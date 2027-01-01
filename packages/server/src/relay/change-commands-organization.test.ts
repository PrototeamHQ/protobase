import { describe, expect, it } from 'vitest'
import { changeCommands, organizationsNoticed } from './change-commands'
import type { RelayCommand } from './relay-commands'
import { relayModels } from './relay-models'
import { change, workspaceChannelsModel } from './testing/chat-models'

// A workspace's channels: a public one has no `member_ids` and reaches its whole organization, a private one lists its members.
const models = relayModels({ channels: { channels: { members: { field: 'member_ids', organization: 'when-null' } } } }, [workspaceChannelsModel()])
const none = new Set<string>()
const organizations = new Map([['o1', ['ann', 'bob']], ['o2', ['carl']]])
const shape = (commands: RelayCommand[]) => commands.map((command) => (command.kind === 'publish' ? (command.users ? `${command.event} ${command.users.join(',')}` : command.event) : `${command.kind} ${command.users.join(',')}`))

describe('changeCommands of a channel whose record reaches its organization when its members field is null', () => {
  it("adds every member of a new public channel's organization, and nobody of another", () => {
    const created = change('channels', 'create', { after: { id: 1, organization_id: 'o1', member_ids: null } })
    expect(shape(changeCommands(models, [created], none, organizations))).toEqual(['add ann,bob', 'joined ann,bob', 'add ann,bob', 'joined ann,bob', 'change'])
  })

  it("adds those it adds to their organization's people channel first, so the presence it now hears of reaches their open sockets", () => {
    const created = change('channels', 'create', { after: { id: 1, organization_id: 'o1', member_ids: null } })
    const adds = changeCommands(models, [created], none, organizations).filter((command) => command.kind !== 'publish' || command.event === 'joined')
    expect(adds.map((command) => (command.kind === 'publish' ? `joined ${String(command.payload.channel)}` : `${command.kind} ${command.channel}`))).toEqual(['add people/o1', 'joined people/o1', 'add channels/1', 'joined channels/1'])
  })

  it('adds nobody through an empty list, which is no null, and still notices the channel', () => {
    const created = change('channels', 'create', { after: { id: 2, organization_id: 'o1', member_ids: [] } })
    expect(shape(changeCommands(models, [created], none, organizations))).toEqual(['change'])
  })

  it('moves the organization out and the listed people in when a public channel turns private, and back', () => {
    const closed = change('channels', 'update', { before: { id: 1, organization_id: 'o1', member_ids: null }, after: { id: 1, organization_id: 'o1', member_ids: ['ann'] } })
    expect(shape(changeCommands(models, [closed], none, organizations))).toEqual(['change', 'remove bob'])
    const opened = change('channels', 'update', { before: { id: 1, organization_id: 'o1', member_ids: ['ann'] }, after: { id: 1, organization_id: 'o1', member_ids: null } })
    expect(shape(changeCommands(models, [opened], none, organizations))).toEqual(['add ann,bob', 'joined ann,bob', 'add bob', 'joined bob', 'change'])
  })

  it("adds every member of the organization to its people channel when a listed channel opens to it, those it listed already included", () => {
    const opened = change('channels', 'update', { before: { id: 1, organization_id: 'o1', member_ids: ['ann'] }, after: { id: 1, organization_id: 'o1', member_ids: null } })
    const adds = changeCommands(models, [opened], none, organizations).filter((command) => command.kind === 'add')
    expect(adds).toEqual([
      { kind: 'add', channel: 'people/o1', users: ['ann', 'bob'] },
      { kind: 'add', channel: 'channels/1', users: ['bob'] },
    ])
  })

  it('adds nobody to the people channel again for a change of a record that reached the organization already', () => {
    const renamed = change('channels', 'update', { before: { id: 1, organization_id: 'o1', member_ids: null, name: 'a' }, after: { id: 1, organization_id: 'o1', member_ids: null, name: 'b' } })
    expect(organizationsNoticed(models, [renamed])).toEqual([])
    expect(shape(changeCommands(models, [renamed], none, organizations))).toEqual(['change'])
  })

  it('keeps of the people a private channel lists only those in the organization it moved to, the others leaving before its notice', () => {
    const transfers = { joined: new Map([['ann', ['o1']], ['bob', ['o1', 'o2']], ['carl', ['o2']]]), members: new Map() }
    const move = (before: string[] | null, after: string[] | null, to: string | null = 'o2') => shape(changeCommands(models, [change('channels', 'update', {
      before: { id: 1, organization_id: 'o1', member_ids: before }, after: { id: 1, organization_id: to, member_ids: after },
    })], none, organizations, new Map(), false, transfers))
    expect(move(['ann', 'bob', 'carl'], ['ann', 'bob', 'carl'])).toEqual(['add bob,carl', 'joined bob,carl', 'remove ann', 'change'])
    expect(move(['ann', 'bob'], ['ann', 'bob'], null)).toEqual(['remove ann,bob', 'change'])
    expect(move(null, ['ann', 'carl'])).toEqual(['add carl', 'joined carl', 'change', 'remove ann,bob'])
    expect(move(['ann'], null)).toEqual(['add carl', 'joined carl', 'add carl', 'joined carl', 'remove ann', 'change'])
  })

  it('takes the organization out of a soft-deleted public channel', () => {
    const deleted = change('channels', 'delete', { before: { id: 1, organization_id: 'o1', member_ids: null }, after: { id: 1, organization_id: 'o1', member_ids: null, deleted_at: '2026-11-26' } })
    expect(shape(changeCommands(models, [deleted], none, organizations))).toEqual(['change', 'remove ann,bob'])
  })

  it('takes someone who left the organization, and whose move may have missed it, out of a public channel moved to another organization before its notice, but never adds them', () => {
    const left = new Map([['o1', ['dora']]])
    const moved = change('channels', 'update', { before: { id: 1, organization_id: 'o1', member_ids: null }, after: { id: 1, organization_id: 'o2', member_ids: null } })
    expect(shape(changeCommands(models, [moved], none, organizations, left))).toEqual(['add carl', 'joined carl', 'add carl', 'joined carl', 'remove dora', 'change', 'remove ann,bob'])
    const reopened = change('channels', 'update', { before: { id: 1, organization_id: 'o1', member_ids: ['ann'] }, after: { id: 1, organization_id: 'o1', member_ids: null } })
    expect(shape(changeCommands(models, [reopened], none, organizations, left))).toEqual(['add ann,bob', 'joined ann,bob', 'add bob', 'joined bob', 'change'])
  })

  it('adds someone who left the organization back to a public channel that turns into a list naming them, as their move may have taken them out', () => {
    const left = new Map([['o1', ['dora']]])
    const named = change('channels', 'update', { before: { id: 1, organization_id: 'o1', member_ids: null }, after: { id: 1, organization_id: 'o1', member_ids: ['ann', 'dora'] } })
    expect(shape(changeCommands(models, [named], none, organizations, left))).toEqual(['add dora', 'joined dora', 'change', 'remove bob'])
  })

  it('names the organizations a batch reaches before or after its changes, never through a list or a soft-deleted record', () => {
    const changes = [
      change('channels', 'update', { before: { id: 1, organization_id: 'o1', member_ids: null }, after: { id: 1, organization_id: 'o1', member_ids: ['ann'] } }),
      change('channels', 'create', { after: { id: 2, organization_id: 'o2', member_ids: ['carl'] } }),
      change('channels', 'create', { after: { id: 3, organization_id: 'o3', member_ids: null, deleted_at: '2026-11-26' } }),
    ]
    expect(organizationsNoticed(models, changes)).toEqual(['o1'])
  })

  it('reaches no organization without the option', () => {
    const plain = relayModels({ channels: { channels: { members: { field: 'member_ids' } } } }, [workspaceChannelsModel()])
    const created = change('channels', 'create', { after: { id: 1, organization_id: 'o1', member_ids: null } })
    expect(organizationsNoticed(plain, [created])).toEqual([])
    expect(shape(changeCommands(plain, [created], none, organizations))).toEqual(['change'])
  })
})
