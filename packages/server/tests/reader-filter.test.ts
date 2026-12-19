import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { page, Page, Show, Text } from '@protobase/layout'
import { f, resource } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { json, signTestToken, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'

// `@user.<name>` in a list's filter is filled in from the caller's session, and `/meta` gives the session's values to
// the page's conditions and leaves out a `Show` on them that fails for the caller.

const tasks = resource('tasks')
  .table('tasks')
  .fields({
    id: f.integer().readOnly().filterable().sortable(),
    title: f.text().filterable(),
    assignee_id: f.text().filterable(),
  })
  .primaryKey((r) => r.id)

const staffPage = page('home', Page({ title: 'Home', children: [Show({ when: '@user.roles:"staff"', children: Text({ children: 'Staff tools' }) }), Text({ children: 'Welcome' })] }))

let db: Kysely<any>
let app: ReturnType<typeof createAdmin>
beforeAll(async () => {
  const pg = await openSnapshotDb('empty')
  await pg.exec(`
    create table tasks (id integer primary key, title text not null, assignee_id text);
    create index on tasks (assignee_id);
    insert into tasks values (1, 'of a', 'a'), (2, 'of b', 'b'), (3, 'also of a', 'a'), (4, 'of nobody', null);
  `)
  db = new Kysely({ dialect: pg.dialect })
  app = createAdmin({ resources: [tasks], db, authenticate: testAuthenticator, pages: [staffPage] })
})
afterAll(async () => { await db.destroy() })

const as = (user: string, roles = ['member']) => ({ authorization: `Bearer ${signTestToken({ sub: user, roles })}` })
const titles = async (response: Response) => {
  expect(response.status).toBe(200)
  return ((await response.json()) as { items: Array<{ title: string }> }).items.map((item) => item.title)
}
const listed = (filter: string, user: string) => app.request(`/api/v1/tasks?order_by=id&filter=${encodeURIComponent(filter)}`, { headers: as(user) })

describe('@user in a list filter', () => {
  it("compares the field with the caller's own key, from their session", async () => {
    expect(await titles(await listed('assignee_id = @user.id', 'a'))).toEqual(['of a', 'also of a'])
    expect(await titles(await listed('assignee_id = @user.id', 'b'))).toEqual(['of b'])
    expect(await titles(await listed('NOT assignee_id = @user.id', 'b'))).toEqual(['of a', 'also of a'])
  })

  it('works in a search body, as in any list-style read', async () => {
    const response = await app.request('/api/v1/tasks:search', json({ filter: 'assignee_id = @user.id', order_by: 'id' }, as('b')))
    expect(await titles(response)).toEqual(['of b'])
  })

  it('refuses a name the session does not give', async () => {
    const response = await listed('assignee_id = @user.email', 'a')
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ errors: [{ message: '@user.email is nothing the session says' }] })
  })
})

describe('/meta', () => {
  const meta = async (user: string, roles: string[]) => {
    const response = await app.request('/api/meta', { headers: as(user, roles) })
    expect(response.status).toBe(200)
    return (await response.json()) as { reader: unknown; pages: Array<{ tree: { children: Array<{ type: string }> } }> }
  }

  it("gives the session's values, which the page's conditions read", async () => {
    expect((await meta('a', ['member'])).reader).toEqual({ id: 'a', roles: ['member'] })
  })

  it('leaves out a Show on the reader that fails for the caller, and keeps it for those it holds for', async () => {
    expect((await meta('a', ['member'])).pages[0]!.tree.children.map((child) => child.type)).toEqual(['Text'])
    expect((await meta('s', ['staff'])).pages[0]!.tree.children.map((child) => child.type)).toEqual(['Show', 'Text'])
  })
})
