import { defaultRecordPage } from '@protobase/layout'
import type { BlockElementModel, ViewModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { withDefaultRecordPages } from './view-record-pages'

const view = (recordPage?: BlockElementModel): ViewModel => ({ resource: 'tasks', fields: {}, filters: [], layout: [], actions: [], ...(recordPage && { recordPage }) })

describe('withDefaultRecordPages', () => {
  it('gives a view without a record page the default one', () => {
    expect(withDefaultRecordPages([view()])[0]!.recordPage).toEqual(defaultRecordPage())
  })

  it('keeps a record page of its own', () => {
    const own: BlockElementModel = { type: 'RecordPage', props: {}, children: [{ type: 'RecordTitle', props: {}, children: [] }] }
    expect(withDefaultRecordPages([view(own)])[0]!.recordPage).toBe(own)
  })
})
