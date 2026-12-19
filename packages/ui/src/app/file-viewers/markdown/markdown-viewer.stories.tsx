import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createStaticSession, type ResourcePermissions } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { tallPng } from '../html-viewer.fixtures'

const meta = { title: 'Record page/Markdown viewer', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta

const session = createStaticSession('story-token', { id: 'story', email: 'story@example.test', name: 'Story User', role: 'admin' })

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly().filterable(), title: f.text() })
  .primaryKey((r) => r.id)
const attachments = resource('attachments')
  .table('attachments')
  .fields({ id: f.integer().readOnly().filterable().sortable(), task_id: f.relation('tasks').optional().filterable(), file: f.file() })
  .primaryKey((r) => r.id)
const tasksView = view<typeof tasks>('tasks').title((r) => r.title).names({ singular: 'Task', plural: 'Tasks' })
const attachmentsView = view<typeof attachments>('attachments').names({ singular: 'File', plural: 'Files' }).list((r) => ({ columns: [r.file, r.task_id] }))

// Notes with a heading, a 300 px image beside them and HTML, which draws sanitised, without its script
const notes = '# Release notes\n\nThe new **chart**:\n\n![Chart](shots/a.png)\n\n<details><summary>Changes</summary><table><tr><td><b>Faster</b> charts</td></tr></table></details>\n\n<script>parent.postMessage("ran", "*")</script>'
const markdown = (text: string) => `data:text/markdown;base64,${btoa(text)}`

const rows = {
  tasks: [{ id: 7, title: 'Ship the notes' }],
  attachments: [
    { id: 1, task_id: 7, file: { uri: 'private:1/1?name=notes.md', name: 'notes.md', type: 'text/markdown', size: 100, url: markdown(notes) } },
    { id: 2, task_id: 7, file: { uri: 'private:1/2?name=a.png', name: 'a.png', type: 'image/png', size: 100, url: tallPng } },
  ],
}

const permissions: Record<string, ResourcePermissions> = {
  tasks: { read: true, create: false, update: false, delete: false, conditional: [] },
  attachments: { read: true, create: false, update: false, delete: false, conditional: [] },
}

const Files = ({ path }: { path: string }) => {
  const [api] = useState(() => fakeApi({ resources: [tasks.toModel(), attachments.toModel()], views: [tasksView.toModel(), attachmentsView.toModel()], rows, permissions }))
  return (
    <div className="min-h-screen">
      <App client={api.client} auth={session} initialUrl={path} />
    </div>
  )
}

/** A Markdown file's link opens it rendered in the sandboxed frame, with the image beside it, as tall as its page; the HTML in it draws sanitised. */
export const OpenAMarkdownFile: StoryObj = {
  tags: ['play', 'sealed-frames'],
  render: () => <Files path="/attachments/1" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('link', { name: 'notes.md' }))
    const frame = await waitFor(() => {
      const shown = canvasElement.querySelector<HTMLIFrameElement>('iframe[title="notes.md"]')
      if (!shown) throw new Error('No frame shows notes.md')
      return shown
    })
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
    const page = frame.getAttribute('srcdoc') ?? ''
    expect(page).toContain('<h1>Release notes</h1>')
    expect(page).toContain('<td><b>Faster</b> charts</td>')
    expect(page).not.toContain('postMessage("ran"')
    expect(page).toContain('src="data:image/png')
    await waitFor(() => expect(frame.getBoundingClientRect().height).toBeGreaterThan(300), { timeout: 10_000 })
  },
}
