import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { ProtobaseConfig } from '@protobase/config'
import { f, resource } from '@protobase/schema'
import { checkAi, issueToken } from '@protobase/server'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { buildProject } from '../../packages/cli/src/config/build-project'
import { loadSourceConfig } from '../../packages/cli/src/config/source-config'
import { servedAdmin } from '../../packages/cli/src/project/served-admin'
import type { CallerMeta } from '../../packages/server/src/meta'
import { searchFields, searchFilter, toHit } from '../../packages/ui/src/app/search/search-model'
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
    files: { providers: { private: { kind: 'local', dir: path.join(dir, 'files') } } },
    realtime: { relay: {
      url: 'http://127.0.0.1:1',
      app: 'chat-test',
      apiKey: 'a'.repeat(40),
      ticketKey: 't'.repeat(40),
      channels: {
        channels: { members: { field: 'member_ids', organization: 'when-null' }, mentions: 'mentions' },
        direct_messages: { members: { field: 'member_ids' }, mentions: 'mentions' },
      },
    } },
  }
  const scope = path.join(dir, 'node_modules/@protobase')
  await mkdir(scope, { recursive: true })
  for (const name of ['config', 'modules']) {
    await symlink(path.join(root, 'packages', name), path.join(scope, name), 'dir')
  }
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module', dependencies: { '@protobase/modules': '0.1.0' } }))
  const configText = (assistant: ProtobaseConfig['assistant']) => `
    import { defineConfig } from '@protobase/config'
    import { chat } from '@protobase/modules'
    export default defineConfig({ ...${JSON.stringify({ ...config, assistant })}, modules: [chat()] })
  `
  await writeFile(path.join(dir, 'protobase.config.ts'), configText(false))
  const readConfig = (assistant: ProtobaseConfig['assistant']) =>
    loadSourceConfig(dir, { command: 'serve', readOnly: true, configText: configText(assistant) })
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [cli, ...args], {
    cwd: dir, env: { ...process.env, DATABASE_URL: '' }, timeout: 30_000,
  })
  await run('migration')
  await run('migrate', database.url)
  await database.exec(`
    insert into auth."user" (id, name, email, email_verified, role)
    values ('member', 'Member', 'member@example.com', true, 'participant'),
           ('partner', 'Partner', 'partner@example.com', true, 'participant'),
           ('other', 'Other', 'other@example.com', true, 'admin');
    ${organizations ? `
      insert into auth.member (id, organization_id, user_id, role, created_at, app_roles)
      values ('member-link', 'main', 'member', 'member', now(), '["participant"]'),
             ('partner-link', 'main', 'partner', 'member', now(), '["participant"]'),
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
        'content-type': typeof body === 'string' ? 'text/plain' : 'application/json',
        accept: 'application/json, text/event-stream',
        host: new URL(origin).host,
        'mcp-protocol-version': '2025-11-25',
      },
      ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    })
    const tool = async (name: string, args: object) => {
      const result = await rpcResult(await request('mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }))
      return JSON.parse(result.content[0].text)
    }
    return { request, tool }
  }
  return { caller, readConfig, assistant: project.options?.assistant }
}

const created = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBe(201)
  return await response.json() as { id: number; member_ids?: string[] }
}

