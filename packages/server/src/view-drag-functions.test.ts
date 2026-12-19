import { describe, expect, it } from 'vitest'
import type { ViewModel } from '@protobase/schema'
import { dragFunctionProblems } from './view-drag-functions'

const listed = (drag: NonNullable<ViewModel['list']>['drag']) => ({ resource: 'tasks', fields: {}, list: { drag } }) as unknown as ViewModel

describe('dragFunctionProblems', () => {
  it('passes a drop rule and board calls the app has functions for', () => {
    expect(dragFunctionProblems([listed({ rule: 'after-deps', board: { calls: { done: { call: 'close', undo: 'reopen' } } } })], new Set(['after-deps', 'close', 'reopen']))).toEqual([])
  })
  it('names each function a list drags into that the app has not', () => {
    expect(dragFunctionProblems([listed({ rule: 'after-deps', board: { calls: { done: { call: 'close', undo: 'reopen' } } } })], new Set(['close']))).toEqual([
      'View "tasks" list drag: rule calls "after-deps", which is no API function of the app; add functions/after-deps.ts',
      'View "tasks" list drag: board column "done" undo calls "reopen", which is no API function of the app; add functions/reopen.ts',
    ])
  })
  it('checks nothing of a list that drags without functions', () => {
    expect(dragFunctionProblems([listed({ rank: true, board: { set: 'lane' } }), listed(undefined)], new Set())).toEqual([])
  })
})
