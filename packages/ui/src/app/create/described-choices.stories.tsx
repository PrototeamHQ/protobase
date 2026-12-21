import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { createStaticSession } from '@protobase/client'
import { CreatePage, FieldInput, Form, Input, page, Page, Section, Select } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { App } from '../app'
import { fakeApi } from '../testing/fake-api'

const meta = { title: 'Create page/Choices that say what they mean', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

// A machine's OS type, each with what it sets up, and a storage pool's kind on a page's form
const machines = resource('machines')
  .table('machines')
  .fields({ id: f.integer().readOnly().filterable().sortable(), name: f.text(), os_type: f.enum(['linux', 'windows11', 'other']).default('linux') })
  .primaryKey((r) => r.id)
const machinesView = view<typeof machines>('machines')
  .fields((r) => ({
    os_type: r.os_type
      .label('OS type')
      .valueLabels({ linux: 'Linux', windows11: 'Windows 11', other: 'Other' })
      .valueDescriptions({ linux: 'UEFI, virtio disk and NIC.', windows11: 'UEFI with Secure Boot, a TPM 2.0 and the VirtIO drivers.', other: 'A SATA disk and an Intel NIC, which any guest sees.' }),
  }))
  .createPage(CreatePage({ children: Section({ title: 'The machine', columns: 1, children: [FieldInput({ source: 'name' }), FieldInput({ source: 'os_type' })] }) }))

const addPool = page(
  'add-pool',
  Page({
    title: 'Add storage pool',
    children: Form({
      submit: 'Add',
      call: 'add_pool',
      children: [
        Select({ name: 'type', label: 'Kind', required: true, choices: [{ id: 'dir', name: 'Local directory', description: 'A directory on each host, such as one on a second disk.' }, { id: 'netfs', name: 'NFS share', description: 'An export each host mounts. Every host sees the same files.' }] }),
        Input({ name: 'name', label: 'Name', required: true }),
      ],
    }),
  }),
)

// A screenshot stand-in: a header bar and a body in its own colour, as an SVG
const screenshot = (hue: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="hsl(${hue} 50% 92%)"/><rect width="320" height="28" fill="hsl(${hue} 45% 45%)"/></svg>`)}`

// What a new lab starts from, each with screenshots of what it sets up
const newLab = page(
  'new-lab',
  Page({
    title: 'New lab',
    children: Form({
      submit: 'Create',
      call: 'create_lab',
      children: Select({
        name: 'start',
        label: 'Start from',
        required: true,
        choices: [
          { id: 'blank', name: 'Blank', description: 'An empty lab you fill yourself.' },
          { id: 'cluster', name: 'Three-host cluster', description: 'Three hosts sharing one storage pool.', images: [screenshot(210), screenshot(130)] },
          { id: 'desktop', name: 'Desktops', images: [screenshot(30)] },
        ],
      }),
    }),
  }),
)

// Which workspace a lab goes to: choices of their name alone, as cards
const pickWorkspace = page(
  'pick-workspace',
  Page({
    title: 'Pick a workspace',
    children: Form({
      submit: 'Connect',
      call: 'connect_workspace',
      children: Select({ name: 'workspace', label: 'Workspace', required: true, cards: true, defaultValue: 'lab', choices: [{ id: 'lab', name: "Ana's lab" }, { id: 'school', name: 'School' }] }),
    }),
  }),
)

// Which workspace a device joins: cards with a radio before each name, and what joining means under it
const joinWorkspace = page(
  'join-workspace',
  Page({
    title: 'Add a device',
    children: Form({
      submit: 'Add device',
      call: 'add_device',
      children: Select({ name: 'workspace', label: 'Workspace', required: true, cards: 'radio', defaultValue: 'lab', choices: [{ id: 'lab', name: "Ana's lab", description: 'Joins at once.' }, { id: 'school', name: 'School', description: 'Joins once an owner or admin approves it.' }] }),
    }),
  }),
)

const Lab = ({ start }: { start: string }) => {
  const [api] = useState(() => fakeApi({ resources: [machines.toModel()], views: [machinesView.toModel()], pages: [addPool.toModel(), newLab.toModel(), pickWorkspace.toModel(), joinWorkspace.toModel()], rows: { machines: [] } }))
  return (
    <div className="h-screen">
      <App client={api.client} auth={session} initialUrl={start} workspace="Ana's lab" />
    </div>
  )
}

export const EnumField: StoryObj = { name: 'An enum field', render: () => <Lab start="/machines/new" /> }

export const EnumFieldChecks: StoryObj = {
  ...EnumField,
  name: 'An enum field (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const windows = await canvas.findByRole('radio', { name: /Windows 11/ })
    expect(canvas.getByText('UEFI with Secure Boot, a TPM 2.0 and the VirtIO drivers.')).toBeVisible()
    expect(canvas.getByRole('radio', { name: /Linux/ })).toBeChecked()
    await userEvent.click(windows)
    expect(windows).toBeChecked()
  },
}

export const PageSelect: StoryObj = { name: 'A select on a page', render: () => <Lab start="/add-pool" /> }

export const PageSelectChecks: StoryObj = {
  ...PageSelect,
  name: 'A select on a page (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const share = await canvas.findByRole('radio', { name: /NFS share/ })
    expect(canvas.getByText('An export each host mounts. Every host sees the same files.')).toBeVisible()
    await userEvent.click(share)
    expect(share).toBeChecked()
  },
}

