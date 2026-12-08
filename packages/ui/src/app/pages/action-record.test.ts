import { describe, expect, it } from 'vitest'
import type { ActionModel } from '@protobase/schema'
import { needsRecord } from './action-record'

const action = (run: ActionModel['run']): ActionModel => ({ name: 'a', label: 'A', bulk: false, ...(run && { run }) })

describe('needsRecord', () => {
  it('holds for a write to the record and a flow that opens a dialog on it', () => {
    expect(needsRecord(action({ kind: 'delete' }))).toBe(true)
    expect(needsRecord(action({ kind: 'flow', steps: [{ call: 'prepare' }, { dialog: 'send_invoice' }] }))).toBe(true)
  })

  it('does not hold for a flow of calls alone or a handler', () => {
    expect(needsRecord(action({ kind: 'flow', steps: [{ call: 'prepare' }] }))).toBe(false)
    expect(needsRecord(action(undefined))).toBe(false)
  })
})
