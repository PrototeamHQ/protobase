import { describe, expect, it } from 'vitest'
import { Dialog, Input, dialog } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { flowSecrets } from './flow-secrets'

const keys = dialog('keys', Dialog({ title: 'Keys', children: [Input({ name: 'name', label: 'Name' }), Input({ name: 'token', label: 'Token', type: 'secret' })] })).toModel()
const rotate = { name: 'rotate', label: 'Rotate', run: { kind: 'flow', steps: [{ dialog: 'keys' }, { call: 'rotate' }] } } as unknown as ActionModel

describe('flowSecrets', () => {
  it("gives the answers of its dialogs' secret inputs, not the others nor an empty one", () => {
    expect(flowSecrets(rotate, { form: { name: 'prod', token: 'sk-123' }, data: {} }, [keys])).toEqual(['sk-123'])
    expect(flowSecrets(rotate, { form: { name: 'prod', token: '' }, data: {} }, [keys])).toEqual([])
  })
})
