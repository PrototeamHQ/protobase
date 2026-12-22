import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { FrameSpec } from '@protobase/layout'
import type { FrameContext, FrameForm, FrameInit, FrameReads } from '@protobase/frame/protocol'
import { useIsDesktop } from '../../lib/use-media-query'
import { cn } from '../../lib/cn'
import { useAdminMeta } from '../meta-gate'
import { useRouter } from '../router'
import { useClient } from '../../data/api-provider'
import { useFrameAwake } from './frame-budget'
import { useFrameFills } from './frame-fill'
import { frameHeight } from './frame-height'
import { framePageDocument } from './frame-page'
import { handleFrameRequest, type FrameHandlers } from './frame-requests'
import { startFrameSession, type HostSend } from './frame-session'
import { currentFrameTheme } from './frame-theme'
import { useDocumentTheme } from './use-document-theme'
import { useElementWidth } from './use-element-width'
import { useNearScreen } from './use-near-screen'
import { useFrameChanges } from './use-frame-changes'
import { useFrameNavigate } from './use-frame-navigate'

/** How long a frame has to ask for its `init` once its page is in place, before its fallback is drawn instead. */
export const frameStartMs = 10_000

export type FrameHostProps = {
  name: string
  spec: FrameSpec
  /** What draws where the frame does not: asleep, on a phone when the spec says so, and when it fails. */
  fallback: ReactNode
  props: Record<string, unknown>
  context: FrameContext
  reads: FrameReads
  /** The field it edits, under a form, with what it does with the value the frame sets. */
  form?: FrameForm & { set: (value: unknown) => void; validity: (valid: boolean, message?: string) => void }
  action: FrameHandlers['action']
  /** Reads a sibling of the file a viewer's frame opened, by its name. */
  file?: FrameHandlers['file']
}

const sandboxOf = (spec: FrameSpec) => ['allow-scripts', ...(spec.sandbox ?? [])].join(' ')

/**
 * Draws a frame element: its page, read from the app's origin and checked by hash, in a sandboxed iframe with an
 * opaque origin, which gets its props, context, reads, theme and size over the frame protocol and asks for what it
 * declared. It runs only near the screen and within the page's limit of live frames, on a phone only when its spec
 * says so; elsewhere, and when its page fails to load or to start, its fallback draws instead. Where it fills the
 * area around it, as on a record page of its own, it is as tall as that area; it may show itself on the whole screen
 * when its spec allows it.
 */
export const FrameHost = ({ name, spec, fallback, props, context, reads, form, action, file }: FrameHostProps) => {
  const { frames } = useAdminMeta()
  const { basePath } = useRouter()
  const client = useClient()
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const desktop = useIsDesktop()
  const fills = useFrameFills()
  const shown = desktop || spec.phone === 'frame'
  const awake = useFrameAwake(useNearScreen(box) && shown)
  const page = frames?.[name]
  const sockets = (spec.sockets ?? []).map((fn) => client.functionSocketUrl(fn))
  const document = useQuery({ queryKey: ['frame-page', page?.src, sockets], queryFn: () => framePageDocument(page!, { basePath, sockets }), enabled: awake && page !== undefined, staleTime: Number.POSITIVE_INFINITY })
  const [started, setStarted] = useState(false)
  const [late, setLate] = useState(false)
  const [reported, setReported] = useState<number>()
  const width = useElementWidth(box)
  const mode = useDocumentTheme()
  const { navigate, href } = useFrameNavigate()
  const session = useRef<{ send: (message: HostSend) => void; stop: () => void }>(undefined)

  // What the frame is sent as it starts and as it changes, read when sent
  const size = { width, compact: !desktop }
  const latest = useRef({ props, context, reads, size, form, action, file })
  latest.current = { props, context, reads, size, form, action, file }
  const formState = form && { value: form.value, readOnly: form.readOnly, invalid: form.invalid, dirty: form.dirty }

  useEffect(() => {
    if (!awake || !document.data) return
    setStarted(false)
    setLate(false)
    const handlers: FrameHandlers = {
      height: setReported,
      ...(latest.current.form && { form: { set: (value) => latest.current.form?.set(value), validity: (valid, message) => latest.current.form?.validity(valid, message) } }),
      action: (request) => latest.current.action(request),
      ...(latest.current.file && { file: (name: string) => latest.current.file!(name) }),
      navigate,
      href,
      focus: (take) => (take ? frame.current?.focus() : frame.current?.blur()),
      ticket: async (fn, body, params) => {
        // A socket of the frame's opens with the framework's own ticket, bound to the person's session, sealing its params
        if ((spec.sockets ?? []).includes(fn) && !(spec.tickets ?? []).includes(fn)) return client.socketTicket(fn, params)
        const answer = await client.invoke<{ ticket?: unknown }>(fn, { method: 'POST', body: body ?? {} })
        if (typeof answer?.ticket !== 'string') throw new Error(`${fn} answered no ticket`)
        return answer.ticket
      },
    }
    const init = (): FrameInit => {
      const { props, context, reads, size, form } = latest.current
      return { props, context, reads, size, theme: currentFrameTheme(mode), locale: navigator.language, ...(form && { form: { value: form.value, readOnly: form.readOnly, invalid: form.invalid, dirty: form.dirty } }), ...(sockets.length > 0 && { sockets: Object.fromEntries((spec.sockets ?? []).map((fn, index) => [fn, sockets[index]!])) }) }
    }
    const running = startFrameSession({ frameWindow: () => frame.current?.contentWindow, init, onRequest: (request, send) => handleFrameRequest(request, spec, handlers, send), onStarted: () => setStarted(true) })
    session.current = running
    const timer = setTimeout(() => setLate(true), frameStartMs)
    return () => {
      clearTimeout(timer)
      running.stop()
      session.current = undefined
    }
    // The session starts again only for another page; what it sends is read from `latest` when it sends it
  }, [awake, document.data])

  // Changes after it started go to the frame as they happen
  useFrameChanges(spec.changes, awake && started, (changes) => session.current?.send({ kind: 'changes', changes }))
  useEffect(() => void session.current?.send({ kind: 'context', context }), [context])
  useEffect(() => void session.current?.send({ kind: 'reads', reads }), [reads])
  useEffect(() => void session.current?.send({ kind: 'size', size }), [size.width, size.compact])
  useEffect(() => void session.current?.send({ kind: 'theme', theme: currentFrameTheme(mode) }), [mode])
  useEffect(() => void (formState && session.current?.send({ kind: 'form.state', readOnly: formState.readOnly, invalid: formState.invalid, dirty: formState.dirty })), [formState?.readOnly, formState?.invalid, formState?.dirty])
  useEffect(() => void (formState && !formState.dirty && session.current?.send({ kind: 'form.reset', value: formState.value })), [formState?.dirty, formState?.value])

  const failed = page === undefined || document.isError || (late && !started)
  const drawn = awake && !failed && document.data !== undefined
  const viewport = typeof window === 'undefined' ? 0 : window.innerHeight
  return (
    <div ref={box} data-frame={name} data-state={drawn ? 'awake' : failed && awake ? 'failed' : 'asleep'} className={fills ? 'h-full min-h-0' : undefined}>
      {drawn ? (
        <iframe
          ref={frame}
          title={name}
          sandbox={sandboxOf(spec)}
          {...(spec.fullscreen && { allow: 'fullscreen' })}
          srcDoc={document.data}
          className={cn('block w-full border-0', fills ? 'h-full' : 'rounded-md')}
          style={fills ? undefined : { height: frameHeight(spec.height, reported, viewport) }}
        />
      ) : (
        fallback
      )}
    </div>
  )
}
