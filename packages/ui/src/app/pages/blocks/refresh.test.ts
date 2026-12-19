import { describe, expect, it } from 'vitest'
import { Field, Graph, LogStream, Refresh, ReferenceManyField, Table, Text } from '@protobase/layout'
import { refreshedResources } from './refresh'

describe("a Refresh block's reads", () => {
  it('are the resources the blocks inside it read, each once', () => {
    const tree = Refresh({
      every: 5,
      children: [
        Table({ resource: 'builds' }),
        ReferenceManyField({ reference: 'steps', target: 'build_id', children: Field({ source: 'name' }) }),
        Graph({ nodes: 'services', edges: 'links', source: 'from_id', target: 'to_id', label: 'name' }),
        Table({ resource: 'builds' }),
        LogStream({ function: 'build-log' }),
      ],
    })
    expect(refreshedResources(tree)).toEqual(['builds', 'steps', 'services', 'links'])
  })

  it('are none for blocks that read only the record around them', () => {
    expect(refreshedResources(Refresh({ every: 5, children: Text({ children: Field({ source: 'status' }) }) }))).toEqual([])
  })
})
