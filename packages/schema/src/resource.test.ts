import { describe, expect, it } from 'vitest'
import type { AnyField } from './field'
import { f } from './fields'
import type { CheckModel, ResourceModel } from './model'
import { where } from './filter'
import { resource } from './resource'
import type { InferRecord, RecordKey } from './resource-types'
import { encrypted } from './encrypted-value'

const article = resource('article')
  .table('public.articles')
  .fields({
    id: f.integer().readOnly(),
    title: f.text().filterable().sortable().alias('headline'),
    status: f.enum(['draft', 'live']).default('draft'),
    authorId: f.relation('author').column('writer_id'),
    publishedAt: f.timestamp().optional().sortable(),
    deletedAt: f.timestamp().optional(),
    organizationId: f.uuid(),
    legacyBlob: null,
  })
  .primaryKey((r) => r.id)
  .softDelete((r) => r.deletedAt)
  .tenant((r) => r.organizationId)

const col = (name: string, column: string, type: ResourceModel['fields'][string]['type'], extra = {}) => ({
  name,
  column,
  type,
  nullable: false,
  readOnly: false,
  filterable: false,
  sortable: false,
  aliases: [],
  ...extra,
})

describe('resource builder', () => {
  it('builds the expected ResourceModel', () => {
    expect(article.toModel()).toEqual({
      name: 'article',
      table: { schema: 'public', name: 'articles' },
      fields: {
        id: col('id', 'id', 'integer', { readOnly: true }),
        title: col('title', 'title', 'text', { filterable: true, sortable: true, aliases: ['headline'] }),
        status: col('status', 'status', 'enum', { enumValues: ['draft', 'live'], default: { value: 'draft' } }),
        authorId: col('authorId', 'writer_id', 'relation', {
          relation: { resource: 'author', columns: ['writer_id'] },
        }),
        publishedAt: col('publishedAt', 'published_at', 'timestamp', { nullable: true, sortable: true }),
        deletedAt: col('deletedAt', 'deleted_at', 'timestamp', { nullable: true }),
        organizationId: col('organizationId', 'organization_id', 'uuid'),
      },
      primaryKey: ['id'],
      softDelete: 'deletedAt',
      tenant: 'organizationId',
    })
  })

  it('names the database checks a write may break, and refuses a name or label it cannot use', () => {
    const tasks = (checks: Record<string, CheckModel>) => resource('tasks').table('tasks').fields({ id: f.integer(), title: f.text() }).primaryKey((r) => r.id).checks(checks)
    expect(tasks({ tasks_parked_by_hand: { label: '{title} waits for a day.' } }).toModel().checks).toEqual({ tasks_parked_by_hand: { label: '{title} waits for a day.' } })
    expect(() => tasks({ required: { label: 'Needed' } }).toModel()).toThrow('Resource "tasks": check "required" has the name of an error code the API uses itself')
    expect(() => tasks({ tasks_lane: { label: ' ' } }).toModel()).toThrow('check "tasks_lane" has no label')
    expect(() => tasks({ ['x'.repeat(64)]: { label: 'Too long' } }).toModel()).toThrow('is longer than the 63 bytes Postgres keeps of a name')
    expect(tasks({ tasks_title: { label: 'Too short', field: 'title' } }).toModel().checks).toEqual({ tasks_title: { label: 'Too short', field: 'title' } })
    expect(() => tasks({ tasks_lane: { label: 'Lane', field: 'lane' } }).toModel()).toThrow('check "tasks_lane" names field "lane", which the resource does not have')
    expect(() => tasks({ tasks_lane: { label: 'Lane', path: ['x'] } }).toModel()).toThrow('check "tasks_lane" has a path but no field')
  })

  it('exposes defaults, serializable', () => {
    const fields = article.toModel().fields
    expect(fields.status!.default).toEqual({ value: 'draft' })
    expect(fields.title!.default).toBeUndefined()
    const withDb = resource('d').table('d').fields({ id: f.integer().dbDefault(), at: f.timestamp().dbDefault() }).primaryKey((r) => r.id).toModel()
    expect(withDb.fields.id!.default).toEqual({ db: true })
    expect(JSON.parse(JSON.stringify(fields.status))).toEqual(fields.status)
  })

  it('records ignored columns without exposing them', () => {
    expect(article.toModel().fields).not.toHaveProperty('legacyBlob')
    expect(article.ignoredColumns()).toEqual(['legacy_blob'])
  })

  it('records search fields in the model', () => {
    const searchable = article.search((r) => [r.title])
    expect(searchable.toModel().search).toEqual(['title'])
    expect(article.toModel().search).toBeUndefined()
    // @ts-expect-error unknown field
    expect(() => article.search((r) => [r.nope])).toThrow('Unknown field')
  })

  it('records the fields searched by the end of their digits', () => {
    const model = article.search((r) => [r.title, r.status.digitsEnd()]).toModel()
    expect([model.search, model.searchMatch]).toEqual([['title', 'status'], { status: 'digitsEnd' }])
    expect(article.search((r) => [r.title]).toModel()).not.toHaveProperty('searchMatch')
  })

  it('supports composite primary keys and unqualified tables', () => {
    const line = resource('line')
      .table('lines')
      .fields({ orderId: f.integer(), sku: f.text() })
      .primaryKey((r) => [r.orderId, r.sku])
      .toModel()
    expect(line.table).toEqual({ name: 'lines' })
    expect(line.primaryKey).toEqual(['orderId', 'sku'])
    expect(line.softDelete).toBeUndefined()
  })

  it('refs reject unknown and ignored names', () => {
    const base = resource('a').table('a').fields({ id: f.integer(), hidden: null })
    // @ts-expect-error unknown field
    expect(() => base.primaryKey((r) => r.nope)).toThrow('Unknown field "nope"')
    // @ts-expect-error ignored fields are not referable
    expect(() => base.primaryKey((r) => r.hidden)).toThrow('Unknown field "hidden"')
  })

  it('records the field holding the order by hand, within a parent, and refuses one it cannot sort by', () => {
    const items = (position: ReturnType<typeof f.integer> | ReturnType<typeof f.text>, invoice = f.relation('invoices').filterable()) =>
      resource('items').table('items').fields({ id: f.integer(), invoice_id: invoice, position, note: f.text() }).primaryKey((r) => r.id)
    expect(items(f.integer().sortable()).position((r) => r.position, { within: (r) => r.invoice_id }).toModel().position).toEqual({ field: 'position', within: 'invoice_id' })
    expect(items(f.integer().sortable()).position((r) => r.position).toModel().position).toEqual({ field: 'position' })
    expect(() => items(f.text().sortable()).position((r) => r.position).toModel()).toThrow('position "position" is text, not an integer')
    expect(() => items(f.integer()).position((r) => r.position).toModel()).toThrow('position "position" is not sortable')
    expect(() => items(f.integer().sortable(), f.relation('invoices')).position((r) => r.position, { within: (r) => r.invoice_id }).toModel()).toThrow('"invoice_id", which is not filterable')
    expect(() => items(f.integer().sortable()).position((r) => r.position, { within: (r) => r.note }).toModel()).toThrow('"note", which is text, not a relation')
    const after = { resource: 'item_links', field: 'item_id', key: 'needs_id', while: 'note != ""' }
    expect(items(f.integer().sortable()).position((r) => r.position, { after }).toModel().position).toEqual({ field: 'position', after })
    const paired = resource('pairs').table('pairs').fields({ a: f.integer(), b: f.integer(), position: f.integer().sortable() }).primaryKey((r) => [r.a, r.b])
    expect(() => paired.position((r) => r.position, { after }).toModel()).toThrow('ranks after other records, which needs a key of one field')
  })

  it('records the relations its records belong to, and refuses a parent that is no relation of one column', () => {
    const transfers = resource('transfers').table('transfers')
      .fields({ id: f.integer(), source_vm_id: f.relation('vms'), target_vm_id: f.relation('vms'), wide_id: f.relation('vms').columns(['a', 'b']), note: f.text() })
      .primaryKey((r) => r.id)
    expect(transfers.parent((r) => r.source_vm_id, 'read').parent((r) => r.target_vm_id, 'update').toModel().parents)
      .toEqual([{ field: 'source_vm_id', access: 'read' }, { field: 'target_vm_id', access: 'update' }])
    expect(transfers.toModel()).not.toHaveProperty('parents')
    expect(() => transfers.parent((r) => r.note, 'read').toModel()).toThrow('parent "note" is text, not a relation')
    expect(() => transfers.parent((r) => r.wide_id, 'read').toModel()).toThrow('parent "wide_id" is a relation of several columns (not implemented)')
    expect(() => transfers.parent((r) => r.source_vm_id, 'delete' as 'read').toModel()).toThrow('parent "source_vm_id" needs "delete", not "read" or "update"')
    expect(() => transfers.parent((r) => r.source_vm_id, 'read').parent((r) => r.source_vm_id, 'update').toModel()).toThrow('parent "source_vm_id" is given twice')
    expect(() => transfers.parent(() => ({ name: 'gone' }), 'read').toModel()).toThrow('parent "gone" is not a field')
    expect(() => transfers.links((r) => [r.note, r.source_vm_id]).toModel()).toThrow('link is text, not a relation')
    expect(() => transfers.links((r) => [r.wide_id, r.source_vm_id]).toModel()).toThrow('link is a relation of several columns (not implemented)')
    expect(() => transfers.links((r) => [r.source_vm_id, r.source_vm_id]).toModel()).toThrow('link names one relation twice')
  })

  it('keeps history and takes comments only when asked', () => {
    const notes = resource('notes').table('notes').fields({ id: f.integer(), body: f.text() }).primaryKey((r) => r.id)
    expect(notes.toModel()).not.toHaveProperty('comments')
    expect(notes.comments().toModel().comments).toBe(true)
    expect(notes.history().comments().toModel()).toMatchObject({ history: true, comments: true })
  })

  it('keeps the fields history ignores, and refuses an unknown one or the key', () => {
    const notes = resource('notes').table('notes').fields({ id: f.integer(), body: f.text(), views: f.integer() }).primaryKey((r) => r.id)
    expect(notes.history().toModel()).not.toHaveProperty('historyIgnore')
    expect(notes.history({ ignore: ['views'] }).toModel().historyIgnore).toEqual(['views'])
    // @ts-expect-error only the resource's fields
    expect(() => notes.history({ ignore: ['missing'] }).toModel()).toThrow('history ignores the unknown field "missing"')
    expect(() => notes.history({ ignore: ['id'] }).toModel()).toThrow('history cannot ignore the key, tenant or soft delete field "id"')
  })

  it('refreshes open pages only when asked', () => {
    const notes = resource('notes').table('notes').fields({ id: f.integer(), body: f.text() }).primaryKey((r) => r.id)
    expect(notes.toModel()).not.toHaveProperty('live')
    expect(notes.live().toModel().live).toBe(true)
    expect(notes.live().toModel()).not.toHaveProperty('liveReads')
  })

  it('refreshes a resource backed by a view from the resources it reads, each named once and not itself', () => {
    const thread = resource('thread').table('thread_items').fields({ id: f.text(), body: f.text() }).primaryKey((r) => r.id)
    expect(thread.live({ reads: ['messages', 'replies'] }).toModel()).toMatchObject({ live: true, liveReads: ['messages', 'replies'] })
    expect(() => thread.live({ reads: [] }).toModel()).toThrow('live reads names no resource')
    expect(() => thread.live({ reads: ['thread'] }).toModel()).toThrow('live reads names the resource itself')
    expect(() => thread.live({ reads: ['messages', 'messages'] }).toModel()).toThrow('live reads names a resource twice')
  })

  it('takes .encrypted() on text only, sensitive too, and refuses what only the database could write', () => {
    const vault = (secret: AnyField) => resource('vault').table('vault').fields({ id: f.integer(), secret }).primaryKey((r) => r.id).toModel()
    expect(() => f.integer().encrypted()).toThrow('.encrypted() takes only f.text() fields')
    expect(vault(f.text().encrypted()).fields.secret).toMatchObject({ encrypted: true, sensitive: true })
    expect(vault(f.text().sensitive()).fields.secret).not.toHaveProperty('encrypted')
    expect(() => vault(f.text().encrypted().readOnly())).toThrow('encrypted field "secret" cannot be readOnly()')
    expect(() => vault(f.text().encrypted().dbDefault())).toThrow('encrypted field "secret" cannot be given a database default')
    expect(() => vault(f.text().encrypted().filterable())).toThrow('sensitive field "secret" cannot be filterable')
  })

  it('carries an AI field\'s prompt and refuses one a job could not fill', () => {
    const tickets = (summary: AnyField, extra: Record<string, AnyField> = {}) =>
      resource('tickets').table('tickets').fields({ id: f.integer(), title: f.text(), secret: f.text().sensitive(), summary, ...extra }).primaryKey((r) => r.id).toModel()
    expect(tickets(f.text().optional().ai({ prompt: 'Sum up {{title}}' })).fields.summary!.ai).toEqual({ prompt: 'Sum up {{title}}' })
    expect(tickets(f.text().optional()).fields.summary).not.toHaveProperty('ai')
    expect(() => f.text().ai({ prompt: 'Sum up' })).toThrow('.ai(): its prompt must name at least one {{field}} of the record')
    expect(() => tickets(f.integer().optional().ai({ prompt: '{{title}}' }))).toThrow('AI field "summary" is integer, not text or an enum')
    expect(() => tickets(f.text().ai({ prompt: '{{title}}' }))).toThrow('AI field "summary" must be optional()')
    expect(() => tickets(f.text().optional().readOnly().ai({ prompt: '{{title}}' }))).toThrow('AI field "summary" cannot be readOnly()')
    expect(() => tickets(f.text().optional().sensitive().ai({ prompt: '{{title}}' }))).toThrow('AI field "summary" cannot be sensitive')
    expect(() => tickets(f.text().optional().ai({ prompt: '{{nope}}' }))).toThrow('AI field "summary" reads "nope", which is not a field')
    expect(() => tickets(f.text().optional().ai({ prompt: '{{summary}}' }))).toThrow('AI field "summary" reads "summary", itself')
    expect(() => tickets(f.text().optional().ai({ prompt: '{{secret}}' }))).toThrow('AI field "summary" reads "secret", which is sensitive')
    expect(() => tickets(f.text().optional().ai({ prompt: '{{title}}' }), { tags: f.text().optional().ai({ prompt: '{{summary}}' }) })).toThrow(
      'AI field "tags" reads "summary", which is an AI field too',
    )
  })

  it('fails fast on incomplete resources', () => {
    expect(() => resource('a').toModel()).toThrow('no table')
    expect(() => resource('a').table('a').toModel()).toThrow('no fields')
    expect(() => resource('a').table('a').fields({}).toModel()).toThrow('no primary key')
    expect(() => resource('a').table('a.b.c').fields({}).primaryKey(() => ({ name: 'x' })).toModel()).toThrow(
      'Invalid table',
    )
  })

  it('stores validators and access functions', () => {
    const read = () => true
    const checked = article
      .validate((a) => (a.title === 'x' ? [{ field: 'title', message: 'bad' }] : undefined))
      .access({ read })
    expect(checked.validators).toHaveLength(1)
    expect(checked.validators[0]!({ title: 'x' } as never)).toEqual([{ field: 'title', message: 'bad' }])
    expect(checked.accessRules.read).toBe(read)
    expect(article.accessRules).toEqual({})
  })

  it('keeps its prepare hooks, in order, through the methods after them', () => {
    const first = (values: object) => values
    const second = (values: object) => values
    const prepared = article.prepare(first).validate(() => undefined).prepare(second).access({}).reveals({}).softDelete((r) => r.deletedAt)
    expect(prepared.preparers).toEqual([first, second])
    expect(article.preparers).toEqual([])
  })

  it('access functions may return a verdict or a filter', () => {
    const scoped = article.access({
      read: () => 'status = "live"',
      list: async () => where.eq('status', 'live'),
      update: () => true,
    })
    expect(Object.keys(scoped.accessRules)).toEqual(['read', 'list', 'update'])
  })

  it('validates records with the zod object schema', () => {
    const schema = article.recordSchema()
    const record = {
      id: 1,
      title: 't',
      status: 'live',
      authorId: 3,
      publishedAt: null,
      deletedAt: null,
      organizationId: '0b5a4f0e-6f2a-4a3c-9d4e-1f2a3b4c5d6e',
    }
    expect(schema.safeParse(record).success).toBe(true)
    expect(schema.safeParse({ ...record, status: 'other' }).success).toBe(false)
    expect(schema.safeParse({ ...record, legacyBlob: 1 }).data).not.toHaveProperty('legacyBlob')
  })
})

