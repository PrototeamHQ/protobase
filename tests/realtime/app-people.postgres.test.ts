import { describe, expect, it } from 'vitest'
import { resolveNames } from '../../packages/server/src/better-auth/names/resolve-names'
import { activeAccountIds, appPeople } from '../../packages/server/src/better-auth/organizations/app-people'
import { keptNames, pinnedOrganization } from '../../packages/server/src/better-auth/organizations/kept-organizations'
import { openPostgresDatabase, postgresTemplateReady } from '../../test-support/postgres-database'

describe.skipIf(!(await postgresTemplateReady('empty')))('people audience in Postgres', () => {
  it('uses the configured auth schema, roles, ban and pin for bounded search and lookups', async () => {
    const database = await openPostgresDatabase('empty')
    await database.exec(`
      create schema accounts;
      create table accounts.people (
        id text primary key, label text, image text, email text, grant_names text, blocked boolean, blocked_until timestamptz
      );
      create table accounts.organization (id text primary key);
      create table accounts.members (organization_id text, user_id text, primary key (organization_id, user_id));
      insert into accounts.people (id, label, grant_names, blocked, blocked_until) values
        ('a', 'Abby de Vries', 'reader', false, null),
        ('b', 'Aaron Bee', '{reader}', true, '2000-01-01'),
        ('c', 'Cora', 'reader', true, null),
        ('d', 'Dara', 'unassigned', false, null),
        ('e', 'Eve', 'unconfigured', false, null),
        ('f', 'Finn', null, false, null);
    `)
    const names = resolveNames({ schema: 'accounts', modules: ['auth'], tables: {
      user: { name: 'people', columns: { name: 'label', role: 'grant_names', banned: 'blocked', ban_expires: 'blocked_until' } },
      member: { name: 'members' },
    } })
    const kept = keptNames(names)
    const pin = { id: 'kept', name: 'Kept', slug: 'kept' }
    const options = { names, kept, db: () => database.db, pinned: () => pinnedOrganization(database.db, kept, { default: pin, tenant: pin.id }) }
    const people = appPeople({ ...options, roles: ['reader'] })
    const pinnedOnly = appPeople(options)
    expect(await pinnedOnly.available()).toBe(false)
    expect(await pinnedOnly.eligible(['a', 'b', 'd'])).toEqual([])

    expect(await people.eligible(['a', 'b', 'c', 'd', 'e', 'f', 'missing'])).toEqual(['a', 'b'])
    expect((await people.list({ after: 'a', limit: 1 })).map(({ id }) => id)).toEqual(['b'])
    expect((await people.list({ q: 'aB' }, 'a')).map(({ id }) => id)).toEqual(['a'])
    expect((await people.list({ q: 'vries  abby' }, 'a')).map(({ id }) => id)).toEqual(['a'])
    expect(await people.list({ q: '%' }, 'a')).toEqual([])
    expect((await people.searchNames('', 1)).map(({ id }) => id)).toEqual(['b'])
    expect(await people.list({}, 'd')).toEqual([])

    await database.exec(`
      insert into accounts.organization values ('kept'), ('other');
      insert into accounts.members values ('other', 'a'), ('kept', 'b'), ('kept', 'c'), ('kept', 'd');
    `)
    expect((await activeAccountIds(options)(['a', 'b', 'c', 'd', 'e', 'f', 'missing'])).sort()).toEqual(['a', 'b', 'd', 'e', 'f'])
    expect(await people.scope()).toBe('kept')
    expect(await pinnedOnly.available()).toBe(true)
    expect((await pinnedOnly.eligible(['a', 'b', 'c', 'd'])).sort()).toEqual(['b', 'd'])
    expect(await people.eligible(['a', 'b', 'c', 'd'])).toEqual(['b', 'd'])
    expect(await people.list({}, 'a')).toEqual([])
    expect((await people.list({ ids: ['b', 'd', 'a'] }, 'b')).map(({ id }) => id)).toEqual(['b', 'd'])
  })
})
