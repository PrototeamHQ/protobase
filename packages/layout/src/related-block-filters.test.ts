import { describe, expect, it } from 'vitest'
import { CardRow, Chart, Graph, Page, RecordCard, RecordCards, RecordRow, Stat, Table, Thread, Timeline } from './blocks'
import { pageProblems } from './check-page'
import { compileReadPlan } from './compile-read-plan'
import { LinkedRecords, RelatedList } from './list-blocks'
import type { LayoutNode } from './node'
import { SelectInput } from './page-params'
import { prunePage } from './prune-page'
import { field, model } from './testing/models'

// Apps, the links between an app and its branches, and the lists a page draws of them. A block's filter reads another
// resource with `related()` as a view's list does.

const relation = (name: string, resource: string) => field(name, 'relation', { relation: { resource, columns: [name] } })

const models = {
  apps: model('apps', [
    field('id', 'integer', { readOnly: true }),
    field('name', 'text'),
    field('status', 'enum', { enumValues: ['running', 'failed'] }),
    field('created_at', 'timestamp'),
    field('ended_at', 'timestamp'),
    field('peers', 'json'),
    relation('origin', 'apps'),
  ]),
  links: model('links', [field('id', 'integer', { readOnly: true }), relation('app_id', 'apps'), relation('parent_id', 'apps'), field('kind', 'enum', { enumValues: ['branch', 'copy'] })]),
}

const production = 'NOT related(id, links.app_id, (kind = "branch"))'

const inApp = (child: LayoutNode) => RecordCard({ resource: 'apps', children: child })

const blocks: Record<string, (filter: string) => LayoutNode> = {
  Stat: (filter) => Stat({ label: 'Apps', resource: 'apps', filter }),
  Table: (filter) => Table({ resource: 'apps', filter }),
  RecordCard: (filter) => RecordCard({ resource: 'apps', filter }),
  CardRow: (filter) => CardRow({ resource: 'apps', filter }),
  RecordRow: (filter) => RecordRow({ resource: 'apps', filter }),
  RecordCards: (filter) => RecordCards({ resource: 'apps', filter }),
  Chart: (filter) => Chart({ resource: 'apps', groupBy: 'status', filter }),
  Timeline: (filter) => Timeline({ resource: 'apps', lane: 'name', bar: 'id', start: 'created_at', end: 'ended_at', color: 'status', filter }),
  Thread: (filter) => Thread({ resource: 'apps', time: 'created_at', text: 'name', filter }),
  "Thread's calls": (filter) => Thread({ resource: 'apps', time: 'created_at', text: 'name', calls: { resource: 'apps', filter, name: 'name', time: 'created_at', status: 'status' } }),
  "Graph's nodes": (filter) => Graph({ nodes: 'apps', edges: 'links', source: 'parent_id', target: 'app_id', label: 'name', filter }),
  "Graph's edges": (filter) => Graph({ nodes: 'apps', edges: 'links', source: 'parent_id', target: 'app_id', label: 'name', edgeFilter: filter.replace('id,', 'app_id,') }),
  RelatedList: (filter) => inApp(RelatedList({ reference: 'apps', target: 'origin', filter })),
  LinkedRecords: (filter) => inApp(LinkedRecords({ reference: 'apps', source: 'peers', filter })),
}

const pageOf = (...children: LayoutNode[]) => ({ name: 'overview', title: 'Overview', tree: Page({ title: 'Overview', children }) })
const problems = (...children: LayoutNode[]) => pageProblems(pageOf(...children), { models, actions: () => new Set() })

describe.each(Object.entries(blocks))('the filter of a %s', (_name, block) => {
  it('takes related() and its NOT, ANDed with the rest, and its read carries them', () => {
    for (const filter of [production, `${production} AND id > 3`, 'related(id, links.app_id, (kind = "copy"))']) {
      expect(problems(block(filter))).toEqual([])
      const { plan } = compileReadPlan(pageOf(block(filter)).tree, { models })
      expect(plan.reads.filter((read) => read.filter?.includes('links.app_id'))).not.toEqual([])
    }
  })

  it('refuses a resource or field the app does not have, and related() under OR', () => {
    expect(problems(block('NOT related(id, branches.app_id)'))).toEqual([expect.stringMatching(/ilter: related\(\w+, branches\.app_id\): unknown resource "branches"$/)])
    expect(problems(block('related(id, links.app_id, (sort = 1))'))).toEqual([expect.stringMatching(/ilter: related\(\w+, links\.app_id\): .*sort/)])
    expect(problems(block('id = 1 OR related(id, links.app_id)'))).toEqual([expect.stringMatching(/related\(\) only works in a list's filter, ANDed with the rest$/)])
  })

  it('goes from the page of a caller who may not read what the term reads', () => {
    const shown = (readable: Partial<typeof models>) => JSON.stringify(prunePage(pageOf(block(production)), [], { models: readable as typeof models, permissions: {}, actions: () => new Set() })?.tree)
    expect(shown(models)).toContain('links.app_id')
    expect(shown({ apps: models.apps })).not.toContain('links.app_id')
    const { kind: _kind, ...fields } = models.links.fields
    expect(shown({ ...models, links: { ...models.links, fields } })).not.toContain('links.app_id')
  })
})

it('checks a related() subfilter a page parameter fills with each of its choices', () => {
  const kinds = (...ids: string[]) => SelectInput({ source: 'kind', choices: ids.map((id) => ({ id, name: id })), defaultValue: 'branch' })
  const table = Table({ resource: 'apps', filter: 'NOT related(id, links.app_id, (kind = "{{@params.kind}}"))' })
  expect(problems(kinds('branch', 'copy'), table)).toEqual([])
  expect(problems(kinds('branch', 'fork'), table)).toEqual([expect.stringMatching(/filter with kind = "fork": related\(id, links\.app_id\): /)])
})