describe('inferred types', () => {
  it('types an encrypted field as its text or the encrypted marker', () => {
    const vault = resource('vault').fields({ id: f.integer(), iban: f.text().optional().encrypted() }).primaryKey((r) => r.id)
    const iban: InferRecord<typeof vault>['iban'] = encrypted
    const set: InferRecord<typeof vault>['iban'] = null
    // @ts-expect-error the stored value may be the marker, which is no text
    const read = (record: InferRecord<typeof vault>) => record.iban!.startsWith('NL')
    expect([iban, set, typeof read]).toEqual([encrypted, null, 'function'])
  })

  it('infers records and keys', () => {
    const record: InferRecord<typeof article> = {
      id: 1,
      title: 't',
      status: 'live',
      authorId: 3,
      publishedAt: null,
      deletedAt: null,
      organizationId: 'u',
    }
    // @ts-expect-error status is an enum
    const bad: InferRecord<typeof article> = { ...record, status: 'other' }
    // @ts-expect-error ignored fields are not part of the record
    const extra: InferRecord<typeof article>['legacyBlob'] = 1

    const line = resource('line')
      .fields({ orderId: f.integer(), sku: f.text() })
      .primaryKey((r) => [r.orderId, r.sku])
    const composite: RecordKey<typeof line> = [1, 'a']
    const single: RecordKey<typeof article> = 5
    // @ts-expect-error tuple order matters
    const wrong: RecordKey<typeof line> = ['a', 1]

    expect([record, bad, extra, composite, single, wrong]).toHaveLength(6)
  })
})
