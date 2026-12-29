import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type Client, type GrantKey, type GrantNode, type OrganizationMember } from '@protobase/client'
import { appPath, f, resource, view } from '@protobase/schema'
import { Router } from '../../app/router'
import { fakeApi } from '../../app/testing/fake-api'
import { AuthProvider } from '../../auth/auth-provider'
import { ApiProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import { MembersPage } from '../members-page'
import { membersPath } from '../organization-paths'

export default { title: 'Organizations/Record access', parameters: { layout: 'fullscreen' } } satisfies Meta

const projects = resource('projects').table('projects').fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id)
const environments = resource('environments').table('environments')
  .fields({ id: f.integer(), project_id: f.relation('projects'), name: f.text() }).primaryKey((r) => r.id)
  .actionCapabilities({ deploy: 'Deploy' }).recordGrants({ parent: (r) => r.project_id, actions: ['read', 'deploy'] })
const meta = {
  etag: '"1"', appName: 'Projects', pages: {}, permissions: {},
  resources: { projects: projects.toModel(), environments: environments.toModel() },
  views: {
    projects: view<typeof projects>('projects').names({ singular: 'Project', plural: 'Projects' }).toModel(),
    environments: view<typeof environments>('environments').names({ singular: 'Environment', plural: 'Environments' }).toModel(),
  },
}
const people: OrganizationMember[] = (['owner', 'admin', 'member'] as const).map((role, i) => ({
  role, id: 'm' + i, userId: 'u' + i, name: ['Alex Lee', 'Sam Jones', 'Robin Vos'][i]!,
  email: ['alex', 'sam', 'robin'][i] + '@studio.example', createdAt: '2026-03-01T10:00:00Z', appRoles: [],
}))
const current = { organization: { id: 'studio', name: 'Design studio', slug: 'studio', logo: null }, memberId: 'm0', role: 'owner' as const, globalRoles: [] }
const base = createStaticSession('story', { id: 'u0', name: 'Alex Lee', email: people[0]!.email, role: 'admin' })
const session = {
  ...base, status: async () => ({ ...(await base.status()), organizations: { create: 'admins' as const, roles: [], recordGrants: true as const } }),
  organizations: { ...base.organizations, members: async () => people } }
const right = (project: number, environment: GrantKey, action: string) => ['projects', project, 'environments', environment, 'action:' + action]
const some = [right(1, 1, 'read'), right(1, 1, 'deploy'), right(1, 2, 'read'), right(2, 3, 'deploy')]
const many = [right(1, '*', 'read'), ...Array.from({ length: 40 }, (_, i) => right(2, i + 3, 'deploy'))]

const grants = (initial: GrantKey[][]): Client['recordGrants'] => {
  const rights = new Set(initial.map((r) => JSON.stringify(r)))
  const all = () => [...rights].map((r) => JSON.parse(r) as GrantKey[])
  return {
    summary: async () => ({
      resources: [
        { name: 'projects', actions: [], labels: {} as Record<string, string> },
        { name: 'environments', parent: 'projects', actions: ['read', 'deploy'], labels: { deploy: 'Deploy' } },
      ],
      members: people.map(({ id }, i) => ({
        memberId: id, full: i < 2, records: i === 2 ? new Set(all().map((r) => r[3]).filter((key) => key !== '*')).size : 0,
        wildcards: i === 2 && all().some((r) => r[3] === '*') ? 1 : 0,
      })),
    }),
    branch: async ({ branch, pick, afterKey }) => {
      const root = branch.length === 1
      const matches = all().filter((r) => branch.every((v, i) => r[i] === v))
      const names = root ? ['Atlas', 'Harbour'] : branch[1] === 1 ? ['Development', 'Production'] : Array.from({ length: 40 }, (_, i) => i ? 'Preview ' + (i + 1) : 'Staging')
      const first = root || branch[1] === 1 ? 1 : 3
      const keys = pick ? ['*', ...names.map((_, i) => first + i)] : [...new Set(matches.map((r) => r[branch.length]!))]
      const start = pick ? Number(pick.pageToken ?? 0) : afterKey === undefined ? 0 : keys.indexOf(afterKey) + 1
      const nodes = keys.slice(start, start + 20).map((key): GrantNode => {
        const selected = matches.filter((r) => r[branch.length] === key)
        return {
          key, ...(key !== '*' && { record: { id: key, name: names[Number(key) - first] } }),
          below: root ? new Set(selected.map((r) => r[3]).filter((k) => k !== '*')).size : 0,
          allBelow: root && selected.some((r) => r[3] === '*') ? ['environments'] : [],
          fromAll: !root && key !== '*' ? matches.filter((r) => r[3] === '*') : [],
          actions: root ? [] : selected.map((r) => ({ name: String(r[4]).slice(7), delegable: false })),
          allowed: key === 2 ? ['read'] : ['read', 'deploy', '*'],
        }
      })
      return { nodes, ...(keys.length > start + 20 && (pick ? { nextPageToken: String(start + 20) } : { nextKey: nodes.at(-1)!.key })) }
    },
    change: async (operation, memberId, selector) => {
      expect(memberId).toBe('m2')
      const key = JSON.stringify(selector)
      if (operation === 'grant') rights.add(key)
      else rights.delete(key)
      return { changed: true }
    },
  }
}

const Page = ({ initial }: { initial: GrantKey[][] }) => {
  const [client] = useState(() => ({ ...fakeApi({ resources: [], rows: {} }).client, recordGrants: grants(initial) }))
  return (
    <Router initialUrl={membersPath}>
      <MetaContext.Provider value={meta}>
        <ApiProvider client={client}>
          <AuthProvider session={session}><MembersPage current={current} /></AuthProvider>
        </ApiProvider>
      </MetaContext.Provider>
    </Router>
  )
}

