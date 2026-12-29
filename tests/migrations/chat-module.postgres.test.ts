import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { issueToken } from '@protobase/server'
import { describe, expect, it, onTestFinished } from 'vitest'
import { buildProject } from '../../packages/cli/src/config/build-project'
import { loadSourceConfig } from '../../packages/cli/src/config/source-config'
import { servedAdmin } from '../../packages/cli/src/project/served-admin'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs } from '../../test-support/postgres-database'
import { origin, rpcResult, secret } from '../auth/host-token-support'

const root = path.resolve(import.meta.dirname, '../..')
const cli = path.join(root, 'packages/cli/bin/protobase-source.mjs')
const workspace = { id: 'main', name: 'Main', slug: 'main' }

const prepareChat = async (organizations: boolean) => {
  const database = await openPostgresDatabase('empty')
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-chat-module-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const auth = {
    mailer: false,
    mcp: true,
    roles: { participant: 'Participant', moderator: { label: 'Moderator', grants: ['participant'] } },
    ...(organizations
      ? { organizations: { enabled: true, default: workspace, existingUsersRole: 'participant' } }
      : { people: ['admin', 'participant', 'moderator'] }),
  }
  const config = {
    url: origin,
    secret,
    auth,
    statementTimeoutMs,
    ...(!organizations && { authenticate: { tenant: workspace.id } }),
    realtime: { relay: {
      url: 'http://127.0.0.1:1',
      app: 'chat-test',
      apiKey: 'a'.repeat(40),
      ticketKey: 't'.repeat(40),
      channels: { channels: { members: { field: 'member_ids', organization: 'when-null' }, mentions: 'mentions' } },
    } },
  }
  const scope = path.join(dir, 'node_modules/@protobase')
  await mkdir(scope, { recursive: true })
  for (const name of ['config', 'modules']) {
    await symlink(path.join(root, 'packages', name), path.join(scope, name), 'dir')
  }
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/modules': '0.1.0' } }))
  await writeFile(path.join(dir, 'protobase.config.ts'), `
    import { defineConfig } from '@protobase/config'
    import { chat } from '@protobase/modules'
    export default defineConfig({ ...${JSON.stringify(config)}, modules: [chat()] })
  `)
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [cli, ...args], {
    cwd: dir, env: { ...process.env, DATABASE_URL: '' }, timeout: 30_000,
  })
  await run('migration')
  await run('migrate', database.url)
  await database.exec(`
    insert into auth."user" (id, name, email, email_verified, role)
    values ('member', 'Member', 'member@example.com', true, 'participant'),
           ('other', 'Other', 'other@example.com', true, 'admin');
    ${organizations ? `
      insert into auth.member (id, organization_id, user_id, role, created_at, app_roles)
      values ('member-link', 'main', 'member', 'member', now(), '["participant"]'),
             ('other-link', 'main', 'other', 'admin', now(), '["participant"]');
    ` : ''}
  `)
  const resolved = await loadSourceConfig(dir, { command: 'serve', readOnly: true, fresh: true })
  const project = await buildProject(resolved, database)
  const { admin: app } = await servedAdmin(project, database.db)
  onTestFinished(() => app.stopHolding())
  const caller = async (id: string) => {
    const { token } = await issueToken(project.auth!, {
      email: `${id}@example.com`,
      role: id === 'other' ? 'admin' : 'participant',
      ...(organizations && { organization: workspace.id }),
    })
    const request = (route: string, body?: unknown) => app.request(`${origin}/api/${route}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        host: new URL(origin).host,
        'mcp-protocol-version': '2025-11-25',
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
    const tool = async (name: string, args: object) => {
      const result = await rpcResult(await request('mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }))
      return JSON.parse(result.content[0].text)
    }
    return { request, tool }
  }
  return { caller }
}

const created = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBe(201)
  return await response.json() as { id: number }
}

describe.skipIf(!(await postgresTemplateReady('empty')))('chat module on Postgres', () => {
  it.each([false, true])('keeps private channels and messages from nonmembers when organizations are %s', async (organizations) => {
    const { caller } = await prepareChat(organizations)
    const member = await caller('member')
    const nonmember = await caller('other')
    const publicChannel = await created(await member.request('v1/channels', { name: 'Public' }))
    expect((await nonmember.request(`v1/channels/${publicChannel.id}`)).status).toBe(200)
    expect(await nonmember.tool('get_record', { resource: 'channels', key: publicChannel.id })).toMatchObject({ record: { id: publicChannel.id } })
    const channel = await created(await member.request('v1/channels', { name: 'Planning', kind: 'private' }))
    const message = await created(await member.request('v1/messages', { channel_id: channel.id, body: 'Private discussion' }))
    const rows = [
      { resource: 'channels', key: channel.id, filter: `id = ${channel.id}` },
      { resource: 'messages', key: message.id, filter: `channel_id = ${channel.id}` },
    ]

    for (const { resource, key, filter } of rows) {
      const record = `v1/${resource}/${key}`
      const list = `v1/${resource}?filter=${encodeURIComponent(filter)}`
      expect((await member.request(record)).status).toBe(200)
      expect((await nonmember.request(record)).status).toBe(404)
      expect(await (await member.request(list)).json()).toMatchObject({ items: [{ id: key }] })
      expect(await (await nonmember.request(list)).json()).toMatchObject({ items: [] })
      expect(await member.tool('get_record', { resource, key })).toMatchObject({ record: { id: key } })
      expect(await nonmember.tool('get_record', { resource, key })).toMatchObject({ error: 'not-found' })
      expect(await member.tool('list_records', { resource, filter })).toMatchObject({ items: [{ id: key }] })
      expect(await nonmember.tool('list_records', { resource, filter })).toMatchObject({ items: [] })
    }
  }, 90_000)
})
