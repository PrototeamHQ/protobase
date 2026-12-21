import { describe, expect, it } from 'vitest'
import { Page, frame } from '@protobase/layout'
import { frameNotes } from './frame-notes'
import type { DoctorProject } from './project'

const SystemMap = frame('SystemMap', { bundle: './map.tsx', reads: { tasks: { resource: 'tasks' } }, actions: ['open_task'], changes: ['tasks'] })
const Console = frame('Console', { bundle: './console.tsx', needs: 'record', tickets: ['console_ticket'], sockets: ['console'], sandbox: ['allow-pointer-lock'], fullscreen: true })

describe('frameNotes', () => {
  it('names each frame the config draws once, with what it may ask for', () => {
    const config = {
      pages: [{ name: 'today', title: 'Today', tree: Page({ title: 'Today', children: [SystemMap({}), SystemMap({})] }) }],
      views: [{ resource: 'vms', layout: [{ kind: 'blocks', tree: Console({}) }] }],
    }
    expect(frameNotes({ config } as unknown as DoctorProject)).toEqual([
      '  frame   SystemMap: a frame of a page; reads tasks; actions open_task; changes tasks\n',
      '  frame   Console: a frame of a record; tickets console_ticket; sockets console; sandbox allow-pointer-lock; full screen\n',
    ])
  })
})