export const OnAPhone: StoryObj = { ...EnumFieldChecks, name: 'On a phone', tags: ['play', 'phone'] }

export const Pictured: StoryObj = { name: 'Choices with screenshots', render: () => <Lab start="/new-lab" /> }

/** Each start choice shows its screenshots in its card, stepping one by one, and a click on a picture chooses it. */
export const PicturedChecks: StoryObj = {
  ...Pictured,
  name: 'Choices with screenshots (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const cluster = await canvas.findByRole('radio', { name: /Three-host cluster/ })
    const pictures = canvas.getByRole('group', { name: 'Three-host cluster' })
    expect(within(pictures).getByRole('img', { name: 'Three-host cluster, 1 of 2' })).toBeInTheDocument()
    expect(canvas.getByRole('img', { name: 'Desktops' })).toBeInTheDocument()
    expect(canvas.queryByRole('group', { name: 'Blank' })).toBeNull()
    await userEvent.click(within(pictures).getByRole('img', { name: 'Three-host cluster, 1 of 2' }))
    expect(cluster).toBeChecked()
  },
}

export const PicturedOnAPhone: StoryObj = { ...PicturedChecks, name: 'Choices with screenshots on a phone', tags: ['play', 'phone'] }

export const NameOnly: StoryObj = { name: 'Choices of their name alone, as cards', render: () => <Lab start="/pick-workspace" /> }

/** A select told to draw cards does so for choices of their name alone, starting on its default. */
export const NameOnlyChecks: StoryObj = {
  ...NameOnly,
  name: 'Choices of their name alone, as cards (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(await canvas.findByRole('radio', { name: "Ana's lab" })).toBeChecked()
    expect(canvas.queryByRole('combobox', { name: 'Workspace' })).toBeNull()
    await userEvent.click(canvas.getByRole('radio', { name: 'School' }))
    expect(canvas.getByRole('radio', { name: 'School' })).toBeChecked()
  },
}

export const RadioCards: StoryObj = { name: 'Choices as cards with a radio button', render: () => <Lab start="/join-workspace" /> }

/** Each card shows its radio button before its name, its line under it; the chosen card is marked by its radio alone. */
export const RadioCardsChecks: StoryObj = {
  ...RadioCards,
  name: 'Choices as cards with a radio button (checks)',
  tags: ['play', '!dev'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const lab = await canvas.findByRole('radio', { name: /Ana's lab/ })
    const school = canvas.getByRole('radio', { name: /School/ })
    expect(lab).toBeChecked()
    // The radio shows, not hidden for screen readers alone
    expect(lab.className).not.toMatch(/sr-only/)
    expect(lab.getBoundingClientRect().width).toBeGreaterThan(0)
    expect(canvas.getByText('Joins once an owner or admin approves it.')).toBeVisible()
    // The chosen card looks as the other: same border, background and name colour
    const card = (radio: HTMLElement) => radio.closest('label')!
    const look = (radio: HTMLElement) => [getComputedStyle(card(radio)).borderColor, getComputedStyle(card(radio)).backgroundColor, getComputedStyle(within(card(radio)).getByText(/Ana's lab|School/)).color]
    expect(look(lab)).toEqual(look(school))
    await userEvent.click(canvas.getByText('School'))
    expect(school).toBeChecked()
  },
}

export const RadioCardsOnAPhone: StoryObj = { ...RadioCardsChecks, name: 'Choices as cards with a radio button on a phone', tags: ['play', 'phone'] }