export const Empty: StoryObj = {
  tags: ['play'],
  render: () => <Page initial={[]} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByText('No rights on individual records')
    expect(canvas.getAllByText('All records and actions')).toHaveLength(2)
    expect(canvas.queryByText('Choose projects')).toBeNull()
  },
}

export const Selected: StoryObj = {
  tags: ['play'],
  render: () => <Page initial={some} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByText('Record access · 3 records'))
    await userEvent.click(await canvas.findByText('Environments (2)'))
    await userEvent.click(await canvas.findByText('Environments (1)'))
    expect(await canvas.findByRole('link', { name: 'Staging' })).toHaveAttribute('href', appPath({ kind: 'record', resource: 'environments', key: 3 }))
    const row = within((await canvas.findByText('Production')).closest('li')!)
    expect(row.getByRole('checkbox', { name: 'Deploy' })).toBeDisabled()
    const dev = within(canvas.getByText('Development').closest('li')!)
    const deploy = dev.getByRole('checkbox', { name: 'Deploy' })
    await userEvent.click(deploy)
    await waitFor(() => expect(deploy).toHaveAttribute('aria-checked', 'false'))
    await userEvent.click(deploy)
    await waitFor(() => expect(deploy).toHaveAttribute('aria-checked', 'true'))
  },
}

export const Many: StoryObj = {
  tags: ['play'],
  render: () => <Page initial={many} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByText(/Record access · 40 records/))
    await userEvent.click(await canvas.findByRole('button', { name: 'All environments, including new ones' }))
    await canvas.findByRole('checkbox', { name: 'Read' })
    const more = canvas.getByText('Environments (40)')
    await userEvent.click(more)
    await userEvent.click(await canvas.findByText('Show more'))
    await canvas.findByText('Preview 40')
    await userEvent.click(more)
  },
}

export const Choose: StoryObj = {
  tags: ['play'],
  render: () => <Page initial={[]} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(await canvas.findByText('No rights on individual records'))
    await userEvent.click(await canvas.findByText('Choose projects'))
    const projects = within(await page.findByRole('dialog', { name: 'Choose projects' }))
    const atlas = within((await projects.findByText('Atlas')).closest('li')!)
    await userEvent.click(atlas.getByText('Choose environments'))
    const dialog = within(await page.findByRole('dialog', { name: 'Choose environments' }))
    const search = await dialog.findByRole('searchbox')
    await userEvent.type(search, 'Dev')
    await waitFor(() => expect(dialog.queryByText('Production')).toBeNull())
    const read = dialog.getByRole('checkbox', { name: 'Read' })
    await userEvent.click(read)
    await waitFor(() => expect(read).toHaveAttribute('aria-checked', 'true'))
    await userEvent.click(dialog.getByRole('radio', { name: 'All environments, including new ones' }))
    const deploy = dialog.getByRole('checkbox', { name: 'Deploy' })
    await userEvent.click(deploy)
    await waitFor(() => expect(deploy).toHaveAttribute('aria-checked', 'true'))
    await userEvent.click(dialog.getByRole('radio', { name: 'Selected environments' }))
    const dev = within((await dialog.findByText('Development')).closest('li')!)
    await dev.findByText('Already included in “All environments” · Deploy')
    expect(dev.getByRole('checkbox', { name: 'Deploy' })).toHaveAttribute('aria-checked', 'false')
    await userEvent.click(dialog.getByText('Close'))
    await userEvent.click(projects.getByText('Close'))
    await canvas.findByText('Record access · 1 record, plus all records in 1 place, including new ones')
    await userEvent.click(canvas.getByText('Environments (1) · All environments, including new ones'))
    const all = within((await canvas.findByText('All environments, including new ones')).closest('li')!)
    await userEvent.click(all.getByRole('checkbox', { name: 'Deploy' }))
    await canvas.findByText('Record access · 1 record')
    expect(canvas.getByText('Development')).toBeVisible()
  },
}

export const ChildOnly: StoryObj = {
  tags: ['play'],
  render: () => <Page initial={[]} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(await canvas.findByText('No rights on individual records'))
    await userEvent.click(await canvas.findByText('Choose projects'))
    const projects = within(await page.findByRole('dialog', { name: 'Choose projects' }))
    const harbour = within((await projects.findByText('Harbour')).closest('li')!)
    await userEvent.click(harbour.getByText('Choose environments'))
    const dialog = within(await page.findByRole('dialog', { name: 'Choose environments' }))
    const staging = within((await dialog.findByText('Staging')).closest('li')!)
    await userEvent.click(staging.getByRole('checkbox', { name: 'Deploy' }))
    await canvas.findByText('Record access · 1 record')
    await userEvent.click(dialog.getByText('Close'))
    await userEvent.click(projects.getByText('Close'))
    const project = within((await canvas.findByText('Harbour')).closest('li')!)
    expect(project.queryAllByRole('checkbox')).toHaveLength(0)
    expect(canvas.queryByText('Atlas')).toBeNull()
    await userEvent.click(project.getByText('Environments (1)'))
    expect(await project.findByRole('checkbox', { name: 'Deploy' })).toHaveAttribute('aria-checked', 'true')
    expect(project.getByRole('checkbox', { name: 'Read' })).toHaveAttribute('aria-checked', 'false')
    expect(project.queryByRole('checkbox', { name: 'All actions, including new ones' })).toBeNull()
  },
}
