import { describe, expect, it } from 'vitest'
import { Field, FunctionData, Graph, LogStream, Refresh, RelatedList, Table, Text } from '@protobase/layout'
import { refreshedFunctions, refreshedResources } from './refreshed-reads'

describe("a Refresh block's reads", () => {
  it('are the resources the blocks inside it read, each once', () => {
    const tree = Refresh({
      every: 5,
      children: [
        Table({ resource: 'builds' }),
        RelatedList({ reference: 'steps', target: 'build_id', children: Field({ source: 'name' }) }),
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

  it('names the functions its function reads call, each once', () => {
    const read = (name: string, called: string) => FunctionData({ name, function: called, children: Text({ children: '{{key}}' }) })
    expect(refreshedFunctions(Refresh({ every: 5, children: [read('keys', 'app-keys'), read('more', 'app-keys'), read('plan', 'app-plan')] }))).toEqual(['app-keys', 'app-plan'])
  })
})
