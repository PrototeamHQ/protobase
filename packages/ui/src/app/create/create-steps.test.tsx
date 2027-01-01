// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { createClient } from '@protobase/client'
import { CreatePage, FieldInput, Step, Steps } from '@protobase/layout'
import { ApiProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import type { MetaData } from '../../data/meta-data'
import { ToastProvider } from '../../toasts/toast-provider'
import { RenderNode } from '../pages/render-node'
import { Router } from '../router'
import { CreateSessionProvider, type CreateSession } from './create-session'
import { RecordFormProvider, type RecordForm } from './record-form'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
// jsdom has no media queries: the page reads as a wide screen's
window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia

const meta = { resources: {}, views: {}, permissions: {}, pages: {} } as unknown as MetaData
const session: CreateSession = { resource: 'machines', stepPath: (step) => `/machines/new${step === undefined ? '' : `/${step}`}`, noun: 'Machine', collection: 'Machines', saving: false, onSubmit: () => undefined, onCancel: () => undefined }

// A machine's name, required on the first step, and its disk on the second
const stepped = CreatePage({
  children: Steps({
    children: [
      Step({ name: 'machine', label: 'The machine', children: FieldInput({ source: 'name', required: true }) }),
      Step({ name: 'disks', label: 'Disks', children: FieldInput({ source: 'disk_gib' }) }),
    ],
  }),
})

describe('a create form in steps', () => {
  it('requires a field of a step other than the one shown, so Create on a later step refuses it empty', () => {
    const required: string[] = []
    const form: RecordForm = {
      values: {},
      data: {},
      refused: new Set(),
      input: (name) => <label>{name}</label>,
      answered: () => undefined,
      fill: () => undefined,
      require: (name) => {
        required.push(name)
        return () => void required.splice(required.indexOf(name), 1)
      },
    }
    const root = createRoot(document.createElement('div'))
    act(() =>
      root.render(
        <ApiProvider client={createClient({ fetch: vi.fn<typeof fetch>() })} queryClient={new QueryClient()}>
          <MetaContext.Provider value={meta}>
            <Router initialUrl="/machines/new/disks">
              <ToastProvider>
                <CreateSessionProvider value={session}>
                  <RecordFormProvider value={form}>
                    <RenderNode node={stepped} />
                  </RecordFormProvider>
                </CreateSessionProvider>
              </ToastProvider>
            </Router>
          </MetaContext.Provider>
        </ApiProvider>,
      ),
    )
    expect(required).toEqual(['name'])
    act(() => root.unmount())
  })
})
