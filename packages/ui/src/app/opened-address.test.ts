import { appPath } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { openedAddress } from './opened-address'

describe('openedAddress', () => {
  const run = { kind: 'record', resource: 'workflows', key: '{{workflow_id}}', run: '{{id}}' } as const
  const channel = { kind: 'record', resource: 'channels', key: '{{channel_id}}' } as const
  const direct = { kind: 'record', resource: 'direct_messages', key: '{{direct_message_id}}' } as const

  it("fills the address a record's page opens from the record", () => {
    expect(openedAddress([run], { id: 'r1', workflow_id: 'w1' })).toEqual({ kind: 'record', resource: 'workflows', key: 'w1', run: 'r1' })
    expect(openedAddress([{ kind: 'list', resource: 'workflow_runs', filter: 'workflow_id = "{{workflow_id}}"' }], { workflow_id: 'w1' })).toEqual({ kind: 'list', resource: 'workflow_runs', filter: 'workflow_id = "w1"' })
  })

  it('opens the selected item by its field value, including through page parameters', () => {
    const channelPage = { kind: 'record', resource: 'channels', key: 'c1' } as const
    const selected = { ...channelPage, item: '{{id}}' }
    const record = { id: 2 }
    expect(appPath(openedAddress([selected], record)!)).toBe('/channels/c1?item=2')
    expect(appPath(openedAddress([{ ...channelPage, params: { item: '{{id}}' } }], record)!)).toBe('/channels/c1?item=2')
    expect(openedAddress([selected], {})).toBeUndefined()
  })

  it('takes the first choice whose fields the record holds', () => {
    expect(openedAddress([channel, direct], { channel_id: 7, direct_message_id: null })).toEqual({ kind: 'record', resource: 'channels', key: '7' })
    expect(openedAddress([channel, direct], { channel_id: null, direct_message_id: 'd1' })).toEqual({ kind: 'record', resource: 'direct_messages', key: 'd1' })
    expect(openedAddress([channel, { kind: 'page', page: 'inbox' }], { channel_id: '' })).toEqual({ kind: 'page', page: 'inbox' })
  })

  it("opens nothing when no choice's fields are all held, such as a custom step's test run of no workflow", () => {
    expect(openedAddress([run], { id: 'r2', workflow_id: null, test_step: 'custom:ocr:2' })).toBeUndefined()
    expect(openedAddress([{ kind: 'record', resource: 'workflow_versions', key: ['{{workflow_id}}', '{{version}}'] }], { workflow_id: 'w1', version: null })).toBeUndefined()
    expect(openedAddress([channel, direct], { channel_id: null })).toBeUndefined()
    expect(openedAddress([], { id: 1 })).toBeUndefined()
  })

  it("opens elsewhere only when the view's condition holds of the record, at the tab its parameters name", () => {
    const parent = { kind: 'record', resource: 'apps', key: '{{parent_id}}', params: { branch: '{{branch}}' } } as const
    expect(openedAddress([parent], { id: 'b1', parent_id: 'a1', branch: 'development' }, 'parent_id:*')).toEqual({ kind: 'record', resource: 'apps', key: 'a1', params: { branch: 'development' } })
    expect(openedAddress([parent], { id: 'a1', parent_id: null, branch: 'production' }, 'parent_id:*')).toBeUndefined()
    expect(openedAddress([parent], { id: 'b2', parent_id: 'a1', branch: 'staging' }, "branch = 'development'")).toBeUndefined()
  })
})