describe.skipIf(!(await postgresTemplateReady('empty')))('chat module on Postgres', () => {
  it('requires the built-in assistant off and still configures AI fields from the model key', async () => {
    onTestFinished(() => { vi.unstubAllEnvs() })
    vi.stubEnv('PROTOBASE_ASSISTANT_API_KEY', 'example-test-model-key')
    vi.stubEnv('PROTOBASE_ASSISTANT_BASE_URL', undefined)
    const { caller, readConfig, assistant } = await prepareChat(false)
    const admin = await caller('other')
    const meta = await admin.request('meta')
    expect(meta.status).toBe(200)
    expect(await meta.json()).not.toHaveProperty('assistant')
    expect((await admin.request('assistant/events')).status).toBe(404)

    const need = '@protobase/modules/chat needs assistant to contain false'
    await expect(readConfig(undefined)).rejects.toThrow(need)
    await expect(readConfig({ url: '   ' })).rejects.toThrow(need)
    await expect(readConfig({ url: 'https://assistant.example.com' })).resolves.toMatchObject({
      assistant: { url: 'https://assistant.example.com' },
    })
    vi.stubEnv('PROTOBASE_ASSISTANT_API_KEY', undefined)
    await expect(readConfig(undefined)).rejects.toThrow(need)

    const model = resource('notes').table('notes').fields({
      id: f.integer(),
      title: f.text(),
      summary: f.text().optional().ai({ prompt: 'Summarize {{title}}' }),
    }).primaryKey((r) => r.id).toModel()
    expect(assistant).toBe(false)
    const startupCheck = () => checkAi({ models: [model], views: [], assistant, env: process.env })
    expect(startupCheck).toThrow('AI fields and actions need a model')
    vi.stubEnv('PROTOBASE_ASSISTANT_API_KEY', 'example-test-model-key')
    expect(startupCheck).not.toThrow()
  }, 90_000)

  it.each([false, true])('keeps private conversations and their contents from nonmembers when organizations are %s', async (organizations) => {
    const { caller } = await prepareChat(organizations)
    const member = await caller('member')
    const nonmember = await caller('other')
    const publicChannel = await created(await member.request('v1/channels', { name: 'Public' }))
    expect((await nonmember.request(`v1/channels/${publicChannel.id}`)).status).toBe(200)
    expect(await nonmember.tool('get_record', { resource: 'channels', key: publicChannel.id })).toMatchObject({ record: { id: publicChannel.id } })
    const channel = await created(await member.request('v1/channels', { name: 'Planning', kind: 'private' }))
    const message = await created(await member.request('v1/messages', { channel_id: channel.id, body: 'Private discussion' }))
    const upload = await member.request('v1/attachments:upload?field=file&name=notes.txt', 'Private attachment')
    expect(upload.status, await upload.clone().text()).toBe(201)
    const attachment = await created(await member.request('v1/attachments', { message_id: message.id, file: (await upload.json()).value }))
    const reaction = await created(await member.request('v1/reactions', { message_id: message.id, emoji: 'heart' }))
    const direct = await created(await member.request('v1/direct_messages', { member_ids: ['partner'] }))
    const directMessage = await created(await member.request('v1/messages', { direct_message_id: direct.id, body: 'Private direct message' }))
    const partner = await caller('partner')
    expect((await partner.request(`v1/messages/${directMessage.id}`)).status).toBe(200)
    const position = await created(await member.request('v1/read_positions', { channel_id: channel.id, last_read_id: message.id }))
    const rows = [
      { resource: 'channels', key: channel.id, filter: `id = ${channel.id}` },
      { resource: 'messages', key: message.id, filter: `channel_id = ${channel.id}` },
      { resource: 'attachments', key: attachment.id, filter: `message_id = ${message.id}` },
      { resource: 'reactions', key: reaction.id, filter: `message_id = ${message.id}` },
      { resource: 'direct_messages', key: direct.id, filter: `id = ${direct.id}` },
      { resource: 'messages', key: directMessage.id, filter: `direct_message_id = ${direct.id}` },
      { resource: 'read_positions', key: position.id, filter: `channel_id = ${channel.id}` },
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

  it('counts the creator in the member cap and links message search to the reply thread', async () => {
    const { caller } = await prepareChat(false)
    const member = await caller('member')
    const guests = Array.from({ length: 50 }, (_, index) => `guest-${index}`)
    const channelBody = { name: 'Planning', kind: 'private' }
    const overflow = await member.request('v1/channels', { ...channelBody, member_ids: guests })
    expect(overflow.status).toBe(400)
    expect((await overflow.json()).errors).toEqual([
      { field: 'member_ids', code: 'invalid-record', message: 'Pick at most 50 members, by their user ids' },
    ])
    const withCreator = [...guests.slice(0, -1), 'member']
    const channel = await created(await member.request('v1/channels', { ...channelBody, member_ids: guests.slice(0, -1) }))
    expect(channel.member_ids).toEqual(withCreator)
    const explicit = await created(await member.request('v1/channels', { ...channelBody, name: 'Review', member_ids: withCreator }))
    expect(explicit.member_ids).toEqual(withCreator)

    const starter = await created(await member.request('v1/messages', { channel_id: channel.id, body: 'Private discussion' }))
    const reply = await created(await member.request('v1/messages', {
      channel_id: channel.id, thread_id: starter.id, body: 'Private discussion reply',
    }))
    const meta = await (await member.request('meta')).json() as CallerMeta
    const target = {
      model: meta.resources.find((model) => model.name === 'messages')!,
      view: meta.views.find((view) => view.resource === 'messages'),
      label: 'Messages',
    }
    const query = new URLSearchParams({ filter: searchFilter('discussion'), fields: searchFields(target).join(',') })
    const response = await member.request(`v1/messages?${query}`)
    expect(response.status).toBe(200)
    const { items } = await response.json() as { items: Record<string, unknown>[] }
    const hits = Object.fromEntries(items.map((row) => [row.id, toHit(target, row, 'discussion').href]))
    expect(hits).toEqual({
      [starter.id]: `/channels/${channel.id}`,
      [reply.id]: `/channels/${channel.id}?thread=${starter.id}`,
    })
  }, 90_000)
})
