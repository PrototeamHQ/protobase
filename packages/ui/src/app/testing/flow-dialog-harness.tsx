// Mounts a flow's dialogs with the real FlowDialog in jsdom, for the dialog's tests: `onCalls` is the runner's side
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { vi } from 'vitest'
import { compileReadPlan, Dialog, dialog } from '@protobase/layout'
import type { ActionModel } from '@protobase/schema'
import { ClientProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import { ToastProvider } from '../../toasts'
import type { CallStep, FlowAnswers } from '../dialogs/flow-steps'
import { FlowDialog } from '../dialogs/flow-dialog'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia ??= ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never

export const mount = async (action: ActionModel, trees: Record<string, ReturnType<typeof Dialog>>, onCalls: (calls: CallStep[], answers: FlowAnswers, last: boolean) => Promise<FlowAnswers>, invoke: (name: string) => Promise<unknown> = async () => ({})) => {
  const client = { invoke } as never
  const queryClient = new QueryClient()
  const dialogs = Object.entries(trees).map(([name, tree]) => ({ ...dialog(name, tree).toModel(), reads: compileReadPlan(tree, { models: {} }).plan }))
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const done = vi.fn()
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <ClientProvider client={client} resourceClient={() => undefined}>
          <MetaContext.Provider value={{ dialogs, resources: {}, views: {} } as never}>
            <ToastProvider>
              <FlowDialog action={action} label={action.label} scope={undefined} onCancel={() => {}} onCalls={onCalls} onDone={done} />
            </ToastProvider>
          </MetaContext.Provider>
        </ClientProvider>
      </QueryClientProvider>,
    ),
  )
  return { done, queryClient, unmount: () => act(() => root.unmount()) }
}

export const settle = async () => {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
}
export const button = (name: string) => [...document.querySelectorAll('button')].find((each) => each.textContent?.trim() === name)
export const press = async (name: string) => {
  await act(async () => button(name)!.click())
  await settle()
}
export const type = async (label: string, value: string) => {
  const input = [...document.querySelectorAll('input')].find((each) => each.labels?.[0]?.textContent?.includes(label))!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

export const flow = (steps: unknown[]) => ({ name: 'link', label: 'Link', run: { kind: 'flow', steps } }) as unknown as ActionModel
