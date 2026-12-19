import { describe, expect, it } from 'vitest'
import { frame } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { builtInViewers } from './built-in-viewers'
import { viewedField } from './file-viewer-page'

const PullRequest = frame('PullRequest', { bundle: './pull-request/main.ts', needs: 'file' })
const files = resource('files').table('files').fields({ id: f.integer().readOnly(), file: f.file() }).primaryKey((r) => r.id)
const model = files.toModel()
const stored = (type: string, name: string) => ({ file: { uri: `private:1/1?name=${name}`, name, type, url: `https://files.test/${name}` } })

describe('viewedField', () => {
  it("opens a file in its field's frame only for the media types the frame names, others in their own viewer", () => {
    const hints = view<typeof files>('files').fields((r) => ({ file: r.file.frame(PullRequest({}), { types: ['application/vnd.example.pull-request+json'] }) })).toModel().fields.file
    const pull = viewedField({}, model, stored('application/vnd.example.pull-request+json', 'push.json'), 'file', hints)
    const notes = viewedField({}, model, stored('text/markdown', 'notes.md'), 'file', hints)
    const other = viewedField({}, model, stored('application/zip', 'all.zip'), 'file', hints)
    expect(pull?.viewer).toBeDefined()
    expect(pull?.viewer).not.toBe(builtInViewers['text/markdown'])
    expect(notes?.viewer).toBe(builtInViewers['text/markdown'])
    expect(other).toEqual({ field: 'file', file: expect.objectContaining({ name: 'all.zip' }) })
  })

  it('refuses types on a frame that edits a field, or types that are no media types', () => {
    const Editor = frame('Editor', { bundle: './editor/main.ts', needs: 'form' })
    expect(() => view<typeof files>('files').fields((r) => ({ file: r.file.frame(Editor({}), { types: ['text/plain'] }) }))).toThrow('r.file.frame types name the media types a file frame opens')
    expect(() => view<typeof files>('files').fields((r) => ({ file: r.file.frame(PullRequest({}), { types: ['pull request'] }) }))).toThrow('r.file.frame types')
  })
})
