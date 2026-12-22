import { describe, expect, it } from 'vitest'
import { Page, RecordCard } from './blocks'
import { pageProblems } from './check-page'
import { structureProblems } from './check-structure'
import type { LayoutChildren } from './node'
import { pruneTree } from './prune-page'
import { Reveal } from './reveal'
import { renderText } from './text/render-text'
import { field, model } from './testing/models'

const keys = model('keys', [field('id', 'integer', { readOnly: true }), field('name', 'text'), field('secret', 'text', { sensitive: true })])
const models = { keys }
const input = { models, actions: () => new Set<string>(), reveals: (resource: string) => new Set(resource === 'keys' ? ['env'] : []) }
const inKey = (children: LayoutChildren) => Page({ title: 'x', children: RecordCard({ resource: 'keys', recordKey: '1', children }) })
const card = '<Page> › <RecordCard resource="keys">'

describe('Reveal', () => {
  it('shows a sensitive field or a computed reveal of the record around it', () => {
    const tree = inKey([Reveal({ field: 'secret' }), Reveal({ reveal: 'env', label: 'Reveal .env' })])
    expect(structureProblems(tree)).toEqual([])
    expect(pageProblems({ name: 'x', title: 'x', tree }, input)).toEqual([])
  })

  it('needs a record, and names a field or a reveal, not both', () => {
    expect(structureProblems(Page({ title: 'x', children: Reveal({ field: 'secret' }) }))[0]).toContain('needs a record')
    expect(structureProblems(inKey(Reveal({ field: 'secret', reveal: 'env' } as never)))[0]).toContain('takes exactly one of "field"')
  })

  it('fails on a field that is not sensitive or not there, and a reveal the resource does not have', () => {
    const problems = (child: LayoutChildren) => pageProblems({ name: 'x', title: 'x', tree: inKey(child) }, input)
    expect(problems(Reveal({ field: 'name' }))).toEqual([`${card} › <Reveal>: "name" is not sensitive, so the record holds its value: show it with a <Field>`])
    expect(problems(Reveal({ field: 'secrets' }))).toEqual([`${card} › <Reveal>: "secrets" is no field of keys`])
    expect(problems(Reveal({ reveal: 'envs' }))).toEqual([`${card} › <Reveal>: "envs" is no computed reveal of keys; add it with resource('keys').reveals({ envs: ... })`])
  })

  it('is left out for a caller who cannot read its field, and reads as its label, never its secret', () => {
    const hidden = { keys: { ...keys, fields: { id: keys.fields.id!, name: keys.fields.name! } } }
    const tree = inKey([Reveal({ field: 'secret' }), Reveal({ reveal: 'env' })])
    const kept = JSON.stringify(pruneTree(tree, { models: hidden, permissions: {}, actions: () => new Set() })!.tree)
    expect(kept).not.toContain('"field":"secret"')
    expect(kept).toContain('"reveal":"env"')
    expect(renderText(Reveal({ field: 'secret' }), { record: { secret: 'sk_live' }, fields: { secret: { label: 'Secret key' } } })).toBe('**Secret key**')
  })
})
